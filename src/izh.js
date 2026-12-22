// Паспорт Иж 1И611П (Ижмаш): коробка скоростей и подач.
// Универсал: обороты и подачи только из таблицы, не из ЧПУ.

export const IZH_NAME = 'Иж 1И611П';

export const IZH_N = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000,
];

export const IZH_SZ = [
  0.01, 0.012, 0.016, 0.02, 0.025, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1, 0.125, 0.16, 0.2, 0.25, 0.3,
  0.4, 0.5, 0.6, 0.8, 1, 1.25, 1.6, 2, 3,
];

export const IZH_SX = IZH_SZ.map((s) => Math.round(s * 500) / 1000);

function izhFmt(n) {
  if (!Number.isFinite(Number(n))) return '';
  const x = Number(n);
  if (Math.abs(x - Math.round(x)) < 1e-6) return String(Math.round(x));
  const s = String(Math.round(x * 1000) / 1000);
  return s.replace(/\.?0+$/, '').replace('.', ',');
}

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

export const IZH_ICE = 0.15;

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
    return { n: 0, s: 0, t: 0, axis: 'z', pitch: 0, maxed: false, vc: 0, mode: '', hint: '', kind: kind || '' };
  }
  const rough = kind === 'rough';
  const face = kind === 'face';
  const thread = kind === 'thread';
  const drill = kind === 'drill';
  const center = kind === 'center';
  const finish = kind === 'finish' || kind === 'chamfer';
  let vcAim = cut.vc || 120;
  if (thread) vcAim = Math.max(12, Math.min(25, Math.round(vcAim * 0.18)));
  else if (center) vcAim = Math.max(16, Math.min(28, 22));
  else if (drill) vcAim = Math.max(16, Math.min(35, Math.round(vcAim * 0.22)));
  else if (face) vcAim = Math.max(40, Math.round(vcAim * 0.85));
  const nPick = izhPickN(vcAim, d, 'up');
  if (!nPick) {
    return { n: 0, s: 0, t: 0, axis: 'z', pitch: 0, maxed: false, vc: 0, mode: '', hint: '', kind: kind || '' };
  }
  let t = cut.doc || 1;
  let sWant = cut.feedRough || 0.16;
  let axis = 'z';
  let cap = false;
  let sHow = rough ? 'up' : '';
  const ice = kind === 'finish';
  if (face) {
    t = Math.max(0.3, Math.min(1, t));
    sWant = Math.max(0.08, Math.min(0.15, (cut.feedFinish || 0.05) * 1.6));
    axis = 'x';
    cap = true;
  } else if (ice) {
    t = IZH_ICE;
    if (cut.doc > 0 && cut.doc < IZH_ICE) t = Math.max(0.1, cut.doc);
    sWant = cut.feedFinish || 0.05;
    cap = true;
  } else if (kind === 'chamfer') {
    t = Math.max(0.2, Math.min(0.3, cut.doc || 0.3));
    sWant = cut.feedFinish || 0.05;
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
    sWant = cut.feedRough || 0.16;
  }
  let s = 0;
  const pitch = cut.pitch > 0 ? cut.pitch : 0;
  if (thread) {
    s = 0;
  } else if (sWant > 0) {
    const sPick = izhPickS(sWant, axis, cap, sHow);
    if (sPick) s = sPick.s;
  }
  if (thread || drill || center) t = 0;
  const bits = [];
  bits.push('скорость ' + izhFmt(nPick.n) + (nPick.maxed ? ' макс' : ''));
  if (thread) {
    if (pitch > 0) bits.push('шаг ' + izhFmt(pitch) + ' с винта');
  } else if (s > 0) {
    bits.push((face ? 'подача Иж поперёк ' : 'подача Иж ') + izhFmt(s));
  }
  if (t > 0) bits.push((ice ? 'льдинка ' : 'глубина ') + izhFmt(t));
  const hintBits = [IZH_NAME];
  if (nPick.maxed) hintBits.push('коробка до 2000, больше нет');
  if (ice) hintBits.push('последний проход льдинкой, в середину поля');
  else if (rough) hintBits.push('чтобы шла льдинка');
  if (finish && cut.ra > 0 && sWant > 0) {
    hintBits.push(
      'чистота Ra ' + izhFmt(cut.ra) + ' — подачу больше ' + izhFmt(sWant) + ' не ставь'
    );
  } else if (finish && cut.ra > 0) {
    hintBits.push('чистота Ra ' + izhFmt(cut.ra));
  }
  if (cut.flex && cut.flex.center && cut.flex.chatter) hintBits.push('люнет на шейке');
  else if (cut.flex && !cut.flex.center && (cut.flex.level === 'high' || cut.flex.level === 'mid')) {
    hintBits.push('поставь задний центр');
  }
  if (thread) hintBits.push('шаг с ходового винта, коробку подач не трогай');
  if (center) hintBits.push('центровочное, СОЖ');
  if (drill) hintBits.push('сверло, СОЖ');
  return {
    n: nPick.n,
    s,
    t,
    axis,
    pitch,
    maxed: !!nPick.maxed,
    vc: nPick.vc,
    mode: bits.join('\n'),
    hint: hintBits.join(' · '),
    kind: kind || '',
    ice: !!ice,
  };
}

export function izhModeText(cut, d, kind) {
  const m = izhPickMode(cut, d, kind);
  return { mode: m.mode, hint: m.hint };
}
