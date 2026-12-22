// Анимация одного перехода токаря: зажим, торец, центр, проход, контроль.
import { solve } from './model.js';

function clamp01(v) {
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function ease(t) {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

export function runGeom(part) {
  const solved = solve(part);
  const steps = ((part && part.steps) || []).map((s, i) => {
    const st = solved.steps && solved.steps[i];
    const len = st && st.len > 0 ? st.len : s && s.len > 0 ? s.len : 0;
    return { d: s && s.d > 0 ? s.d : 0, len };
  });
  let L = solved.overall && solved.overall.hold > 0 ? solved.overall.hold : 0;
  if (!(L > 0)) L = steps.reduce((sum, s) => sum + s.len, 0);
  const stockD = solved.stockD > 0 ? solved.stockD : Math.max(0, ...steps.map((s) => s.d));
  return {
    steps,
    L,
    stockD,
    chuckRight: !!(part && part.settings && part.settings.chuck === 'right'),
    backCenter: !!(part && part.settings && part.settings.backCenter),
  };
}

function blankScene(geom) {
  return {
    stockD: geom.stockD || 22,
    L: geom.L || 40,
    shown: Math.max(36, Math.min(geom.L || 40, 48)),
    jaws: 0,
    center: 0,
    face: 0,
    hole: 0,
    drill: 0,
    lunet: 0,
    gauge: 0,
    flip: 0,
    out: 0,
    profile: geom.steps.map(() => geom.stockD || 22),
    tool: null,
    spin: 0,
    caption: '',
  };
}

function stepSpan(geom, index) {
  const steps = geom.steps;
  if (!steps.length) return { z0: 0, z1: -(geom.L || 40), d: geom.stockD };
  const i = Math.max(0, Math.min(steps.length - 1, index == null ? 0 : index));
  let fromChuck = 0;
  for (let k = 0; k < i; k++) fromChuck += steps[k].len || 0;
  const len = steps[i].len || 0;
  const zChuck = -(geom.L || 0);
  const z0 = zChuck + fromChuck + len;
  const z1 = zChuck + fromChuck;
  return { z0, z1, d: steps[i].d || geom.stockD, len };
}

function setTool(scene, x, z, kind) {
  scene.tool = { x, z, kind: kind || 'cut' };
}

function cutProfile(scene, index, d) {
  if (index == null || index < 0 || index >= scene.profile.length) return;
  if (d > 0 && d < scene.profile[index]) scene.profile[index] = d;
}

export function applyRunCard(scene, card, u, geom) {
  if (!card) return scene;
  const t = ease(u);
  const kind = card.kind || '';
  scene.caption = card.title || '';
  scene.gauge = 0;
  scene.drill = 0;
  scene.out = 0;
  if (kind === 'clamp' || kind === 'remount') {
    scene.jaws = t;
    scene.shown = kind === 'clamp' ? 42 : Math.max(scene.shown, geom.L || 40);
    if (kind === 'remount') scene.center = t;
    setTool(scene, scene.stockD + 6, 8, 'idle');
    return scene;
  }
  if (kind === 'face' || kind === 'length') {
    scene.jaws = 1;
    scene.face = Math.max(scene.face, t);
    const d = card.size && card.kind === 'face' ? scene.stockD : scene.stockD;
    const x = mix(scene.stockD + 2, 1.2, t);
    setTool(scene, x, 0.4, 'face');
    scene.spin = t * 8;
    if (t > 0.98 && kind === 'length') scene.shown = Math.max(24, scene.shown - 1.2);
    return scene;
  }
  if (kind === 'center') {
    scene.jaws = 1;
    scene.hole = t;
    setTool(scene, mix(8, 0.6, t), mix(10, -1.2, t), 'drill');
    scene.spin = t * 6;
    return scene;
  }
  if (kind === 'drill') {
    scene.jaws = 1;
    const peck = t < 0.45 ? t / 0.45 : t < 0.62 ? 1 - (t - 0.45) / 0.17 : (t - 0.62) / 0.38;
    scene.drill = clamp01(peck);
    setTool(scene, 0.8, mix(8, -Math.min(28, scene.L * 0.35), scene.drill), 'drill');
    scene.spin = t * 7;
    return scene;
  }
  if (kind === 'pull') {
    scene.jaws = t < 0.35 ? 1 - t / 0.35 : (t - 0.35) / 0.65;
    scene.shown = mix(42, geom.L || 80, clamp01((t - 0.15) / 0.55));
    scene.center = clamp01((t - 0.62) / 0.38);
    setTool(scene, scene.stockD + 8, 12, 'idle');
    return scene;
  }
  if (kind === 'align') {
    scene.jaws = 1;
    scene.center = 1;
    scene.gauge = t;
    setTool(scene, scene.stockD + 4, mix(-scene.L * 0.2, -scene.L * 0.7, t), 'gauge');
    return scene;
  }
  if (kind === 'jaws') {
    scene.jaws = 1;
    setTool(scene, mix(scene.stockD * 0.7, scene.stockD * 0.45, t), mix(-scene.L + 2, -scene.L - 4, t), 'bore');
    scene.spin = t * 6;
    return scene;
  }
  if (kind === 'lunet') {
    scene.jaws = 1;
    scene.center = scene.center || 1;
    scene.lunet = t;
    setTool(scene, scene.stockD + 6, -scene.L * 0.55, 'idle');
    return scene;
  }
  if (kind === 'turn') {
    scene.jaws = 1;
    if (geom.backCenter) scene.center = 1;
    const span = stepSpan(geom, card.stepIndex);
    const cuts = card.cuts && card.cuts.length ? card.cuts : [{ from: scene.profile[card.stepIndex] || scene.stockD, to: span.d }];
    const n = cuts.length;
    const slot = clamp01(u) * n;
    const pass = Math.min(n - 1, Math.floor(slot));
    const local = slot - pass;
    const cut = cuts[pass];
    const target = cut && cut.to > 0 ? cut.to : span.d;
    const z = mix(span.z0, span.z1, ease(local));
    cutProfile(scene, card.stepIndex, mix(scene.profile[card.stepIndex] || scene.stockD, target, ease(local)));
    setTool(scene, scene.profile[card.stepIndex] || target, z, 'cut');
    scene.spin = u * 10;
    return scene;
  }
  if (kind === 'chamfer') {
    scene.jaws = 1;
    const span = stepSpan(geom, card.stepIndex != null ? card.stepIndex : geom.steps.length - 1);
    const d = scene.profile[card.stepIndex] || span.d || scene.stockD;
    setTool(scene, mix(d + 1, Math.max(1, d - 2.4), t), mix(span.z0 + 1.5, span.z0 - 1.2, t), 'cut');
    scene.spin = t * 6;
    return scene;
  }
  if (kind === 'groove') {
    scene.jaws = 1;
    const span = stepSpan(geom, card.stepIndex);
    const from = scene.profile[card.stepIndex] || span.d;
    const to = card.size ? from : Math.max(1, from - 2);
    const z = (span.z0 + span.z1) / 2;
    setTool(scene, mix(from + 1.5, to, t), z, 'cut');
    scene.spin = t * 5;
    return scene;
  }
  if (kind === 'thread') {
    scene.jaws = 1;
    const span = stepSpan(geom, card.stepIndex);
    const passes = Math.max(3, Math.min(6, card.passes || 4));
    const slot = clamp01(u) * passes;
    const pass = Math.min(passes - 1, Math.floor(slot));
    const local = slot - pass;
    const d = (scene.profile[card.stepIndex] || span.d) - (pass + local) * 0.15;
    setTool(scene, d, mix(span.z0, span.z1, local), 'cut');
    scene.spin = u * 8;
    return scene;
  }
  if (kind === 'flip') {
    scene.jaws = t < 0.5 ? 1 - t * 2 : (t - 0.5) * 2;
    scene.flip = t;
    scene.center = t > 0.7 ? (t - 0.7) / 0.3 : 0;
    setTool(scene, scene.stockD + 8, 10, 'idle');
    return scene;
  }
  if (kind === 'halfcenter') {
    scene.jaws = 1;
    scene.center = t;
    setTool(scene, 2, mix(12, 0, t), 'drill');
    return scene;
  }
  if (kind === 'self') {
    scene.jaws = 1;
    scene.gauge = t;
    const d = scene.profile[scene.profile.length - 1] || scene.stockD;
    setTool(scene, d, mix(-4, -scene.L * 0.45, t), 'gauge');
    return scene;
  }
  if (kind === 'pass') {
    scene.jaws = 1 - t;
    scene.center = 1 - t;
    scene.out = t;
    setTool(scene, scene.stockD + 8, 14, 'idle');
    return scene;
  }
  scene.jaws = Math.max(scene.jaws, 1);
  setTool(scene, mix(scene.stockD + 6, scene.stockD, t), mix(8, -6, t), 'cut');
  scene.spin = t * 4;
  return scene;
}

export function sceneAtStep(part, cards, index, u) {
  const geom = runGeom(part);
  const scene = blankScene(geom);
  const list = cards || [];
  const last = Math.max(0, Math.min(list.length - 1, index || 0));
  for (let i = 0; i < last; i++) applyRunCard(scene, list[i], 1, geom);
  if (list[last]) applyRunCard(scene, list[last], clamp01(u), geom);
  scene.geom = geom;
  return scene;
}

export function actionDuration(card) {
  if (!card) return 2400;
  if (card.kind === 'turn' || card.kind === 'thread') return 4200;
  if (card.kind === 'face' || card.kind === 'length' || card.kind === 'drill' || card.kind === 'center') return 3200;
  return 2600;
}

export function drawRunScene(canvas, scene) {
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
  if (!scene) return;

  const geom = scene.geom || { chuckRight: false, steps: [] };
  const L = Math.max(scene.shown || scene.L || 40, 24);
  const rMax = Math.max(scene.stockD / 2, 6);
  const left = 28;
  const right = 26;
  const scaleZ = (w - left - right) / L;
  const scaleR = Math.min((h - 46) / (rMax * 2.3), scaleZ * 1.8);
  const cy = h * 0.56;
  const chuckRight = !!geom.chuckRight;
  const Xz = (z) => (chuckRight ? left + (-z) * scaleZ : left + (L + z) * scaleZ);
  const Yr = (r) => cy - r * scaleR;

  const jawX = chuckRight ? w - 16 : 8;
  const open = (1 - (scene.jaws || 0)) * 7;
  ctx.fillStyle = '#6d675e';
  ctx.fillRect(jawX, cy - rMax * scaleR - 10 - open, 14, 8);
  ctx.fillRect(jawX, cy + rMax * scaleR + 2 + open, 14, 8);

  const steps = geom.steps || [];
  ctx.beginPath();
  const stations = [];
  if (steps.length && scene.shown >= (scene.L || 0) - 1) {
    let along = 0;
    const order = steps.map((s, i) => ({ len: s.len || 0, d: scene.profile[i] || scene.stockD }));
    if (chuckRight) order.reverse();
    for (const item of order) {
      const z0 = chuckRight ? -along : -L + along;
      const z1 = chuckRight ? -(along + item.len) : -L + along + item.len;
      stations.push({ z0, z1, d: item.d });
      along += item.len;
    }
  } else {
    stations.push({ z0: -L, z1: 0, d: scene.stockD });
  }
  ctx.moveTo(Xz(stations[0].z0), Yr(stations[0].d / 2));
  for (const st of stations) {
    ctx.lineTo(Xz(st.z0), Yr(st.d / 2));
    ctx.lineTo(Xz(st.z1), Yr(st.d / 2));
  }
  for (let i = stations.length - 1; i >= 0; i--) {
    const st = stations[i];
    ctx.lineTo(Xz(st.z1), cy + (st.d / 2) * scaleR);
    ctx.lineTo(Xz(st.z0), cy + (st.d / 2) * scaleR);
  }
  ctx.closePath();
  ctx.fillStyle = '#cfc6b1';
  ctx.fill();
  ctx.strokeStyle = '#3a3a38';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  if (scene.hole > 0.05 || scene.drill > 0.05) {
    const depth = (scene.drill > 0 ? scene.drill : scene.hole) * 16;
    ctx.fillStyle = '#f3efe4';
    ctx.beginPath();
    ctx.moveTo(Xz(0), cy - 3);
    ctx.lineTo(Xz(-depth), cy);
    ctx.lineTo(Xz(0), cy + 3);
    ctx.closePath();
    ctx.fill();
  }

  ctx.save();
  ctx.setLineDash([8, 4, 2, 4]);
  ctx.strokeStyle = '#8a8478';
  ctx.beginPath();
  ctx.moveTo(left - 4, cy);
  ctx.lineTo(left + L * scaleZ + 4, cy);
  ctx.stroke();
  ctx.restore();

  if (scene.center > 0.02) {
    const tip = mix(18, 0, scene.center);
    const x = Xz(tip);
    ctx.fillStyle = '#8d8680';
    ctx.beginPath();
    ctx.moveTo(x, cy);
    ctx.lineTo(x + (chuckRight ? -12 : 12), cy - 5);
    ctx.lineTo(x + (chuckRight ? -12 : 12), cy + 5);
    ctx.closePath();
    ctx.fill();
  }

  if (scene.lunet > 0.02) {
    const z = -L * 0.55;
    const gap = mix(16, 2, scene.lunet);
    ctx.strokeStyle = '#3d5a40';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(Xz(z), cy - rMax * scaleR - gap);
    ctx.lineTo(Xz(z), cy - rMax * scaleR - gap + 10);
    ctx.moveTo(Xz(z), cy + rMax * scaleR + gap);
    ctx.lineTo(Xz(z), cy + rMax * scaleR + gap - 10);
    ctx.stroke();
  }

  if (scene.gauge > 0.02 && scene.tool) {
    const x = Xz(scene.tool.z);
    const r = Math.max(4, (scene.tool.x || scene.stockD) / 2) * scaleR;
    ctx.strokeStyle = '#1d4e89';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 8, cy - r - 6);
    ctx.lineTo(x + 8, cy - r - 6);
    ctx.lineTo(x + 8, cy + r + 6);
    ctx.lineTo(x - 8, cy + r + 6);
    ctx.stroke();
  }

  const tool = scene.tool;
  if (tool && tool.kind !== 'idle' && tool.kind !== 'gauge') {
    const tx = Xz(tool.z || 0);
    const ty = tool.kind === 'drill' ? cy : Yr(Math.max(0, (tool.x || 0) / 2));
    ctx.fillStyle = tool.kind === 'drill' ? '#5c6b7a' : '#ff9f0a';
    ctx.beginPath();
    if (tool.kind === 'drill') {
      ctx.moveTo(tx, cy);
      ctx.lineTo(tx + (chuckRight ? -16 : 16), cy - 3);
      ctx.lineTo(tx + (chuckRight ? -16 : 16), cy + 3);
    } else {
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + (chuckRight ? 18 : -18), ty - 9);
      ctx.lineTo(tx + (chuckRight ? 18 : -18), ty + 9);
    }
    ctx.closePath();
    ctx.fill();
  }

  if (scene.spin > 0) {
    ctx.strokeStyle = 'rgba(60,55,48,0.22)';
    ctx.beginPath();
    ctx.ellipse(Xz(-L / 2), cy, 5, Math.max(5, rMax * scaleR * 0.35), scene.spin, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#3e3a34';
  ctx.font = '600 11px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Ø' + String(Math.round(scene.stockD * 10) / 10).replace('.', ',') + ' заготовка', 8, 6);
  ctx.textAlign = 'right';
  ctx.fillText(scene.caption || '', w - 8, 6);

  if (scene.out > 0.02) {
    ctx.globalAlpha = scene.out;
    ctx.fillStyle = '#3e3a34';
    ctx.textAlign = 'center';
    ctx.fillText('деталь снята', w / 2, h - 16);
    ctx.globalAlpha = 1;
  }
}
