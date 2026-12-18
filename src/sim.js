// Визуальная обработка: заготовка → черновые проходы G71 → чистовой контур.
import { solve, smartFmt, stepOrder, resolveCut } from './model.js';
import { finishMoves } from './gcode.js';
import { threadGeom, threadSpan, threadLabel } from './threads.js';

const NZ = 240;

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function profileD(moves, z, stockD) {
  if (!moves || !moves.length) return stockD;
  if (z > moves[0].z + 1e-6) return moves[0].x;
  for (let i = 1; i < moves.length; i++) {
    const a = moves[i - 1];
    const b = moves[i];
    const z0 = a.z;
    const z1 = b.z;
    const lo = Math.min(z0, z1);
    const hi = Math.max(z0, z1);
    if (z + 1e-6 < lo || z - 1e-6 > hi) continue;
    const span = z1 - z0;
    const t = Math.abs(span) < 1e-9 ? 1 : (z - z0) / span;
    return lerp(a.x, b.x, t);
  }
  return moves[moves.length - 1].x;
}

function fillEnvelope(target) {
  const env = target.slice();
  const n = env.length;
  for (let i = 1; i < n; i++) {
    if (env[i] >= env[i - 1] - 0.15) continue;
    const roof = env[i - 1];
    let j = i;
    while (j < n && env[j] < roof - 0.05) j++;
    if (j < n) {
      for (let k = i; k < j; k++) env[k] = roof;
    }
  }
  return env;
}

function zIndex(z, L, n) {
  if (!(L > 0)) return 0;
  const i = Math.round((-z / L) * (n - 1));
  if (i < 0) return 0;
  if (i >= n) return n - 1;
  return i;
}

function cutOd(od, L, x, z) {
  if (!(x >= 0)) return;
  const i = zIndex(z, L, od.length);
  if (od[i] > x) od[i] = x;
}

function cutId(id, L, x, z) {
  if (!(x > 0)) return;
  const i = zIndex(z, L, id.length);
  if (id[i] < x) id[i] = x;
}

function sweep(od, id, L, a, b, mode) {
  const dist = Math.hypot((b.x - a.x) / 2, b.z - a.z);
  const steps = Math.max(2, Math.ceil(dist / Math.max(L / od.length, 0.15) * 1.4));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = lerp(a.x, b.x, t);
    const z = lerp(a.z, b.z, t);
    if (mode === 'bore') cutId(id, L, x, z);
    else cutOd(od, L, x, z);
  }
}

export function freshStock(plan) {
  const od = new Float64Array(plan.nZ);
  const id = new Float64Array(plan.nZ);
  for (let i = 0; i < plan.nZ; i++) od[i] = plan.stockD;
  return { od, id, tool: { x: plan.stockD + 4, z: 2 } };
}

export function applySegment(stock, plan, from, to) {
  if (!to) return;
  if (to.x != null) stock.tool = { x: to.x, z: to.z };
  if (to.kind === 'mark' || to.kind === 'rapid' || to.kind === 'face' || to.x == null) return;
  const a = from && from.x != null ? from : stock.tool;
  const b = { x: to.x, z: to.z };
  if (to.kind === 'cut') sweep(stock.od, stock.id, plan.length, a, b, 'cut');
  else if (to.kind === 'bore') sweep(stock.od, stock.id, plan.length, a, b, 'bore');
}

export function runAll(plan, stock) {
  let prev = { x: stock.tool.x, z: stock.tool.z, kind: 'rapid' };
  for (const seg of plan.path) {
    applySegment(stock, plan, prev, seg);
    if (seg.x != null) prev = seg;
  }
}

export function buildCutPlan(part) {
  const solved = solve(part);
  const prof = finishMoves(part, solved);
  if (!prof.moves.length) {
    return { ok: false, note: prof.note || 'Контур не собран.', path: [], nZ: NZ, length: 0, stockD: 0, target: new Float64Array(0) };
  }
  const L = solved.overall && solved.overall.hold != null ? solved.overall.hold : 0;
  if (!(L > 0.5)) {
    return { ok: false, note: 'Нет общей длины — не из чего крутить заготовку.', path: [], nZ: NZ, length: 0, stockD: 0, target: new Float64Array(0) };
  }
  const stockD = solved.stockD || Math.max(...prof.moves.map((m) => m.x));
  const target = new Float64Array(NZ);
  for (let i = 0; i < NZ; i++) {
    const z = -L * (i / (NZ - 1));
    target[i] = profileD(prof.moves, z, stockD);
  }
  const env = fillEnvelope(target);
  const u = solved.cycle && solved.cycle.u != null ? solved.cycle.u : 0.25;
  const doc = solved.cycle && solved.cycle.doc != null ? solved.cycle.doc : 1.2;
  let minEnv = env[0];
  for (let i = 1; i < NZ; i++) if (env[i] < minEnv) minEnv = env[i];
  const floor = minEnv + u;
  const approach = stockD + 4;
  const dMin = Math.min(...part.steps.filter((s) => s.d != null && !s.ref).map((s) => s.d), minEnv);
  const faceTo = part.settings && part.settings.backCenter ? Math.max(4, (dMin || 10) * 0.3) : 0;
  const path = [];
  const push = (kind, x, z, label) => {
    const seg = { kind, x, z };
    if (label) seg.label = label;
    path.push(seg);
  };

  push('rapid', approach, 2, 'подвод');
  push('rapid', approach, 0);
  push('face', faceTo, 0, 'торец');
  push('rapid', approach, 2);

  let xCut = stockD - 2 * doc;
  if (!(xCut < stockD - 0.05)) xCut = stockD - 0.4;
  let pass = 0;
  const maxPass = 24;
  while (pass < maxPass && xCut + 0.02 >= floor) {
    pass += 1;
    if (xCut < floor) xCut = floor;
    let zEnd = 0;
    for (let i = 0; i < NZ; i++) {
      const z = -L * (i / (NZ - 1));
      if (xCut + 0.05 >= env[i] + u) zEnd = z;
      else break;
    }
    if (zEnd > -0.2) {
      if (xCut <= floor + 0.02) break;
      xCut -= 2 * doc;
      continue;
    }
    push('rapid', xCut, 2);
    push('cut', xCut, 0, 'черновой ' + pass + ' · Ø' + smartFmt(xCut));
    push('cut', xCut, zEnd);
    push('rapid', Math.min(approach, xCut + 4), zEnd);
    push('rapid', approach, 2);
    if (xCut <= floor + 0.02) break;
    xCut -= 2 * doc;
    if (xCut < floor) xCut = floor;
  }

  push('rapid', prof.moves[0].x, 2, 'чистовой');
  push('rapid', prof.moves[0].x, prof.moves[0].z);
  for (let i = 0; i < prof.moves.length; i++) {
    const m = prof.moves[i];
    push('cut', m.x, m.z, i === 0 ? 'чистовой' : null);
  }
  push('rapid', approach, 2);

  if (part.hole && part.hole.d > 0) {
    let depth = part.hole.through && solved.overall ? solved.overall.hold : part.hole.depth;
    if (depth != null && depth > 0) {
      const hd = part.hole.d;
      const fromFree = !(part.settings && part.settings.chuck === 'right')
        ? part.hole.from !== 'left'
        : part.hole.from !== 'right';
      if (fromFree) {
        push('rapid', Math.max(0.8, hd * 0.2), 2, 'отверстие Ø' + smartFmt(hd));
        push('bore', Math.max(0.8, hd * 0.2), -Math.min(depth, L), 'сверление');
        push('rapid', Math.max(0.8, hd * 0.2), 2);
        push('rapid', hd, 2, 'расточка');
        push('bore', hd, -Math.min(depth, L));
        push('rapid', hd, 2);
      }
    }
  }

  {
    const order = stepOrder(part);
    const holdLen = (i) => {
      const s = solved.steps[i];
      if (s && s.lenLimits && s.lenLimits.mid != null) return s.lenLimits.mid;
      return s && s.len;
    };
    let cum = 0;
    const zmap = [];
    for (const idx of order) {
      const len = holdLen(idx) || 0;
      const zNear = -cum;
      cum += len;
      zmap[idx] = { zNear, zFar: -cum, len };
    }
    const chuckRight = !!(part.settings && part.settings.chuck === 'right');
    for (let i = 0; i < part.steps.length; i++) {
      const th = part.steps[i].thread;
      if (!th || !(th.d > 0) || !(th.pitch > 0) || th.side === 'int') continue;
      const placed = zmap[i];
      if (!placed || !(placed.len > 0.2)) continue;
      const span = threadSpan(placed.len, th);
      if (!span) continue;
      const geom = threadGeom(th);
      const zA = chuckRight ? placed.zNear - span.z0 : placed.zFar + span.z0;
      const zB = chuckRight ? placed.zNear - span.z1 : placed.zFar + span.z1;
      const zStart = Math.max(zA, zB);
      const zEnd = Math.min(zA, zB);
      const name = threadLabel(th);
      let x = th.d;
      const floor = geom.minor;
      let pass = 1;
      while (x > floor + 0.04 && pass < 8) {
        x = Math.max(floor, x - 2 * Math.max(0.12, geom.hRad * 0.28));
        push('rapid', x, Math.min(2, zStart + 1.2), pass === 1 ? 'резьба ' + name : null);
        push('cut', x, zEnd, 'резьба ' + name);
        push('rapid', th.d + 2, zEnd);
        push('rapid', th.d + 2, Math.min(2, zStart + 1.2));
        pass++;
      }
    }
  }

  push('rapid', Math.max(80, approach + 20), 80, 'отвод');
  push('mark', null, null, 'готово');

  const cut = (solved && solved.cut) || resolveCut(part);
  return {
    ok: true,
    note: '',
    length: L,
    stockD,
    nZ: NZ,
    target,
    env,
    path,
    chuckRight: !!(part.settings && part.settings.chuck === 'right'),
    backCenter: !!(part.settings && part.settings.backCenter),
    u,
    doc,
    vc: cut.vc,
    feedRough: cut.feedRough,
    feedFinish: cut.feedFinish,
    cutName: cut.name,
    ra: cut.ra,
    raRow: cut.raRow,
    noseR: cut.noseR,
    flexNote: cut.flex && cut.flex.ok ? cut.flex.notes : '',
  };
}

function cutPace(plan) {
  const vc = Math.max(35, plan && plan.vc ? plan.vc : 150);
  const fR = Math.max(0.05, plan && plan.feedRough ? plan.feedRough : 0.18);
  const fF = Math.max(0.03, plan && plan.feedFinish ? plan.feedFinish : 0.05);
  return {
    vc,
    fR,
    fF,
    rough: (150 / vc) * (0.18 / fR),
    finish: (150 / vc) * (0.05 / fF),
  };
}

function durations(plan) {
  const pace = cutPace(plan);
  const finishSlow = Math.max(3.2, (pace.fR / pace.fF) * 1.1);
  const out = [];
  const kinds = [];
  let prev = { x: plan.stockD + 4, z: 2 };
  let phase = 'rough';
  for (const seg of plan.path) {
    if (seg.label) {
      if (/чернов/.test(seg.label)) phase = 'rough';
      else if (/чист/.test(seg.label)) phase = 'finish';
      else if (/резьб/.test(seg.label)) phase = 'thread';
      else if (/отверст|сверл|расточ/.test(seg.label)) phase = 'bore';
      else if (/торец/.test(seg.label)) phase = 'face';
    }
    if (seg.kind === 'mark' || seg.x == null) {
      out.push(180);
      kinds.push('mark');
      continue;
    }
    const dist = Math.hypot((seg.x - prev.x) / 2, (seg.z - prev.z) || 0);
    let ms;
    let kind;
    if (seg.kind === 'rapid') {
      ms = 16 + dist * 0.7;
      kind = 'rapid';
    } else if (phase === 'finish' || phase === 'thread' || phase === 'bore') {
      ms = (110 + dist * 38) * Math.max(2.8, finishSlow * 0.9);
      kind = 'finish';
    } else {
      ms = (28 + dist * 4.2) * pace.rough;
      kind = 'rough';
    }
    out.push(Math.max(kind === 'finish' ? 48 : 16, Math.min(kind === 'finish' ? 2800 : 1200, ms)));
    kinds.push(kind);
    if (seg.x != null) prev = seg;
  }
  let roughSum = 0;
  let finSum = 0;
  let rapidSum = 0;
  for (let i = 0; i < out.length; i++) {
    if (kinds[i] === 'finish') finSum += out[i];
    else if (kinds[i] === 'rapid' || kinds[i] === 'mark') rapidSum += out[i];
    else roughSum += out[i];
  }
  const targetRough = Math.max(2400, Math.min(8000, 4800 * pace.rough));
  const scaleRough = roughSum + rapidSum * 0.4;
  if (scaleRough > targetRough) {
    const k = targetRough / scaleRough;
    for (let i = 0; i < out.length; i++) {
      if (kinds[i] === 'rough') out[i] = Math.max(16, out[i] * k);
      else if (kinds[i] === 'rapid') out[i] = Math.max(12, out[i] * k);
    }
  }
  if (finSum > 12000) {
    const k = 12000 / finSum;
    for (let i = 0; i < out.length; i++) {
      if (kinds[i] === 'finish') out[i] = Math.max(40, out[i] * k);
    }
  }
  return out;
}

export function planDurations(plan) {
  return durations(plan);
}

export function simLayout(w, h, plan) {
  const L = Math.max(1, plan && plan.length ? plan.length : 1);
  const rMax = Math.max(2, (plan && plan.stockD ? plan.stockD : 10) / 2);
  const chuckRight = !!(plan && plan.chuckRight);
  const centerOn = !!(plan && plan.backCenter);
  const chuckPad = 28;
  const freePad = centerOn ? 52 : 18;
  const leftPad = chuckRight ? freePad : chuckPad;
  const rightPad = chuckRight ? chuckPad : freePad;
  const topRoom = 22;
  const botRoom = centerOn ? 28 : 18;
  const scaleZfit = (w - leftPad - rightPad) / L;
  const scaleRfit = (h - topRoom - botRoom) / (2 * rMax + 4);
  const scale = Math.max(0.35, Math.min(scaleZfit, scaleRfit));
  const partW = L * scale;
  const ox = leftPad + Math.max(0, (w - leftPad - rightPad - partW) / 2);
  const cy = topRoom + (h - topRoom - botRoom) / 2;
  return { L, rMax, chuckRight, centerOn, leftPad, rightPad, scaleZ: scale, scaleR: scale, ox, cy };
}

function drawSimCenter(ctx, xFace, cy, outward, endRpx) {
  const into = -outward;
  const holeLen = Math.min(13, Math.max(7, endRpx * 0.5));
  const holeR = Math.min(holeLen * Math.tan(Math.PI / 6), Math.max(3.5, endRpx * 0.62));
  const tipX = xFace + into * holeLen * 0.72;
  const baseX = xFace + outward * 15;
  const coneR = Math.abs(baseX - tipX) * Math.tan(Math.PI / 6);
  ctx.beginPath();
  ctx.moveTo(tipX, cy);
  ctx.lineTo(baseX, cy - coneR);
  ctx.lineTo(baseX, cy + coneR);
  ctx.closePath();
  ctx.fillStyle = '#d9d3c4';
  ctx.fill();
  ctx.strokeStyle = '#1c1e22';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(xFace, cy - holeR);
  ctx.lineTo(tipX, cy);
  ctx.lineTo(xFace, cy + holeR);
  ctx.stroke();
  const bodyLen = 13;
  const bodyR = Math.max(4.5, coneR * 0.55);
  const endX = baseX + outward * bodyLen;
  const x0 = Math.min(baseX, endX);
  ctx.fillStyle = '#c9c3b4';
  ctx.fillRect(x0, cy - bodyR, bodyLen, bodyR * 2);
  ctx.strokeRect(x0, cy - bodyR, bodyLen, bodyR * 2);
  ctx.fillStyle = '#3e3a34';
  ctx.font = '600 11px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('центр', (xFace + endX) / 2, cy + Math.max(coneR, holeR) + 3);
}

export function drawSim(canvas, plan, stock, opt) {
  const dpr = window.devicePixelRatio || 1;
  const wrap = canvas.parentElement;
  const w = Math.max(240, wrap.clientWidth || 320);
  const h = Math.max(140, wrap.clientHeight || 180);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#f3efe4';
  ctx.fillRect(0, 0, w, h);
  if (!plan || !plan.ok || !(plan.length > 0)) {
    ctx.fillStyle = '#6a645b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 14px Arial, sans-serif';
    ctx.fillText(plan && plan.note ? plan.note : 'Нет контура', w / 2, h / 2);
    return;
  }
  const lay = simLayout(w, h, plan);
  const { L, rMax, chuckRight, scaleZ, scaleR, ox, cy } = lay;
  const Xz = (z) => (chuckRight ? ox + (-z) * scaleZ : ox + (L + z) * scaleZ);
  const Yr = (r) => cy - r * scaleR;
  const n = stock.od.length;
  const zAt = (i) => -L * (i / (n - 1));

  ctx.beginPath();
  ctx.moveTo(Xz(0), Yr(stock.od[0] / 2));
  for (let i = 1; i < n; i++) ctx.lineTo(Xz(zAt(i)), Yr(stock.od[i] / 2));
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(Xz(zAt(i)), cy + (stock.od[i] / 2) * scaleR);
  ctx.closePath();
  ctx.fillStyle = '#cfc6b1';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#3a3a38';
  ctx.stroke();

  let hole = false;
  for (let i = 0; i < n; i++) if (stock.id[i] > 0.2) { hole = true; break; }
  if (hole) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < n; i++) {
      if (stock.id[i] <= 0.2) {
        if (started) break;
        continue;
      }
      const x = Xz(zAt(i));
      const y = Yr(stock.id[i] / 2);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    }
    for (let i = n - 1; i >= 0; i--) {
      if (stock.id[i] <= 0.2) continue;
      ctx.lineTo(Xz(zAt(i)), cy + (stock.id[i] / 2) * scaleR);
    }
    ctx.closePath();
    ctx.fillStyle = '#f3efe4';
    ctx.fill();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#4d6274';
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.save();
  ctx.setLineDash([10, 4, 2, 4]);
  ctx.strokeStyle = '#8a8478';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ox - 6, cy);
  ctx.lineTo(ox + L * scaleZ + 6, cy);
  ctx.stroke();
  ctx.restore();

  const jawZ = chuckRight ? 0 : -L;
  const jawX = Xz(jawZ);
  const jawDir = chuckRight ? 1 : -1;
  ctx.fillStyle = '#6d675e';
  const jawW = 14;
  const jawH = Math.max(16, rMax * scaleR + 8);
  ctx.fillRect(jawX + (jawDir < 0 ? -jawW : 0), cy - jawH, jawW, 7);
  ctx.fillRect(jawX + (jawDir < 0 ? -jawW : 0), cy + jawH - 7, jawW, 7);
  ctx.fillStyle = '#3e3a34';
  ctx.font = '600 11px Arial, sans-serif';
  ctx.textAlign = chuckRight ? 'right' : 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('патрон', chuckRight ? w - 8 : 8, cy - jawH - 2);

  if (lay.centerOn) {
    const freeZ = chuckRight ? -L : 0;
    const endR = (stock.od[chuckRight ? stock.od.length - 1 : 0] || plan.stockD) / 2;
    drawSimCenter(ctx, Xz(freeZ), cy, chuckRight ? -1 : 1, Math.max(6, endR * scaleR));
  }

  const tool = stock.tool;
  if (tool && tool.x != null) {
    const tx = Xz(tool.z);
    const ty = Yr(Math.max(0, tool.x / 2));
    const towardChuck = chuckRight ? 1 : -1;
    ctx.fillStyle = '#ff9f0a';
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - towardChuck * 16, ty - 8);
    ctx.lineTo(tx - towardChuck * 16, ty + 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1a1204';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  const spin = (opt && opt.spin) || 0;
  if (opt && opt.playing) {
    ctx.strokeStyle = 'rgba(60,55,48,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(Xz(-L / 2), cy, 6, Math.max(6, rMax * scaleR * 0.4), spin, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#3e3a34';
  ctx.font = '11px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Ø' + smartFmt(plan.stockD) + ' заготовка', 8, 6);
  if (plan.vc) {
    const n = plan.stockD > 0 ? Math.round((1000 * plan.vc) / (Math.PI * plan.stockD)) : 0;
    ctx.textAlign = 'right';
    ctx.fillText(
      (plan.cutName ? plan.cutName + ' · ' : '') +
        'Vc ' +
        plan.vc +
        (plan.ra > 0 ? ' · получится Ra ' + smartFmt(plan.ra) : '') +
        (n ? ' · S' + n : ''),
      w - 8,
      6
    );
  }
}

export function createPlayer(plan) {
  const stock = freshStock(plan);
  const durs = plan.ok ? durations(plan) : [];
  const vc = plan && plan.vc > 0 ? plan.vc : 150;
  return {
    plan,
    stock,
    durs,
    i: 0,
    t: 0,
    playing: false,
    done: false,
    spin: 0,
    spinRate: 0.006 * Math.max(0.35, Math.min(3.2, vc / 150)),
    label: plan.ok ? 'Заготовка' : plan.note,
  };
}

function prevSeg(player) {
  return player.i === 0 ? { x: player.plan.stockD + 4, z: 2, kind: 'rapid' } : player.plan.path[player.i - 1];
}

export function playerTick(player, dt) {
  if (!player.playing || !player.plan.ok) return;
  player.spin += dt * (player.spinRate || 0.008);
  player.t += dt;
  while (player.i < player.plan.path.length && player.t >= player.durs[player.i]) {
    player.t -= player.durs[player.i];
    const next = player.plan.path[player.i];
    applySegment(player.stock, player.plan, prevSeg(player), next);
    if (next.label) player.label = next.label;
    player.i += 1;
  }
  if (player.i >= player.plan.path.length) {
    player.playing = false;
    player.done = true;
    player.label = 'Готово';
    return;
  }
  const prev = prevSeg(player);
  const next = player.plan.path[player.i];
  const dur = player.durs[player.i] || 1;
  const u = Math.min(1, player.t / dur);
  if (next.x != null && prev.x != null) {
    const mid = { x: lerp(prev.x, next.x, u), z: lerp(prev.z, next.z, u), kind: next.kind };
    applySegment(player.stock, player.plan, prev, mid);
  }
  if (next.label) player.label = next.label;
}
