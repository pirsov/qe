// Анимация одного перехода токаря: зажим, торец, центр, проход, контроль.
import { solve, blankFitsSpindle } from './model.js';
import { centerClearMm } from './shop.js';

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

function chuckHoldsFirst(part, steps) {
  if (!steps.length) return true;
  const d0 = steps[0].d || 0;
  const d1 = steps[steps.length - 1].d || 0;
  return d0 + 0.05 >= d1;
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
  const collar = part && part.settings && part.settings.backCenter ? centerClearMm(part) : 0;
  return {
    steps,
    L,
    collar,
    work: L + (collar > 0 ? collar : 0),
    stockD,
    grip: 28,
    hang: 6,
    faceT: 1,
    chuckFirst: chuckHoldsFirst(part, steps),
    chuckRight: !!(part && part.settings && part.settings.chuck === 'right'),
    backCenter:
      !!(part && part.settings && part.settings.backCenterLock && part.settings.backCenter) ||
      (!blankFitsSpindle(part) && !!(part && part.settings && part.settings.backCenter)),
    inSpindle:
      blankFitsSpindle(part) && !(part && part.settings && part.settings.backCenterLock && part.settings.backCenter),
  };
}

function blankScene(geom) {
  return {
    stockD: geom.stockD || 22,
    L: geom.work || geom.L || 40,
    shown: geom.hang || 6,
    faceCut: 0,
    jaws: 0,
    center: 0,
    hole: 0,
    hole2: 0,
    drill: 0,
    lunet: 0,
    gauge: 0,
    flip: 0,
    reversed: false,
    gripBig: false,
    faceSeat: false,
    seat: 0,
    stick: 0,
    out: 0,
    profile: geom.steps.map(() => geom.stockD || 22),
    cut: null,
    chamfer: 0,
    groove: null,
    tool: null,
    spin: 0,
    caption: '',
  };
}

function runStepOrder(geom, reversed) {
  const order = geom.steps.map((_, i) => i);
  if (!geom.chuckFirst) order.reverse();
  if (reversed) order.reverse();
  return order;
}

function faceStub(geom) {
  return (geom.hang || 6) + 2;
}

function stepLen(geom, i) {
  return geom.steps[i] && geom.steps[i].len > 0 ? geom.steps[i].len : 0;
}

function seatedOutside(scene, geom) {
  const order = runStepOrder(geom, scene.reversed);
  const seat = scene.seat == null ? 1 : clamp01(scene.seat);
  const stub = faceStub(geom);
  if (scene.gripBig && order.length > 1) {
    const big = order[order.length - 1];
    const len = stepLen(geom, big);
    return mix(len, Math.min(len, stub), seat);
  }
  let out = 0;
  for (let n = 0; n < order.length; n++) {
    const i = order[n];
    const len = stepLen(geom, i);
    const d = scene.profile[i] || (geom.steps[i] && geom.steps[i].d) || 0;
    if (n === 0 && d >= 12) out += mix(len, Math.min(len, stub), seat);
    else out += len;
  }
  return out;
}

function layoutStations(scene, geom) {
  const work = geom.work || geom.L || 40;
  const zChuck = -work;
  const order = runStepOrder(geom, scene.reversed);
  const stations = [];
  let along = 0;
  if (scene.faceSeat && scene.gripBig && order.length > 1) {
    const thin = order[0];
    const thinLen = stepLen(geom, thin);
    const big = order[order.length - 1];
    const bigLen = stepLen(geom, big);
    const outside = seatedOutside(scene, geom);
    const insideBig = Math.max(0, bigLen - outside);
    stations.push({
      i: thin,
      inside: true,
      z0: zChuck - insideBig - thinLen,
      z1: zChuck - insideBig,
      d: scene.profile[thin] || scene.stockD,
    });
    if (insideBig > 0.05) {
      stations.push({
        i: big,
        inside: true,
        z0: zChuck - insideBig,
        z1: zChuck,
        d: scene.profile[big] || scene.stockD,
      });
    }
    stations.push({
      i: big,
      z0: zChuck,
      z1: zChuck + outside,
      d: scene.profile[big] || scene.stockD,
    });
    return stations;
  }
  if (scene.faceSeat && !scene.gripBig && order.length) {
    const seat = scene.seat == null ? 1 : clamp01(scene.seat);
    const first = order[0];
    const firstLen = stepLen(geom, first);
    const firstD = scene.profile[first] || (geom.steps[first] && geom.steps[first].d) || 0;
    const outside = firstD >= 12 ? mix(firstLen, Math.min(firstLen, faceStub(geom)), seat) : firstLen;
    const inside = Math.max(0, firstLen - outside);
    if (inside > 0.05) {
      stations.push({
        i: first,
        inside: true,
        z0: zChuck - inside,
        z1: zChuck,
        d: scene.profile[first] || scene.stockD,
      });
    }
    stations.push({
      i: first,
      z0: zChuck,
      z1: zChuck + outside,
      d: scene.profile[first] || scene.stockD,
    });
    along = outside;
    for (let n = 1; n < order.length; n++) {
      const i = order[n];
      const len = stepLen(geom, i);
      stations.push({ i, z0: zChuck + along, z1: zChuck + along + len, d: scene.profile[i] || scene.stockD });
      along += len;
    }
    return stations;
  }
  if (scene.gripBig && order.length > 1) {
    const thin = order[0];
    const thinLen = geom.steps[thin] && geom.steps[thin].len > 0 ? geom.steps[thin].len : 0;
    stations.push({
      i: thin,
      inside: true,
      z0: zChuck - thinLen,
      z1: zChuck,
      d: scene.profile[thin] || scene.stockD,
    });
    along = 0;
    for (let n = 1; n < order.length; n++) {
      const i = order[n];
      const len = geom.steps[i] && geom.steps[i].len > 0 ? geom.steps[i].len : 0;
      stations.push({ i, z0: zChuck + along, z1: zChuck + along + len, d: scene.profile[i] || scene.stockD });
      along += len;
    }
    return stations;
  }
  for (const i of order) {
    const len = geom.steps[i] && geom.steps[i].len > 0 ? geom.steps[i].len : 0;
    stations.push({
      i,
      z0: zChuck + along,
      z1: zChuck + along + len,
      d: scene.profile[i] || scene.stockD,
    });
    along += len;
  }
  if (geom.collar > 0.05) {
    const free = order[order.length - 1];
    stations.push({
      i: free,
      collar: true,
      z0: zChuck + along,
      z1: zChuck + along + geom.collar,
      d: scene.profile[free] || scene.stockD,
    });
  }
  return stations;
}

function turnRange(card, geom) {
  const last = Math.max(0, geom.steps.length - 1);
  const a = card && card.x && card.x.a != null ? card.x.a : card && card.stepIndex != null ? card.stepIndex : 0;
  const b = card && card.x && card.x.b != null ? card.x.b : a;
  return { a: Math.max(0, Math.min(last, a)), b: Math.max(0, Math.min(last, b)) };
}

function inRange(i, range) {
  const lo = Math.min(range.a, range.b);
  const hi = Math.max(range.a, range.b);
  return i >= lo && i <= hi;
}

function spanOfRange(scene, geom, range) {
  const stations = layoutStations(scene, geom).filter((st) => inRange(st.i, range));
  if (!stations.length) return { zFree: 0, zChuck: -(geom.work || 40), len: geom.work || 40 };
  let z0 = stations[0].z0;
  let z1 = stations[0].z1;
  for (const st of stations) {
    z0 = Math.min(z0, st.z0, st.z1);
    z1 = Math.max(z1, st.z0, st.z1);
  }
  return { zChuck: z0, zFree: z1, len: z1 - z0 };
}

function faceNow(scene, geom) {
  const work = geom.work || geom.L || 40;
  if (scene.gripBig || scene.faceSeat) {
    const stations = layoutStations(scene, geom).filter((st) => !st.inside);
    const zFree = stations.length ? stations[stations.length - 1].z1 : -work + (scene.shown || 40);
    return zFree - (scene.faceCut || 0);
  }
  const shown = Math.max(12, Math.min(work, scene.shown || work));
  return -work + shown - (scene.faceCut || 0);
}

function setTool(scene, x, z, kind) {
  scene.tool = { x, z, kind: kind || 'cut' };
}

function cutProfile(scene, range, d) {
  if (!(d > 0)) return;
  for (let i = 0; i < scene.profile.length; i++) {
    if (inRange(i, range) && d < scene.profile[i]) scene.profile[i] = d;
  }
}

function feedPass(u, passes) {
  const n = Math.max(1, passes);
  const slot = clamp01(u) * n;
  const pass = Math.min(n - 1, Math.floor(slot));
  const local = slot - pass;
  return { pass, local };
}

function faceTake(card, geom, kind) {
  const passes = Math.max(1, (card && card.passes) || 1);
  const each = card && card.t > 0 ? card.t : kind === 'face' ? geom.faceT || 1 : 1;
  return each * passes;
}

export function applyRunCard(scene, card, u, geom) {
  if (!card) return scene;
  const t = ease(u);
  const kind = card.kind || '';
  scene.caption = card.title || '';
  scene.gauge = 0;
  scene.drill = 0;
  scene.cut = null;
  if (kind === 'stock' || kind === 'heat' || kind === 'bench' || kind === 'inspect') {
    scene.out = 1;
    setTool(scene, scene.stockD + 8, 8, 'idle');
    scene.spin = 0;
    return scene;
  }
  if (kind === 'clamp') {
    scene.out = 0;
    scene.reversed = false;
    scene.shown = (card.x && card.x.hang) || geom.hang || 6;
    if (card.x && card.x.hang > 0) geom.hang = card.x.hang;
    if (card.x && card.x.grip > 0) geom.grip = card.x.grip;
    scene.jaws = t;
    scene.center = 0;
    scene.faceCut = 0;
    setTool(scene, scene.stockD + 8, 8, 'idle');
    return scene;
  }
  if (kind === 'remount') {
    scene.out = 0;
    scene.reversed = !!(card.x && card.x.spindle && !card.x.thick);
    scene.half = 0;
    if (card.x && card.x.out > 0) scene.stick = card.x.out;
    scene.shown = scene.stick > 0 ? scene.stick : card.x && card.x.out > 0 ? card.x.out : geom.work || scene.shown;
    scene.jaws = t;
    scene.center = card.x && card.x.center ? t : card.x && card.x.spindle ? 0 : t;
    setTool(scene, scene.stockD + 8, 8, 'idle');
    return scene;
  }
  if (kind === 'face' || kind === 'length') {
    scene.out = 0;
    scene.jaws = 1;
    if (scene.stick > 0) scene.shown = scene.stick;
    scene.half = 0;
    scene.center = 0;
    scene.zRead = Math.max(0, (card.t || 0) * Math.max(1, card.passes || 1) * (1 - (u >= 1 ? 1 : u)));
    const hang = geom.hang || 6;
    const seatIn = geom.inSpindle && !scene.gripBig && scene.stick > hang + 8;
    if (seatIn || scene.faceSeat) {
      scene.faceSeat = true;
      scene.seat = scene.gripBig || !seatIn ? 1 : ease(Math.min(1, u / 0.28));
      scene.shown = seatedOutside(scene, geom);
      scene.stick = scene.shown;
    }
    const reseat = seatIn || (!geom.inSpindle && !scene.half && !(scene.stick > hang + 0.4) && scene.shown > hang + 0.4);
    if (reseat && !seatIn) scene.shown = mix(scene.shown, hang, ease(Math.min(1, u / 0.28)));
    const cutU = !reseat ? u : u < 0.28 ? 0 : (u - 0.28) / 0.72;
    const passes = Math.max(1, card.passes || 1);
    const { pass, local } = feedPass(cutU, passes);
    const radial = cutU <= 0 ? 0 : local < 0.82 ? ease(local / 0.82) : 1;
    const take = faceTake(card, geom, kind);
    const base = scene.faceCut || 0;
    const done = cutU >= 1 ? 1 : cutU <= 0 ? 0 : (pass + (local > 0.82 ? 1 : radial)) / passes;
    scene.faceCut = base + take * done;
    const faceZ = faceNow(scene, geom);
    const free = runStepOrder(geom, scene.reversed).slice(-1)[0];
    const reach = scene.shown < (geom.work || 0) - 1 ? scene.profile[free] || scene.stockD : scene.profile[free] || scene.stockD;
    setTool(scene, mix(reach + 1.2, 0.6, radial), faceZ, 'face');
    scene.spin = 0.4 + t * 8;
    return scene;
  }
  if (kind === 'center') {
    scene.out = 0;
    scene.jaws = 1;
    const machined = scene.profile.some((d) => d < scene.stockD - 0.2);
    if (!machined && !(scene.stick > (geom.hang || 6) + 1)) scene.shown = geom.hang || 6;
    else if (scene.stick > 0) scene.shown = scene.stick;
    if (card.x && card.x.second) scene.hole2 = t;
    else if (scene.reversed) scene.hole2 = t;
    else scene.hole = t;
    const approach = t < 0.35 ? t / 0.35 : 1;
    const feed = t < 0.35 ? 0 : (t - 0.35) / 0.65;
    const faceZ = faceNow(scene, geom);
    setTool(scene, mix(4, 0.3, feed), faceZ + mix(14, -2.2, approach) - feed * 1.2, 'drill');
    scene.spin = 0.3 + t * 7;
    return scene;
  }
  if (kind === 'drill') {
    scene.out = 0;
    scene.jaws = 1;
    scene.shown = geom.hang || 6;
    const peck = t < 0.42 ? t / 0.42 : t < 0.58 ? 1 - (t - 0.42) / 0.16 : (t - 0.58) / 0.42;
    scene.drill = clamp01(peck);
    const faceZ = faceNow(scene, geom);
    const depth = Math.min(28, (geom.L || 40) * 0.28);
    setTool(scene, Math.max(1, (card.x && card.x.d) || 6), faceZ + mix(12, -depth, scene.drill), 'drill');
    scene.spin = 0.3 + t * 7;
    return scene;
  }
  if (kind === 'pull') {
    scene.out = 0;
    const hang = geom.hang || 6;
    const out = card.x && card.x.out > 0 ? card.x.out : geom.work || hang;
    scene.jaws = t < 0.28 ? 1 - t / 0.28 : t < 0.72 ? 0.15 : (t - 0.72) / 0.28;
    scene.faceCut = 0;
    scene.shown = mix(hang, out, ease(clamp01((t - 0.22) / 0.5)));
    if (u >= 1) scene.shown = out;
    scene.stick = out;
    scene.center = card.x && card.x.center ? clamp01((t - 0.7) / 0.3) : card.x && card.x.spindle ? 0 : clamp01((t - 0.7) / 0.3);
    setTool(scene, scene.stockD + 10, 10, 'idle');
    return scene;
  }
  if (kind === 'align') {
    scene.out = 0;
    scene.jaws = 1;
    scene.shown = geom.work || scene.shown;
    scene.center = 1;
    scene.gauge = t;
    const faceZ = faceNow(scene, geom);
    setTool(scene, (scene.profile[runStepOrder(geom, scene.reversed)[0]] || scene.stockD) + 0.2, mix(faceZ - 8, faceZ - (geom.work || 40) * 0.62, t), 'gauge');
    return scene;
  }
  if (kind === 'jaws') {
    scene.jaws = 1;
    scene.shown = Math.min(scene.shown, 36);
    const { local } = feedPass(u, 2);
    setTool(scene, mix(scene.stockD * 0.72, scene.stockD * 0.5, ease(local)), mix(2, -8, ease(local)), 'bore');
    scene.spin = 0.3 + t * 6;
    return scene;
  }
  if (kind === 'turn') {
    scene.out = 0;
    scene.jaws = 1;
    if (card.x && card.x.out > 0) scene.stick = card.x.out;
    scene.shown = scene.stick > 0 ? scene.stick : geom.work || scene.shown;
    if (geom.backCenter || (card.x && card.x.center)) scene.center = 1;
    else scene.center = 0;
    const range = turnRange(card, geom);
    const span = spanOfRange(scene, geom, range);
    const shoulder = card.phase === 'rough' && card.x && card.x.atChuck === false ? 0.5 : 0;
    const zStop = span.zChuck + shoulder;
    const cuts = card.cuts && card.cuts.length ? card.cuts : [{ from: scene.stockD, to: geom.steps[range.a] ? geom.steps[range.a].d : scene.stockD }];
    const { pass, local } = feedPass(u, cuts.length);
    const cut = cuts[pass] || cuts[cuts.length - 1];
    const fromD = cut.from > 0 ? cut.from : scene.stockD;
    const toD = cut.to > 0 ? cut.to : fromD;
    let z = span.zFree;
    let dia = fromD;
    if (local < 0.12) {
      z = mix(span.zFree + 2.4, span.zFree, ease(local / 0.12));
      dia = mix(fromD + 2.2, toD, ease(local / 0.12));
    } else if (local < 0.86) {
      const f = ease((local - 0.12) / 0.74);
      z = mix(span.zFree, zStop, f);
      dia = toD;
      scene.cut = { a: range.a, b: range.b, fromD, toD, z };
    } else {
      z = mix(zStop, zStop - 1.6, ease((local - 0.86) / 0.14));
      dia = mix(toD, toD + 3.2, ease((local - 0.86) / 0.14));
      scene.cut = { a: range.a, b: range.b, fromD, toD, z: zStop };
    }
    if (u >= 1) cutProfile(scene, range, toD);
    else if (pass > 0) cutProfile(scene, range, cuts[pass - 1].to);
    setTool(scene, dia, z, 'cut');
    scene.spin = 0.4 + u * 10;
    return scene;
  }
  if (kind === 'chamfer') {
    scene.jaws = 1;
    scene.shown = geom.work || scene.shown;
    const faceZ = faceNow(scene, geom);
    const free = runStepOrder(geom, scene.reversed).slice(-1)[0];
    const d = scene.profile[free] || scene.stockD;
    scene.chamfer = t;
    setTool(scene, mix(d + 1.2, Math.max(1.2, d - 3), t), mix(faceZ + 1.1, faceZ - 1.4, t), 'cut');
    scene.spin = 0.3 + t * 6;
    return scene;
  }
  if (kind === 'groove') {
    scene.jaws = 1;
    scene.shown = geom.work || scene.shown;
    const range = turnRange(card, geom);
    const span = spanOfRange(scene, geom, range);
    const from = scene.profile[range.a] || scene.stockD;
    const to = Math.max(1, from - 2.2);
    const z = (span.zFree + span.zChuck) / 2;
    scene.groove = { index: range.a, z, d: mix(from, to, t), w: 3 };
    setTool(scene, mix(from + 1.6, to, t), z, 'cut');
    scene.spin = 0.3 + t * 5;
    return scene;
  }
  if (kind === 'thread') {
    scene.jaws = 1;
    scene.shown = geom.work || scene.shown;
    const range = turnRange(card, geom);
    const span = spanOfRange(scene, geom, range);
    const passes = Math.max(3, Math.min(6, card.passes || 4));
    const { pass, local } = feedPass(u, passes);
    const d = (scene.profile[range.a] || scene.stockD) - (pass + ease(local)) * 0.18;
    const z = local < 0.12 ? mix(span.zFree + 2, span.zFree, local / 0.12) : mix(span.zFree, span.zChuck + 1, (local - 0.12) / 0.88);
    setTool(scene, d, z, 'cut');
    scene.spin = 0.3 + u * 8;
    return scene;
  }
  if (kind === 'flip') {
    scene.out = 0;
    const spindle = !!(card.x && card.x.spindle);
    if (spindle && card.x.out > 0) scene.stick = card.x.out;
    scene.shown = scene.stick > 0 ? scene.stick : spindle && card.x.out > 0 ? card.x.out : geom.work || scene.shown;
    scene.jaws = t < 0.42 ? 1 - t / 0.42 : t < 0.58 ? 0.08 : (t - 0.58) / 0.42;
    scene.center = spindle ? 0 : t < 0.35 ? 1 - t / 0.35 : t > 0.78 ? (t - 0.78) / 0.22 : 0;
    scene.flip = t;
    scene.half = 0;
    if (u >= 0.5) {
      scene.reversed = card.x && card.x.gripBig ? true : !scene.reversed;
      scene.gripBig = !!(card.x && card.x.gripBig);
      if (scene.gripBig) {
        scene.faceSeat = true;
        scene.seat = 1;
        scene.shown = seatedOutside(scene, geom);
        scene.stick = scene.shown;
      }
    }
    if (u >= 1) scene.flip = 0;
    setTool(scene, scene.stockD + 10, 12, 'idle');
    return scene;
  }
  if (kind === 'halfcenter') {
    scene.jaws = 1;
    if (card.x && card.x.out > 0) scene.stick = card.x.out;
    scene.shown = scene.stick > 0 ? scene.stick : geom.work || scene.shown;
    scene.center = t;
    scene.half = 1;
    setTool(scene, 1.2, mix(faceNow(scene, geom) + 12, faceNow(scene, geom) - 0.3, t), 'drill');
    return scene;
  }
  if (kind === 'self') {
    scene.jaws = 1;
    scene.shown = scene.stick > 0 ? scene.stick : geom.work || scene.shown;
    scene.gauge = t;
    const faceZ = faceNow(scene, geom);
    const order = runStepOrder(geom, scene.reversed);
    const free = order[order.length - 1];
    const gaugeD = scene.profile[free] || scene.stockD;
    setTool(scene, gaugeD, mix(faceZ - 4, faceZ - Math.min(18, (scene.shown || 40) * 0.35), t), 'gauge');
    return scene;
  }
  if (kind === 'lunet') {
    scene.jaws = 1;
    scene.lunet = t;
    scene.shown = scene.stick > 0 ? scene.stick : geom.work || scene.shown;
    setTool(scene, scene.stockD + 8, 8, 'idle');
    return scene;
  }
  if (kind === 'pass') {
    scene.jaws = 1 - t;
    scene.center = scene.center > 0.02 ? Math.max(0, scene.center * (1 - t)) : 0;
    scene.half = 0;
    scene.lunet = 0;
    scene.out = t;
    scene.shown = scene.stick > 0 ? scene.stick : geom.work || scene.shown;
    setTool(scene, scene.stockD + 10, 12, 'idle');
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
  scene.faceZ = faceNow(scene, geom);
  return scene;
}

export function actionDuration(card) {
  if (!card) return 2400;
  if (card.kind === 'turn' || card.kind === 'thread') return 4600;
  if (card.kind === 'face' || card.kind === 'length' || card.kind === 'drill' || card.kind === 'center' || card.kind === 'pull') return 3400;
  return 2800;
}

const latheImages = {};
let latheCanvas = null;
let latheScene = null;

function latheSprite(name) {
  if (typeof Image === 'undefined' || typeof TOKAR_LATHE === 'undefined' || !TOKAR_LATHE[name]) return null;
  if (latheImages[name]) return latheImages[name];
  const img = new Image();
  img.onload = () => {
    if (latheCanvas && latheScene) drawRunScene(latheCanvas, latheScene);
  };
  img.src = TOKAR_LATHE[name];
  latheImages[name] = img;
  return img;
}

function drawLatheSprite(ctx, name, x, y, w, h, ax, ay, flip) {
  const img = latheSprite(name);
  if (!img || !img.complete || !img.naturalWidth) return false;
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -ax * w, -ay * h, w, h);
  ctx.restore();
  return true;
}

function metalFill(ctx, cy, rPx, machined) {
  const g = ctx.createLinearGradient(0, cy - rPx, 0, cy + rPx);
  if (machined) {
    g.addColorStop(0, '#f4f7f8');
    g.addColorStop(0.16, '#d5dde2');
    g.addColorStop(0.38, '#9aa7b0');
    g.addColorStop(0.52, '#e7eef2');
    g.addColorStop(0.7, '#7d8b94');
    g.addColorStop(1, '#4e5b64');
  } else {
    g.addColorStop(0, '#efe6d4');
    g.addColorStop(0.22, '#cbb892');
    g.addColorStop(0.48, '#a89068');
    g.addColorStop(0.62, '#d9c7a4');
    g.addColorStop(1, '#6f5c40');
  }
  return g;
}

function drawChuck(ctx, xFace, cy, rPx, jaws, right) {
  const bodyW = 58;
  const bodyH = Math.max(46, rPx + 32);
  const dir = right ? 1 : -1;
  const x0 = right ? xFace : xFace - bodyW;
  if (!drawLatheSprite(ctx, 'chuck', right ? xFace + bodyW : xFace, cy, bodyW + 8, bodyH * 2, right ? 1 : 0.84, 0.5, right)) {
    const grad = ctx.createLinearGradient(x0, cy - bodyH, x0 + bodyW, cy + bodyH);
    grad.addColorStop(0, '#8d8880');
    grad.addColorStop(0.45, '#4a4640');
    grad.addColorStop(1, '#242220');
    ctx.fillStyle = grad;
    ctx.fillRect(x0, cy - bodyH, bodyW, bodyH * 2);
    ctx.strokeStyle = '#1a1816';
    ctx.strokeRect(x0 + 0.5, cy - bodyH + 0.5, bodyW - 1, bodyH * 2 - 1);
  }
  ctx.fillStyle = '#2c3136';
  ctx.font = '600 11px Arial, sans-serif';
  ctx.textAlign = right ? 'right' : 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('патрон', right ? xFace + 4 : xFace - 4, cy - bodyH - 3);
  return dir;
}

function drawChuckJaws(ctx, xFace, cy, rPx, jaws, right) {
  const open = (1 - clamp01(jaws)) * 11;
  const jawW = 24;
  const jawH = 13;
  const jx = right ? xFace - 6 : xFace - jawW + 6;
  const upperY = cy - rPx - jawH - open + 4;
  if (!drawLatheSprite(ctx, 'jaw', jx, upperY, jawW, jawH, 0, 0, false)) {
    ctx.fillStyle = '#b7b1a6';
    ctx.fillRect(jx, upperY, jawW, jawH);
    ctx.strokeStyle = '#2a2824';
    ctx.strokeRect(jx + 0.5, upperY + 0.5, jawW - 1, jawH - 1);
  }
  ctx.save();
  ctx.translate(jx, cy + rPx + open + jawH - 4);
  ctx.scale(1, -1);
  if (!drawLatheSprite(ctx, 'jaw', 0, 0, jawW, jawH, 0, 0, false)) {
    ctx.fillStyle = '#b7b1a6';
    ctx.fillRect(0, 0, jawW, jawH);
  }
  ctx.restore();
}

function drawCenter(ctx, xFace, cy, outward, amount, half) {
  if (amount <= 0.02) return;
  const tip = xFace + outward * mix(18, half ? 1.2 : -0.6, amount);
  const sprite = half ? 'halfcenter' : 'center';
  if (drawLatheSprite(ctx, sprite, tip, cy, 118, 38, 0.02, 0.5, outward < 0)) {
    ctx.fillStyle = '#2c3136';
    ctx.font = '600 11px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(half ? 'полуцентр' : 'центр', tip + outward * 62, cy + 24);
    return;
  }
  const base = tip + outward * (half ? 11 : 14);
  ctx.beginPath();
  ctx.moveTo(tip, cy);
  ctx.lineTo(base, cy - (half ? 4.2 : 6.2));
  ctx.lineTo(base, cy + (half ? 4.2 : 6.2));
  ctx.closePath();
  const cone = ctx.createLinearGradient(tip, cy - 6, base, cy + 6);
  cone.addColorStop(0, '#f7f3ea');
  cone.addColorStop(0.55, '#d5cfc2');
  cone.addColorStop(1, '#9e978a');
  ctx.fillStyle = cone;
  ctx.fill();
  ctx.strokeStyle = '#2a2824';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  const qx = outward > 0 ? base : base - 26;
  const quill = ctx.createLinearGradient(0, cy - 6, 0, cy + 6);
  quill.addColorStop(0, '#ece7dc');
  quill.addColorStop(0.5, '#c4beb2');
  quill.addColorStop(1, '#8f897e');
  ctx.fillStyle = quill;
  ctx.fillRect(qx, cy - 6, 26, 12);
  ctx.strokeRect(qx + 0.5, cy - 5.5, 25, 11);
  ctx.strokeStyle = 'rgba(60,56,50,0.45)';
  for (let k = 1; k < 5; k++) {
    ctx.beginPath();
    ctx.moveTo(qx + k * 5, cy - 5);
    ctx.lineTo(qx + k * 5, cy - 2);
    ctx.stroke();
  }
  const bodyX = outward > 0 ? qx + 24 : qx - 18;
  ctx.fillStyle = '#6f6a62';
  ctx.fillRect(bodyX, cy - 16, 18, 32);
  ctx.strokeStyle = '#2a2824';
  ctx.strokeRect(bodyX + 0.5, cy - 15.5, 17, 31);
  ctx.fillStyle = '#3f3c38';
  ctx.fillRect(bodyX + 4, cy - 3, 10, 6);
  ctx.fillStyle = '#3e3a34';
  ctx.font = '600 11px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(half ? 'полуцентр' : 'центр', bodyX + 9, cy + 18);
}

function drawTool(ctx, tx, ty, kind, right, holdY) {
  const dir = right ? 1 : -1;
  const top = Math.min(ty - 10, holdY == null ? ty - 18 : holdY);
  if (kind === 'drill' && drawLatheSprite(ctx, 'drill', tx, ty, 78, 20, 0.02, 0.5, right)) return;
  if (kind === 'face' && drawLatheSprite(ctx, 'tool-face', tx, ty, 78, 44, 0.07, 0.9, right)) return;
  if (kind === 'bore' && drawLatheSprite(ctx, 'tool-bore', tx, ty, 84, 30, 0.05, 0.5, right)) return;
  if (kind !== 'drill' && kind !== 'face' && kind !== 'bore' && drawLatheSprite(ctx, 'tool-turn', tx, ty, 78, 44, 0.06, 0.9, right)) return;
  if (kind === 'drill') {
    ctx.fillStyle = '#8b97a4';
    ctx.strokeStyle = '#24303a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - dir * 6, ty - 2.2);
    ctx.lineTo(tx - dir * 11, ty - 3.6);
    ctx.lineTo(tx - dir * 28, ty - 3.6);
    ctx.lineTo(tx - dir * 28, ty + 3.6);
    ctx.lineTo(tx - dir * 11, ty + 3.6);
    ctx.lineTo(tx - dir * 6, ty + 2.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#e7edf2';
    ctx.beginPath();
    ctx.moveTo(tx - dir * 12, ty - 2.4);
    ctx.lineTo(tx - dir * 24, ty + 1.6);
    ctx.moveTo(tx - dir * 12, ty + 2.4);
    ctx.lineTo(tx - dir * 24, ty - 1.6);
    ctx.stroke();
    return;
  }
  const shank = 34;
  const sx = kind === 'face' ? (right ? tx - shank - 4 : tx + 4) : right ? tx + 10 : tx - 10 - shank;
  ctx.fillStyle = '#4e5964';
  ctx.fillRect(sx, top - 12, shank, 12);
  ctx.fillStyle = '#2f3842';
  ctx.fillRect(sx + 3, top - 9, shank - 6, 3);
  ctx.strokeStyle = '#15181c';
  ctx.lineWidth = 1;
  ctx.strokeRect(sx + 0.5, top - 11.5, shank - 1, 11);
  ctx.fillStyle = '#c4b49a';
  ctx.beginPath();
  ctx.arc(sx + shank / 2, top - 6, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#6d7782';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(kind === 'face' ? tx - dir * 8 : tx - dir * 10, top);
  ctx.lineTo(tx - dir * 3, ty - 3);
  ctx.stroke();
  ctx.fillStyle = '#f0a020';
  ctx.strokeStyle = '#3a2404';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (kind === 'face') {
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - dir * 2, ty - 9);
    ctx.lineTo(tx - dir * 12, ty - 7);
    ctx.lineTo(tx - dir * 11, ty + 1.5);
  } else {
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - dir * 7, ty - 5);
    ctx.lineTo(tx - dir * 12, ty - 3);
    ctx.lineTo(tx - dir * 5, ty + 1);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffe0a0';
  ctx.beginPath();
  ctx.arc(tx - dir * 1.2, ty - 1.2, 1.1, 0, Math.PI * 2);
  ctx.fill();
}

function bodyGuess(rPx) {
  return Math.max(38, rPx + 26);
}

function outlineStations(stations, zFace) {
  const clipped = [];
  for (const st of stations) {
    const z0 = Math.min(st.z0, st.z1);
    const z1 = Math.max(st.z0, st.z1);
    if (z0 >= zFace - 0.05) continue;
    clipped.push({ z0, z1: Math.min(z1, zFace), d: st.d, i: st.i });
  }
  return clipped;
}

export function drawRunScene(canvas, scene) {
  latheCanvas = canvas;
  latheScene = scene;
  const dpr = window.devicePixelRatio || 1;
  const wrap = canvas.parentElement;
  const w = Math.max(240, wrap.clientWidth || 320);
  const h = Math.max(160, wrap.clientHeight || 200);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#e4e0d6';
  ctx.fillRect(0, 0, w, h);
  if (!scene) return;

  const geom = scene.geom || { steps: [], work: scene.L || 40, L: scene.L || 40, collar: 0, chuckFirst: true, chuckRight: false };
  const work = Math.max(geom.work || scene.L || 40, 24);
  const hang = geom.hang || 6;
  const shown = Math.max(4, Math.min(work, scene.shown || work));
  const closeView = 52;
  const pulled = shown >= work - 0.8 ? 1 : clamp01((shown - hang) / Math.max(1, work - hang));
  const view = scene.gripBig || scene.faceSeat ? Math.max(shown + 28, 78) : mix(closeView, work, pulled);
  const rMax = Math.max(scene.stockD / 2, 6);
  const chuckRight = !!geom.chuckRight;
  const left = chuckRight ? 84 : 54;
  const right = chuckRight ? 54 : 84;
  const scaleZ = (w - left - right) / view;
  const scaleR = Math.min((h - 64) / (rMax * 2.7), 3.8);
  const cy = h * 0.56;
  const zChuck = -work;
  const Xz = (z) =>
    scene.gripBig || scene.faceSeat
      ? chuckRight
        ? left + (view - 28 - (z - zChuck)) * scaleZ
        : left + (z - zChuck + 28) * scaleZ
      : chuckRight
        ? left + (view - work - z) * scaleZ
        : left + (work + z) * scaleZ;
  const Yr = (r) => cy - r * scaleR;
  const zFace = scene.faceZ != null ? scene.faceZ : -work + shown - (scene.faceCut || 0);

  ctx.fillStyle = '#ddd4c2';
  ctx.fillRect(0, cy + rMax * scaleR + 30, w, 10);
  ctx.fillStyle = '#cfc4b0';
  ctx.fillRect(0, cy + rMax * scaleR + 34, w, 3);

  const jawR = (scene.gripBig || scene.faceSeat ? Math.max(8, ...scene.profile) / 2 : rMax) * scaleR;
  drawChuck(ctx, Xz(zChuck), cy, jawR, scene.jaws || 0, chuckRight);
  if (scene.out > 0.98) {
    drawChuckJaws(ctx, Xz(zChuck), cy, jawR, 0, chuckRight);
    ctx.fillStyle = '#2c3136';
    ctx.font = '600 13px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(scene.caption || 'деталь снята', w / 2, cy);
    return;
  }
  if (scene.out > 0.02) {
    ctx.save();
    ctx.globalAlpha = Math.max(0.15, 1 - scene.out);
    ctx.translate((chuckRight ? -1 : 1) * scene.out * 46, 0);
  }
  if (geom.inSpindle) {
    const gripD = scene.gripBig
      ? Math.max(...scene.profile)
      : (scene.reversed ? scene.profile[runStepOrder(geom, true)[0]] : scene.stockD) || scene.stockD;
    const inside = Math.min(34, Math.max(16, (gripD / 2) * scaleR));
    const xFace = Xz(zChuck);
    const dirIn = chuckRight ? 1 : -1;
    ctx.fillStyle = '#3a3834';
    ctx.fillRect(chuckRight ? xFace : xFace - 46, cy - inside, 46, inside * 2);
    ctx.fillStyle = '#3e3a34';
    ctx.font = '600 10px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('в патроне', xFace + dirIn * 20, cy + bodyGuess(rMax * scaleR) + 4);
  }

  let stations;
  const machinedNow = scene.profile.some((d) => d < scene.stockD - 0.15);
  if (scene.faceSeat || scene.gripBig || shown >= work - 0.8 || machinedNow || (geom.inSpindle && shown > hang + 0.8)) stations = outlineStations(layoutStations(scene, geom), zFace);
  else {
    const free = runStepOrder(geom, scene.reversed).slice(-1)[0];
    const d = shown > hang + 1 ? scene.stockD : scene.profile[free] || scene.stockD;
    stations = [{ z0: zChuck, z1: zFace, d, i: free }];
  }

  if (scene.cut) {
    const next = [];
    for (const st of stations) {
      if (!inRange(st.i, scene.cut)) {
        next.push(st);
        continue;
      }
      const zCut = Math.max(st.z0, Math.min(st.z1, scene.cut.z));
      if (zCut > st.z0 + 0.05) next.push({ ...st, z1: zCut, d: scene.cut.fromD });
      if (st.z1 > zCut + 0.05) next.push({ ...st, z0: zCut, d: scene.cut.toD });
    }
    stations = next;
  }

  if (scene.gripBig || scene.faceSeat) {
    const bodyMm = 46 / scaleZ;
    const stubMm = 14 / scaleZ;
    const zIn = zChuck - bodyMm - stubMm;
    stations = stations.flatMap((st) => {
      if (!(st.z0 < zChuck - 0.05)) return [st];
      const z0 = Math.max(st.z0, zIn);
      const z1 = Math.min(st.z1, zChuck);
      return z1 > z0 + 0.05 ? [{ ...st, z0, z1 }] : [];
    });
  }

  if (stations.length) {
    const machined = stations.some((st) => st.d < scene.stockD - 0.15);
    ctx.beginPath();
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
    ctx.fillStyle = metalFill(ctx, cy, rMax * scaleR, machined);
    ctx.fill();
    ctx.strokeStyle = '#243038';
    ctx.lineWidth = 1.15;
    ctx.stroke();
    ctx.strokeStyle = machined ? 'rgba(255,255,255,0.72)' : 'rgba(255,248,230,0.4)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(Xz(stations[0].z0) + 1, Yr(stations[0].d / 2) + Math.max(2, stations[0].d * scaleR * 0.16));
    for (const st of stations) ctx.lineTo(Xz(st.z1) - 1, Yr(st.d / 2) + Math.max(2, st.d * scaleR * 0.16));
    ctx.stroke();
    if ((scene.gripBig || scene.faceSeat) && !(scene.out > 0.02)) drawChuck(ctx, Xz(zChuck), cy, jawR, scene.jaws || 0, chuckRight);
    const faceD = stations[stations.length - 1].d;
    const faceGrad = ctx.createRadialGradient(Xz(zFace) - 1, cy - faceD * scaleR * 0.15, 1, Xz(zFace), cy, (faceD / 2) * scaleR);
    faceGrad.addColorStop(0, machined ? '#f7fafb' : '#f0e2c4');
    faceGrad.addColorStop(1, machined ? '#8b99a2' : '#8a7350');
    ctx.beginPath();
    ctx.ellipse(Xz(zFace), cy, Math.max(1.6, 2.4), (faceD / 2) * scaleR, 0, 0, Math.PI * 2);
    ctx.fillStyle = faceGrad;
    ctx.fill();
    ctx.strokeStyle = '#243038';
    ctx.stroke();
  }
  drawChuckJaws(ctx, Xz(zChuck), cy, jawR, scene.jaws || 0, chuckRight);
  if (scene.lunet > 0.05) {
    const lx = Xz(zFace) - (chuckRight ? -28 : 28);
    ctx.globalAlpha = Math.min(1, scene.lunet);
    drawLatheSprite(ctx, 'lunet', lx, cy, 54, 68, 0.5, 0.5, false);
    ctx.globalAlpha = 1;
  }

  if (scene.chamfer > 0.05 && stations.length) {
    const r = (stations[stations.length - 1].d / 2) * scaleR;
    const x = Xz(zFace);
    const dir = chuckRight ? -1 : 1;
    ctx.fillStyle = '#f4efe4';
    ctx.beginPath();
    ctx.moveTo(x, cy - r);
    ctx.lineTo(x - dir * 7 * scene.chamfer, cy - r);
    ctx.lineTo(x, cy - r + 7 * scene.chamfer);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, cy + r);
    ctx.lineTo(x - dir * 7 * scene.chamfer, cy + r);
    ctx.lineTo(x, cy + r - 7 * scene.chamfer);
    ctx.closePath();
    ctx.fill();
  }

  const holeHere = scene.reversed ? scene.hole2 || 0 : scene.hole || 0;
  if (holeHere > 0.05 || scene.drill > 0.05) {
    const depth = scene.drill > 0 ? scene.drill * 22 : holeHere * 7;
    ctx.fillStyle = '#efe6d4';
    ctx.beginPath();
    ctx.moveTo(Xz(zFace), cy - 3.2);
    ctx.lineTo(Xz(zFace - depth), cy);
    ctx.lineTo(Xz(zFace), cy + 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#4d6274';
    ctx.stroke();
  }

  ctx.save();
  ctx.setLineDash([8, 4, 2, 4]);
  ctx.strokeStyle = '#8a8478';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(Xz(zChuck) - 6, cy);
  ctx.lineTo(Xz(zFace) + 8, cy);
  ctx.stroke();
  ctx.restore();

  drawCenter(ctx, Xz(zFace), cy, chuckRight ? -1 : 1, scene.center || 0, scene.half);

  if (scene.gauge > 0.02 && scene.tool) {
    const x = Xz(scene.tool.z);
    let gaugeD = scene.tool.x || scene.stockD;
    for (const st of stations) {
      if ((scene.tool.z || 0) >= st.z0 - 0.4 && (scene.tool.z || 0) <= st.z1 + 0.4) gaugeD = st.d;
    }
    const r = Math.max(6, gaugeD / 2) * scaleR;
    const contact = cy - r;
    if (!drawLatheSprite(ctx, 'indicator', x, contact, 42, 70, 0.49, 0.99, false)) {
      ctx.strokeStyle = '#1d4e89';
      ctx.beginPath();
      ctx.moveTo(x, contact - 18);
      ctx.lineTo(x, contact);
      ctx.stroke();
    }
  }

  const tool = scene.tool;
  if (tool && tool.kind !== 'idle' && tool.kind !== 'gauge' && scene.out < 0.2) {
    const tx = Xz(tool.z || 0);
    let dia = tool.x || scene.stockD;
    if (tool.kind === 'cut') {
      for (const st of stations) {
        if ((tool.z || 0) >= st.z0 - 0.3 && (tool.z || 0) <= st.z1 + 0.3) dia = st.d;
      }
    }
    const ty = tool.kind === 'drill' ? cy : Yr(Math.max(0.3, dia / 2));
    drawTool(ctx, tx, ty, tool.kind, chuckRight, Yr(rMax) - 6);
  }

  if (scene.spin > 0 && scene.out < 0.2) {
    ctx.strokeStyle = 'rgba(70,62,50,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(Xz(zFace) - (chuckRight ? -2 : 2), cy, 2, Math.max(4, rMax * scaleR * 0.7), 0, -1.05, 1.05);
    ctx.stroke();
  }

  const live = scene.profile.filter((d) => d > 0);
  const liveMin = live.length ? Math.min(...live) : scene.stockD;
  const faceDia = scene.tool && scene.tool.kind === 'face' && stations.length ? stations[stations.length - 1].d : 0;
  const head =
    faceDia > 0.8
      ? 'Ø' + String(Math.round(faceDia * 10) / 10).replace('.', ',') + ' торец'
      : liveMin < scene.stockD - 0.15
        ? 'Ø' + String(Math.round(Math.max(...live) * 10) / 10).replace('.', ',') + ' чистовая'
        : 'Ø' + String(Math.round(scene.stockD * 10) / 10).replace('.', ',') + ' заготовка';
  ctx.fillStyle = '#3e3a34';
  ctx.font = '600 11px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(head, 8, 6);

  if (scene.out > 0.02) ctx.restore();
  if (scene.out > 0.85) {
    ctx.globalAlpha = Math.min(1, (scene.out - 0.85) / 0.15);
    ctx.fillStyle = '#2c3136';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('деталь снята', w / 2, h - 12);
    ctx.globalAlpha = 1;
  }
}
