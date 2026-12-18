import { REC_CHARS } from './charset.js';
import { adaptiveInk, eraseRuns, rotCW, glyphs, groupLines } from './ink.js';
import { parseLabel } from './readDrawing.js';

let sessionPromise = null;

function modelUrl(file) {
  return new URL(file, document.baseURI).href;
}

function session() {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    if (typeof ort === 'undefined') throw new Error('движок');
    ort.env.wasm.wasmPaths = modelUrl('vendor/');
    ort.env.wasm.numThreads = 1;
    const res = await fetch(modelUrl('models/rec.onnx'));
    if (!res.ok) throw new Error('модель');
    const buf = await res.arrayBuffer();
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

async function readOrientation(ink, w, h) {
  const lines = groupLines(glyphs(ink, w, h))
    .sort((a, b) => b.area - a.area)
    .slice(0, 18);
  const labels = [];
  for (const line of lines) {
    const tall = line.y1 - line.y0 > (line.x1 - line.x0) * 1.15;
    const upright = lineCanvas(ink, w, line, false);
    const turned = lineCanvas(ink, w, line, true);
    let got = await recCanvas(tall ? turned : upright);
    if (!(got.score >= 0.75 && digitCount(got.text) >= 2)) {
      got = better(got, await recCanvas(tall ? upright : turned));
    }
    if (!got || got.score < 0.5 || !digitCount(got.text)) continue;
    labels.push({
      text: got.text,
      score: got.score,
      x: (line.x0 + line.x1) / 2,
      y: (line.y0 + line.y1) / 2,
      w: line.x1 - line.x0,
    });
  }
  return labels;
}

function orientScore(labels) {
  let score = 0;
  for (const label of labels) {
    const item = parseLabel(label.text, label.score);
    if (!item) continue;
    score += item.kind === 'd' ? 6 : item.kind === 'len' ? 5 : 4;
  }
  return score;
}

export async function readPhoto(bitmap, onStatus) {
  const maxSide = 1400;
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
  let cur = { ink: eraseRuns(adaptiveInk(gray, w0, h0), w0, h0, 45), w: w0, h: h0 };
  let best = [];
  let bestScore = -1;
  for (let turn = 0; turn < 4; turn++) {
    if (onStatus) onStatus('Читаю чертёж, сторона ' + (turn + 1) + ' из 4…');
    const labels = await readOrientation(cur.ink, cur.w, cur.h);
    const score = orientScore(labels);
    if (score > bestScore) {
      bestScore = score;
      best = labels;
    }
    cur = rotCW(cur.ink, cur.w, cur.h);
  }
  return best;
}
