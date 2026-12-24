// Чернила чертежа: адаптивный порог, без длинных линий, подписи собраны в строки.

function integral(gray, w, h) {
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let row = 0;
    const gy = (y - 1) * w;
    const iy = y * (w + 1);
    const py = (y - 1) * (w + 1);
    for (let x = 1; x <= w; x++) {
      row += gray[gy + x - 1];
      ii[iy + x] = ii[py + x] + row;
    }
  }
  return ii;
}

export function stretchGray(gray) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const n = gray.length;
  const loAt = n * 0.03;
  const hiAt = n * 0.97;
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= loAt && lo === 0) lo = i;
    if (acc >= hiAt) {
      hi = i;
      break;
    }
  }
  if (hi <= lo + 10) return gray;
  const out = new Uint8Array(gray.length);
  const k = 255 / (hi - lo);
  for (let i = 0; i < gray.length; i++) {
    let v = (gray[i] - lo) * k;
    if (v < 0) v = 0;
    else if (v > 255) v = 255;
    out[i] = v;
  }
  return out;
}

export function adaptiveInk(gray, w, h) {
  const r = 32;
  const ii = integral(gray, w, h);
  const stride = w + 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = y - r > 0 ? y - r : 0;
    const y1 = y + r + 1 < h ? y + r + 1 : h;
    for (let x = 0; x < w; x++) {
      const x0 = x - r > 0 ? x - r : 0;
      const x1 = x + r + 1 < w ? x + r + 1 : w;
      const area = (y1 - y0) * (x1 - x0);
      const s = ii[y1 * stride + x1] - ii[y0 * stride + x1] - ii[y1 * stride + x0] + ii[y0 * stride + x0];
      out[y * w + x] = gray[y * w + x] < s / area - 12 ? 1 : 0;
    }
  }
  return out;
}

export function thickenInk(ink, w, h) {
  const out = ink.slice();
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      if (ink[row + x]) continue;
      if (ink[row + x - 1] || ink[row + x + 1] || ink[row - w + x] || ink[row + w + x]) out[row + x] = 1;
    }
  }
  return out;
}

export function eraseRuns(ink, w, h, minLen) {
  const out = ink.slice();
  const minV = Math.max(minLen * 2, 80);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let x = 0;
    while (x < w) {
      if (!out[row + x]) {
        x++;
        continue;
      }
      const x0 = x;
      while (x < w && out[row + x]) x++;
      if (x - x0 < minLen) continue;
      for (let xx = x0; xx < x; xx++) {
        let t = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const yy = y + dy;
          if (yy >= 0 && yy < h && ink[yy * w + xx]) t++;
        }
        if (t <= 2) out[row + xx] = 0;
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!out[y * w + x]) {
        y++;
        continue;
      }
      const y0 = y;
      while (y < h && out[y * w + x]) y++;
      if (y - y0 < minV) continue;
      for (let yy = y0; yy < y; yy++) {
        let t = 0;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w && ink[yy * w + xx]) t++;
        }
        if (t <= 2) out[yy * w + x] = 0;
      }
    }
  }
  return out;
}

export function rotCW(ink, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (ink[y * w + x]) out[x * h + (h - 1 - y)] = 1;
    }
  }
  return { ink: out, w: h, h: w };
}

export function shaftBand(ink, w, h) {
  const score = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let run = 0;
    let long = 0;
    let inkc = 0;
    for (let x = 0; x < w; x++) {
      if (ink[row + x]) {
        run++;
        inkc++;
      } else {
        if (run >= 36) long += run;
        run = 0;
      }
    }
    if (run >= 36) long += run;
    score[y] = long * 2 + inkc * 0.04;
  }
  let best = -1;
  let bestY = (h * 0.28) | 0;
  for (let y = 8; y < h - 8; y++) {
    const s = score[y - 3] + score[y] + score[y + 3];
    if (s > best) {
      best = s;
      bestY = y;
    }
  }
  return {
    y0: Math.max(0, bestY - 240),
    y1: Math.min(h - 1, bestY + 200),
    y: bestY,
  };
}

export function glyphs(ink, w, h) {
  const parent = [];
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  const runs = [];
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let x = 0;
    while (x < w) {
      if (!ink[row + x]) {
        x++;
        continue;
      }
      const x0 = x;
      while (x < w && ink[row + x]) x++;
      const id = parent.length;
      parent.push(id);
      runs.push([y, x0, x - 1, id]);
    }
  }
  const by = new Map();
  for (const run of runs) {
    const list = by.get(run[0]);
    if (list) list.push(run);
    else by.set(run[0], [run]);
  }
  for (const [y, x0, x1, id] of runs) {
    const above = by.get(y - 1);
    if (!above) continue;
    for (const [, a0, a1, j] of above) {
      if (a1 < x0 - 1) continue;
      if (a0 > x1 + 1) break;
      union(id, j);
    }
  }
  const groups = new Map();
  for (const [y, x0, x1, id] of runs) {
    const g = find(id);
    let box = groups.get(g);
    if (!box) {
      box = [x0, x1, y, y, x1 - x0 + 1];
      groups.set(g, box);
    } else {
      if (x0 < box[0]) box[0] = x0;
      if (x1 > box[1]) box[1] = x1;
      if (y < box[2]) box[2] = y;
      if (y > box[3]) box[3] = y;
      box[4] += x1 - x0 + 1;
    }
  }
  const boxes = [];
  for (const [x0, x1, y0, y1, area] of groups.values()) {
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    if (area < 14 || bw < 3 || bh < 5) continue;
    if (bw > 450 || bh > 300) continue;
    const fill = area / (bw * bh);
    if (fill > 0.88 && bw > 36 && bh > 36) continue;
    const ar = bw / bh;
    if (ar > 14 || ar < 0.07) continue;
    boxes.push({ x0, y0, x1, y1, area });
  }
  return boxes;
}

export function groupLines(boxes) {
  if (!boxes.length) return [];
  const heights = boxes.map((b) => b.y1 - b.y0 + 1).sort((a, b) => a - b);
  const med = heights[(heights.length / 2) | 0];
  const uf = boxes.map((_, i) => i);
  const find = (i) => {
    while (uf[i] !== i) {
      uf[i] = uf[uf[i]];
      i = uf[i];
    }
    return i;
  };
  const join = (i, j) => {
    const ri = find(i);
    const rj = find(j);
    if (ri !== rj) uf[rj] = ri;
  };
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
      const dy = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1));
      const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const ah = a.y1 - a.y0 + 1;
      const bh = b.y1 - b.y0 + 1;
      const aw = a.x1 - a.x0 + 1;
      const bw = b.x1 - b.x0 + 1;
      if (Math.max(a.area, b.area) > 5 * Math.min(a.area, b.area) && Math.min(a.area, b.area) < 140) continue;
      if (oy > 0.35 * Math.min(ah, bh) && dx < med * 0.85) join(i, j);
      else if (ox > 0.35 * Math.min(aw, bw) && dy < med * 0.85) join(i, j);
    }
  }
  const lines = new Map();
  boxes.forEach((box, i) => {
    const g = find(i);
    const list = lines.get(g);
    if (list) list.push(box);
    else lines.set(g, [box]);
  });
  const out = [];
  for (const list of lines.values()) {
    const x0 = Math.min(...list.map((b) => b.x0));
    const y0 = Math.min(...list.map((b) => b.y0));
    const x1 = Math.max(...list.map((b) => b.x1));
    const y1 = Math.max(...list.map((b) => b.y1));
    const area = list.reduce((s, b) => s + b.area, 0);
    if (area < 45 || x1 - x0 < 12 || y1 - y0 < 8) continue;
    out.push({ x0, y0, x1, y1, area });
  }
  return out;
}

function gapCut(hist, minGap) {
  let best = null;
  let x = 0;
  while (x < hist.length) {
    if (hist[x] > 2) {
      x++;
      continue;
    }
    const x0 = x;
    while (x < hist.length && hist[x] <= 2) x++;
    const gap = x - x0;
    if (gap >= minGap && x0 > 6 && x < hist.length - 6 && (!best || gap > best.gap)) {
      best = { at: x0, end: x, gap };
    }
  }
  return best;
}

export function splitSparse(ink, w, line) {
  const bw = line.x1 - line.x0 + 1;
  const bh = line.y1 - line.y0 + 1;
  if (bw < 100 || bh < 100) return [line];
  const col = new Uint16Array(bw);
  const row = new Uint16Array(bh);
  for (let y = 0; y < bh; y++) {
    const src = (line.y0 + y) * w + line.x0;
    for (let x = 0; x < bw; x++) {
      if (!ink[src + x]) continue;
      col[x]++;
      row[y]++;
    }
  }
  const cutX = gapCut(col, 4);
  const cutY = gapCut(row, 4);
  const cut = cutX && (!cutY || cutX.gap >= cutY.gap) ? { axis: 'x', cut: cutX } : cutY ? { axis: 'y', cut: cutY } : null;
  if (!cut) return [line];
  const parts = [];
  if (cut.axis === 'x') {
    parts.push({ x0: line.x0, y0: line.y0, x1: line.x0 + cut.cut.at - 1, y1: line.y1, area: line.area });
    parts.push({ x0: line.x0 + cut.cut.end, y0: line.y0, x1: line.x1, y1: line.y1, area: line.area });
  } else {
    parts.push({ x0: line.x0, y0: line.y0, x1: line.x1, y1: line.y0 + cut.cut.at - 1, area: line.area });
    parts.push({ x0: line.x0, y0: line.y0 + cut.cut.end, x1: line.x1, y1: line.y1, area: line.area });
  }
  const kept = parts.filter((p) => p.x1 - p.x0 >= 12 && p.y1 - p.y0 >= 12);
  if (kept.length < 2) return [line];
  return kept.flatMap((p) => splitSparse(ink, w, p)).slice(0, 4);
}
