import { REC_CHARS } from './charset.js';
import { stretchGray, adaptiveInk, eraseRuns, thickenInk, rotCW, glyphs, groupLines, splitSparse, shaftBand } from './ink.js';
import { parseLabel } from './readDrawing.js';
import { parseThreadText } from './threads.js';

let sessionPromise = null;

function modelUrl(file) {
  return new URL(file, document.baseURI).href;
}

function b64ToU8(b64) {
  const step = 1048576;
  const pads = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((b64.length >> 2) * 3 - pads);
  let at = 0;
  for (let i = 0; i < b64.length; i += step) {
    const bin = atob(b64.slice(i, Math.min(b64.length, i + step)));
    for (let j = 0; j < bin.length; j++) out[at++] = bin.charCodeAt(j);
  }
  return out;
}

async function gunzip(bytes) {
  if (typeof DecompressionStream !== 'function') throw new Error('движок');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function session() {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    if (typeof ort === 'undefined') throw new Error('движок');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    if (typeof TOKAR_WASM_GZ === 'string' && typeof TOKAR_ORT_MJS === 'string') {
      const wasm = await gunzip(b64ToU8(TOKAR_WASM_GZ));
      const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
      const marker = '(new URL("ort-wasm-simd-threaded.wasm",import.meta.url)).href';
      let glue = new TextDecoder().decode(b64ToU8(TOKAR_ORT_MJS));
      if (!glue.includes(marker)) throw new Error('движок');
      glue = glue.replace(marker, JSON.stringify(wasmUrl));
      ort.env.wasm.wasmBinary = wasm;
      ort.env.wasm.wasmPaths = { mjs: URL.createObjectURL(new Blob([glue], { type: 'text/javascript' })), wasm: wasmUrl };
    } else {
      ort.env.wasm.wasmPaths = modelUrl('vendor/');
    }
    let buf;
    if (typeof TOKAR_MODEL === 'string') buf = b64ToU8(TOKAR_MODEL).buffer;
    else {
      const res = await fetch(modelUrl('models/rec.onnx'));
      if (!res.ok) throw new Error('модель');
      buf = await res.arrayBuffer();
    }
    return ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
  })().catch((err) => {
    sessionPromise = null;
    throw err;
  });
  return sessionPromise;
}

function ctc(data, time, classes) {
  let prev = -1;
  let text = '';
  let sum = 0;
  let n = 0;
  for (let t = 0; t < time; t++) {
    let best = 0;
    let bv = -1;
    const row = t * classes;
    for (let c = 0; c < classes; c++) {
      const v = data[row + c];
      if (v > bv) {
        bv = v;
        best = c;
      }
    }
    if (best !== 0 && best !== prev) {
      text += best === classes - 1 ? ' ' : REC_CHARS[best - 1] || '';
      sum += bv;
      n++;
    }
    prev = best;
  }
  return { text: text.trim(), score: n ? sum / n : 0 };
}

function tiltCanvas(src, rad) {
  const nw = Math.ceil(Math.abs(src.width * Math.cos(rad)) + Math.abs(src.height * Math.sin(rad)));
  const nh = Math.ceil(Math.abs(src.width * Math.sin(rad)) + Math.abs(src.height * Math.cos(rad)));
  const dst = document.createElement('canvas');
  dst.width = Math.max(8, nw);
  dst.height = Math.max(8, nh);
  const d = dst.getContext('2d');
  d.fillStyle = '#fff';
  d.fillRect(0, 0, dst.width, dst.height);
  d.translate(dst.width / 2, dst.height / 2);
  d.rotate(rad);
  d.drawImage(src, -src.width / 2, -src.height / 2);
  return dst;
}

function lineCanvas(ink, w, line, turn) {
  const cw = line.x1 - line.x0 + 1;
  const ch = line.y1 - line.y0 + 1;
  const src = document.createElement('canvas');
  src.width = cw;
  src.height = ch;
  const ctx = src.getContext('2d');
  const img = ctx.createImageData(cw, ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const on = ink[(line.y0 + y) * w + (line.x0 + x)];
      const i = (y * cw + x) * 4;
      const v = on ? 0 : 255;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (!turn) return src;
  const dst = document.createElement('canvas');
  dst.width = ch;
  dst.height = cw;
  const d = dst.getContext('2d');
  d.translate(ch, 0);
  d.rotate(Math.PI / 2);
  d.drawImage(src, 0, 0);
  return dst;
}

async function recCanvas(canvas) {
  const ses = await session();
  const srcW = canvas.width;
  const srcH = Math.max(1, canvas.height);
  const imgH = 48;
  const ratio = srcW / srcH;
  const imgW = Math.max(8, Math.floor(imgH * Math.max(320 / 48, ratio)));
  let resizedW = Math.ceil(imgH * ratio);
  if (resizedW > imgW) resizedW = imgW;
  if (resizedW < 8) resizedW = 8;
  const c = document.createElement('canvas');
  c.width = resizedW;
  c.height = imgH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, resizedW, imgH);
  const px = ctx.getImageData(0, 0, resizedW, imgH).data;
  const tensor = new Float32Array(3 * imgH * imgW);
  for (let y = 0; y < imgH; y++) {
    for (let x = 0; x < resizedW; x++) {
      const v = px[(y * resizedW + x) * 4] / 255;
      const n = (v - 0.5) / 0.5;
      const at = y * imgW + x;
      tensor[at] = n;
      tensor[imgH * imgW + at] = n;
      tensor[2 * imgH * imgW + at] = n;
    }
  }
  const out = await ses.run({ x: new ort.Tensor('float32', tensor, [1, 3, imgH, imgW]) });
  const output = out[ses.outputNames[0]];
  return ctc(output.data, output.dims[1], output.dims[2]);
}

function digitCount(text) {
  return (text.match(/\d/g) || []).length;
}

function better(a, b) {
  if (!a) return b;
  if (!b) return a;
  const da = digitCount(a.text);
  const db = digitCount(b.text);
  if (db !== da) return db > da ? b : a;
  return b.score > a.score ? b : a;
}

async function recBox(ink, w, part) {
  const tall = part.y1 - part.y0 > (part.x1 - part.x0) * 1.15;
  const upright = lineCanvas(ink, w, part, false);
  const turned = lineCanvas(ink, w, part, true);
  let got = await recCanvas(tall ? turned : upright);
  got = better(got, await recCanvas(tall ? upright : turned));
  const small = part.x1 - part.x0 < 110 && part.y1 - part.y0 < 110;
  const weak = !(got && got.score >= 0.88 && digitCount(got.text) >= 2);
  if (small || weak) {
    got = better(got, await recCanvas(tiltCanvas(upright, Math.PI / 4)));
    got = better(got, await recCanvas(tiltCanvas(upright, -Math.PI / 4)));
  }
  const digits = got ? digitCount(got.text) : 0;
  if (!got || !digits) return null;
  if (got.score < (digits >= 2 ? 0.38 : 0.5)) return null;
  return {
    text: got.text,
    score: got.score,
    x: (part.x0 + part.x1) / 2,
    y: (part.y0 + part.y1) / 2,
    w: part.x1 - part.x0,
  };
}

function nearLabel(labels, box) {
  const x = (box.x0 + box.x1) / 2;
  const y = (box.y0 + box.y1) / 2;
  return labels.some((l) => Math.abs(l.x - x) < 18 && Math.abs(l.y - y) < 18);
}

async function readOrientation(ink, w, h) {
  const boxes = glyphs(ink, w, h);
  const lines = groupLines(boxes)
    .sort((a, b) => b.area - a.area)
    .slice(0, 96);
  const labels = [];
  for (const line of lines) {
    for (const part of splitSparse(ink, w, line)) {
      const got = await recBox(ink, w, part);
      if (got) labels.push(got);
    }
  }
  return labels;
}

async function addSmallLabels(ink, w, h, labels) {
  const extras = glyphs(ink, w, h)
    .filter((b) => {
      const bw = b.x1 - b.x0;
      const bh = b.y1 - b.y0;
      if (b.area < 12 || b.area > 240 || bw >= 90 || bh >= 90) return false;
      if (b.area / (bw * bh) > 0.82 && bw > 24 && bh > 24) return false;
      return !nearLabel(labels, b);
    })
    .sort((a, b) => b.area - a.area)
    .slice(0, 48);
  for (const box of extras) {
    const got = await recBox(ink, w, box);
    if (got) labels.push(got);
  }
}

function orientScore(labels) {
  let score = 0;
  const diams = [];
  const lens = [];
  for (const label of labels) {
    const item = parseLabel(label.text, label.score);
    const th = parseThreadText(label.text);
    if (th && th.d >= 4) score += 10;
    if (!item) continue;
    score += item.kind === 'd' ? 6 : item.kind === 'len' ? 5 : item.kind === 'ang' || item.kind === 'chamfer' ? 3 : item.kind === 'chamferc' ? 1 : item.kind === 'hole' ? 2 : 4;
    if (item.kind === 'd') diams.push(label.x);
    if (item.kind === 'len' && item.n >= 20 && item.n <= 400) lens.push(item.n);
  }
  if (diams.length >= 2) {
    const xs = diams.slice().sort((a, b) => a - b);
    score += Math.min(24, (xs[xs.length - 1] - xs[0]) / 30);
  }
  if (lens.length >= 2) {
    const ns = lens.slice().sort((a, b) => a - b);
    let nested = 0;
    for (let i = 1; i < ns.length; i++) if (ns[i] > ns[i - 1] + 4) nested++;
    score += nested * 3;
  }
  return score;
}

export async function readPhoto(bitmap, onStatus) {
  const maxSide = 1800;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w0 = Math.max(1, Math.round(bitmap.width * scale));
  const h0 = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w0;
  canvas.height = h0;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w0, h0);
  const px = ctx.getImageData(0, 0, w0, h0).data;
  const gray = new Uint8Array(w0 * h0);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = (px[p] * 0.299 + px[p + 1] * 0.587 + px[p + 2] * 0.114) | 0;
  }
  const ink0 = thickenInk(eraseRuns(adaptiveInk(stretchGray(gray), w0, h0), w0, h0, 40), w0, h0);
  let cur = { ink: ink0, w: w0, h: h0 };
  let best = { labels: [], score: -1, ink: cur.ink, w: cur.w, h: cur.h };
  for (let turn = 0; turn < 4; turn++) {
    if (onStatus) onStatus('Читаю чертёж, сторона ' + (turn + 1) + ' из 4…');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const labels = await readOrientation(cur.ink, cur.w, cur.h);
    const score = orientScore(labels);
    if (score > best.score) best = { labels, score, ink: cur.ink, w: cur.w, h: cur.h };
    cur = rotCW(cur.ink, cur.w, cur.h);
  }
  if (onStatus) onStatus('Ищу фаску на уступах…');
  const band = shaftBand(best.ink, best.w, best.h);
  const y0 = Math.max(0, band.y0 - 60);
  const y1 = Math.min(best.h - 1, band.y1 + 140);
  if (y1 - y0 + 1 < best.h * 0.92) {
    const nh = y1 - y0 + 1;
    const crop = new Uint8Array(best.w * nh);
    for (let y = 0; y < nh; y++) {
      const src = (y0 + y) * best.w;
      crop.set(best.ink.subarray(src, src + best.w), y * best.w);
    }
    const extra = await readOrientation(crop, best.w, nh);
    for (const label of extra) {
      label.y += y0;
      if (!nearLabel(best.labels, { x0: label.x, x1: label.x, y0: label.y, y1: label.y })) best.labels.push(label);
    }
  }
  await addSmallLabels(best.ink, best.w, best.h, best.labels);
  return best.labels;
}
