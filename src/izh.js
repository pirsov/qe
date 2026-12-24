// Паспорт Иж 1И611П (Ижмаш): коробка скоростей и подач.
// Универсал: обороты и подачи только из таблицы, не из ЧПУ.

export const IZH_NAME = 'Иж 1И611П';
// Паспорт: 2000 об/мин, Ø над станиной 250 мм. Стандартный кулачок держит около 28 мм.
export const IZH_SMAX = 2000;
export const IZH_XMAX = 240;
export const IZH_JAW_MM = 28;
// Паспорт 1И611П: отверстие шпинделя 25 мм, пруток не толще 24 мм.
export const IZH_SPINDLE_MM = 25;
export const IZH_BAR_MM = 24;

export function barFitsSpindle(d) {
  return d > 0 && d <= IZH_BAR_MM + 1e-9;
}
// Рабочие пределы изношенного универсала: паспортные 2000 об/мин оставляют подшипники и патрон.
export const IZH_N_WORN_ROUGH = 1000;
export const IZH_N_WORN_FINISH = 1250;
export const IZH_N_WORN_NECK = 1600;
export const IZH_N_WORN_FACE = 1000;

export const IZH_N = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000,
];

export const IZH_SZ = [
  0.01, 0.012, 0.016, 0.02, 0.025, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1, 0.125, 0.16, 0.2, 0.25, 0.3,
  0.4, 0.5, 0.6, 0.8, 1, 1.25, 1.6, 2, 3,
];

const THREAD_N_MAX = 200;

function wornSpeedCap(kind, d) {
  if (kind === 'rough') return IZH_N_WORN_ROUGH;
  if (kind === 'finish' || kind === 'chamfer') return d > 0 && d < 14 ? IZH_N_WORN_NECK : IZH_N_WORN_FINISH;
  if (kind === 'face' || kind === 'faceRough') return IZH_N_WORN_FACE;
  if (kind === 'groove') return 800;
  return 0;
}

export const IZH_SX = IZH_SZ.map((s) => Math.round(s * 500) / 1000);

function izhNearest(list, x) {
  if (!(x > 0) || !list.length) return list[0];
  let best = list[0];
  let dist = Math.abs(list[0] - x);
  for (let i = 1; i < list.length; i++) {
    const d = Math.abs(list[i] - x);
    if (d < dist - 1e-12) {
      dist = d;
      best = list[i];
    }
  }
  return best;
}

export function izhPickN(vc, d, how) {
  if (!(d > 0) || !(vc > 0)) return null;
  const want = (1000 * vc) / (Math.PI * d);
  const nMax = IZH_N[IZH_N.length - 1];
  const nMin = IZH_N[0];
  let n;
  if (want >= nMax) n = nMax;
  else if (want <= nMin) n = nMin;
  else if (how === 'up') {
    n = nMax;
    for (const v of IZH_N) {
      if (v + 1e-9 >= want) {
        n = v;
        break;
      }
    }
  } else n = izhNearest(IZH_N, want);
  const vcGot = (Math.PI * d * n) / 1000;
  return {
    n,
    want: Math.round(want),
    vc: Math.round(vcGot),
    maxed: want > nMax + 8,
  };
}

export function izhPickS(sWant, axis, cap, how) {
  if (!(sWant > 0)) return null;
  const list = axis === 'x' ? IZH_SX : IZH_SZ;
  const maxS = axis === 'x' ? 0.2 : 0.4;
  const pool = list.filter((v) => v <= maxS + 1e-9);
  const src = pool.length ? pool : list;
  let s;
  if (cap) {
    let best = src[0];
    for (const v of src) {
      if (v <= sWant + 1e-9) best = v;
    }
    s = best;
  } else if (how === 'up') {
    s = src[src.length - 1];
    for (const v of src) {
      if (v + 1e-9 >= sWant) {
        s = v;
        break;
      }
    }
  } else {
    s = izhNearest(src, sWant);
  }
  return { s, want: sWant };
}

export function izhPickMode(cut, d, kind) {
  if (!cut || !(d > 0)) {
    return { n: 0, s: 0, t: 0, axis: 'z', pitch: 0, maxed: false, vc: 0, kind: kind || '' };
  }
  const rough = kind === 'rough';
  const face = kind === 'face';
  const faceRough = kind === 'faceRough';
  const thread = kind === 'thread';
  const drill = kind === 'drill';
  const center = kind === 'center';
  const groove = kind === 'groove';
  const finish = kind === 'finish' || kind === 'chamfer';
  let vcAim = cut.vc || 120;
  if (thread) vcAim = Math.max(12, Math.min(25, Math.round(vcAim * 0.18)));
  else if (center) vcAim = Math.max(12, Math.min(18, 16));
  else if (drill) vcAim = Math.max(16, Math.min(35, Math.round(vcAim * 0.22)));
  else if (faceRough) vcAim = Math.max(40, Math.min(90, Math.round(vcAim * 0.55)));
  else if (face) vcAim = Math.max(40, Math.min(100, Math.round(vcAim * 0.7)));
  else if (groove) vcAim = Math.max(20, Math.round(vcAim * 0.5));
  let nPick = izhPickN(vcAim, d);
  // Резьбу на универсале режут с реверсом: выше 200 об/мин резец у уступа не отвести.
  if (thread && nPick && nPick.n > THREAD_N_MAX) nPick = { ...nPick, n: THREAD_N_MAX, maxed: false };
  // Центровка: тонкое сверло, 800–1000 об/мин.
  if (center && nPick && nPick.n > 1000) nPick = { ...nPick, n: 1000, maxed: nPick.want > 1000 };
  const wornCap = wornSpeedCap(kind, d);
  if (nPick && wornCap && nPick.n > wornCap) nPick = { ...nPick, n: wornCap, maxed: true };
  if (!nPick) {
    return { n: 0, s: 0, t: 0, axis: 'z', pitch: 0, maxed: false, vc: 0, kind: kind || '' };
  }
  let t = cut.doc || 1;
  let sWant = cut.feedRough || 0.16;
  let axis = 'z';
  let cap = false;
  if (faceRough) {
    t = 1.5;
    sWant = 0.16;
    axis = 'x';
    cap = true;
  } else if (face) {
    t = 0.3;
    sWant = 0.08;
    axis = 'x';
    cap = true;
  } else if (finish) {
    t = cut.doc >= 0.45 ? 0.3 : Math.max(0.2, cut.doc);
    sWant = Math.min(cut.feedFinish || 0.05, 0.05);
    cap = true;
  } else if (groove) {
    t = 0;
    sWant = 0.05;
    axis = 'x';
    cap = true;
  } else if (thread) {
    t = 0;
    sWant = 0;
  } else if (center) {
    t = 0;
    sWant = 0.04;
    cap = true;
  } else if (drill) {
    t = 0;
    sWant = Math.max(0.08, Math.min(0.2, (cut.feedRough || 0.16) * 0.7));
    cap = true;
  } else if (rough) {
    t = 1.5;
    sWant = Math.max(0.2, cut.feedRough || 0.2);
  }
  let s = 0;
  const pitch = cut.pitch > 0 ? cut.pitch : 0;
  if (thread) {
    s = 0;
  } else if (sWant > 0) {
    const sPick = izhPickS(sWant, axis, cap);
    if (sPick) s = sPick.s;
  }
  if (thread || drill || center) t = 0;
  return {
    n: nPick.n,
    s,
    t,
    axis,
    pitch,
    maxed: !!nPick.maxed,
    vc: nPick.vc,
    vcAim,
    kind: kind || '',
  };
}
