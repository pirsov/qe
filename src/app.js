import {
  emptyPart,
  newStep,
  solve,
  smartFmt,
  fmtDec,
  fmtDev,
  parseEntry,
  fitTol,
  chamferFromDims,
} from './model.js';
import { buildGcode } from './gcode.js';
import { drawPart } from './draw.js';
import { labelsToPart } from './readDrawing.js';
import { readPhoto } from './ocr.js';

const STORAGE = 'tokar.part.v1';

let part = loadPart();
let entry = { kind: 'none', index: 0, field: 'd', side: 'left', buf: '', replace: true, mirror: false };
let undo = [];
let typed = false;
let lockMsg = '';
let scanHint = '';
let sheet = null;
let sheetBuilt = null;
let last = null;

function loadPart() {
  try {
    const raw = localStorage.getItem(STORAGE);
    if (!raw) return emptyPart();
    const p = JSON.parse(raw);
    if (!p || !Array.isArray(p.steps)) return emptyPart();
    if (!p.settings) p.settings = emptyPart().settings;
    if (!p.seq) p.seq = p.steps.length + 1;
    return p;
  } catch (e) {
    return emptyPart();
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(part));
  } catch (e) {}
}

function remember(action) {
  if (action === 'type' && typed) return;
  undo.push(JSON.stringify(part));
  if (undo.length > 40) undo.shift();
  typed = action === 'type';
}

function step() {
  return entry.kind === 'step' ? part.steps[entry.index] : null;
}

function chamferTarget(index, side) {
  const n = part.steps.length;
  if (!n) return { kind: 'part', key: side === 'left' ? 'chamferLeft' : 'chamferRight' };
  const i = Math.max(0, Math.min(index | 0, n - 1));
  if (side === 'left') {
    if (i <= 0) return { kind: 'part', key: 'chamferLeft' };
    return { kind: 'step', index: i - 1 };
  }
  if (i >= n - 1) return { kind: 'part', key: 'chamferRight' };
  return { kind: 'step', index: i };
}

function chamferOf(target) {
  if (!target) return null;
  if (target.kind === 'part') return part[target.key] || null;
  const s = part.steps[target.index];
  return s && s.chamfer ? s.chamfer : null;
}

function setChamferOf(target, val) {
  if (!target) return;
  if (target.kind === 'part') {
    part[target.key] = val;
    return;
  }
  const s = part.steps[target.index];
  if (!s) return;
  s.chamfer = val;
  if (val) s.fillet = null;
}

function inferredChamfer(index, side, ang) {
  const t = chamferTarget(index, side);
  if (t.kind === 'step') {
    const a = part.steps[t.index];
    const b = part.steps[t.index + 1];
    return chamferFromDims(a && a.d, b && b.d, ang);
  }
  const i = t.key === 'chamferLeft' ? 0 : Math.max(0, part.steps.length - 1);
  const s = part.steps[i];
  return chamferFromDims(s && s.d, null, ang);
}

function activeChamfer() {
  if (entry.kind !== 'chamfer') return null;
  return chamferOf(chamferTarget(entry.index, entry.side));
}

function storedString() {
  const s = step();
  const f = entry.field;
  if (entry.kind === 'step' && s) {
    if (f === 'd') return s.d == null ? '' : fmtDec(s.d, s.dDec == null ? 1 : s.dDec);
    if (f === 'es') return s.tol ? fmtDev(s.tol.es, s.tol.dec) : '';
    if (f === 'ei') return s.tol ? fmtDev(s.tol.ei, s.tol.dec) : '';
    if (f === 'len') return s.len == null ? '' : fmtDec(s.len, s.lenDec || 0);
    if (f === 'lenEs') return s.lenTol ? fmtDev(s.lenTol.es, s.lenTol.dec) : '';
    if (f === 'lenEi') return s.lenTol ? fmtDev(s.lenTol.ei, s.lenTol.dec) : '';
    if (f === 'fillet') return s.fillet == null ? '' : fmtDec(s.fillet, s.filletDec == null ? 1 : s.filletDec);
  }
  if (entry.kind === 'overall' && part.overall) {
    const o = part.overall;
    if (f === 'len') return o.len == null ? '' : fmtDec(o.len, o.lenDec || 0);
    if (f === 'es') return o.tol ? fmtDev(o.tol.es, o.tol.dec) : '';
    if (f === 'ei') return o.tol ? fmtDev(o.tol.ei, o.tol.dec) : '';
  }
  if (entry.kind === 'chamfer') {
    const c = activeChamfer();
    if (!c) return '';
    if (f === 'ang') return c.ang == null ? '' : fmtDec(c.ang, c.angDec || 0);
    return c.c == null ? '' : fmtDec(c.c, c.cDec || 0);
  }
  if (entry.kind === 'hole' && part.hole) {
    const h = part.hole;
    if (f === 'd') return h.d == null ? '' : fmtDec(h.d, h.dDec == null ? 1 : h.dDec);
    if (f === 'es') return h.tol ? fmtDev(h.tol.es, h.tol.dec) : '';
    if (f === 'ei') return h.tol ? fmtDev(h.tol.ei, h.tol.dec) : '';
    if (f === 'depth') return h.depth == null ? '' : fmtDec(h.depth, h.depthDec || 0);
  }
  return '';
}

function syncBuf() {
  entry.buf = storedString();
  entry.replace = true;
}

function lengthLocked() {
  const s = step();
  return !!(s && entry.field === 'len' && s.lenMode === 'rest');
}

function activeGroup() {
  if (entry.kind === 'overall') return 'overall';
  if (entry.kind === 'hole') return 'hole';
  if (entry.field === 'len' || entry.field === 'lenEs' || entry.field === 'lenEi') return 'len';
  return 'dia';
}

function getTol(group) {
  if (group === 'dia') return step() && step().tol;
  if (group === 'len') return step() && step().lenTol;
  if (group === 'overall') return part.overall && part.overall.tol;
  if (group === 'hole') return part.hole && part.hole.tol;
  return null;
}

function setTol(group, tol) {
  if (group === 'dia' && step()) step().tol = tol;
  else if (group === 'len' && step()) step().lenTol = tol;
  else if (group === 'overall') {
    if (!part.overall) part.overall = { len: null, lenDec: 0, tol: null, tech: false };
    part.overall.tol = tol;
  } else if (group === 'hole' && part.hole) part.hole.tol = tol;
}

function writeSide(obj, key, side, n, dec) {
  if (!obj[key]) obj[key] = { es: 0, ei: 0, dec: dec || 1 };
  obj[key][side] = n == null ? 0 : n;
  if (n != null) obj[key].dec = Math.max(obj[key].dec || 0, dec || 0);
}

function deviationSign(field, buf, n) {
  if (n == null) return null;
  const explicit = buf.startsWith('+') || buf.startsWith('-') || buf.startsWith('−');
  if (explicit) return n;
  if (field === 'ei' || field === 'lenEi') return n === 0 ? 0 : -Math.abs(n);
  if (field === 'es' || field === 'lenEs') return Math.abs(n);
  return n;
}

function applyBuf() {
  const parsed = parseEntry(entry.buf);
  const n = parsed.ok && !parsed.empty && !parsed.partial ? parsed.n : parsed.ok && parsed.n != null ? parsed.n : null;
  const empty = !parsed.ok || parsed.empty || parsed.n == null;
  const dec = parsed.ok ? parsed.dec || 0 : 0;
  const value = empty ? null : deviationSign(entry.field, entry.buf, n);
  if (entry.kind === 'step') {
    const s = step();
    if (!s) return;
    const f = entry.field;
    if (f === 'd') {
      s.d = value;
      if (value != null) s.dDec = dec;
    } else if (f === 'es' || f === 'ei') {
      writeSide(s, 'tol', f === 'es' ? 'es' : 'ei', value, dec);
      if (entry.mirror && f === 'es' && value != null) {
        s.tol.ei = -Math.abs(value);
        s.tol.es = Math.abs(value);
        s.tol.dec = dec;
      }
    } else if (f === 'len') {
      s.len = value;
      if (value != null) {
        s.lenDec = dec;
        s.lenMode = 'draw';
      }
    } else if (f === 'lenEs' || f === 'lenEi') {
      writeSide(s, 'lenTol', f === 'lenEs' ? 'es' : 'ei', value, dec);
      if (entry.mirror && f === 'lenEs' && value != null) {
        s.lenTol.ei = -Math.abs(value);
        s.lenTol.es = Math.abs(value);
        s.lenTol.dec = dec;
      }
    } else if (f === 'fillet') {
      s.fillet = value;
      if (value != null) {
        s.filletDec = dec;
        s.chamfer = null;
      }
    }
  } else if (entry.kind === 'overall') {
    if (!part.overall) part.overall = { len: null, lenDec: 0, tol: null, tech: false };
    if (entry.field === 'len') {
      part.overall.len = value;
      if (value != null) part.overall.lenDec = dec;
    } else if (entry.field === 'es' || entry.field === 'ei') {
      writeSide(part.overall, 'tol', entry.field, value, dec);
      if (entry.mirror && entry.field === 'es' && value != null) {
        part.overall.tol.ei = -Math.abs(value);
        part.overall.tol.es = Math.abs(value);
      }
    }
  } else if (entry.kind === 'chamfer') {
    const c = activeChamfer();
    if (!c) return;
    if (entry.field === 'ang') {
      c.ang = value == null ? 45 : value;
      c.angDec = dec;
      const inferred = inferredChamfer(entry.index, entry.side, c.ang);
      c.c = inferred.c;
      c.cDec = inferred.cDec;
    } else {
      c.c = value;
      if (value != null) c.cDec = dec;
    }
  } else if (entry.kind === 'hole' && part.hole) {
    const h = part.hole;
    if (entry.field === 'd') {
      h.d = value;
      if (value != null) h.dDec = dec;
    } else if (entry.field === 'depth') {
      h.depth = value;
      if (value != null) {
        h.depthDec = dec;
        h.through = false;
      }
    } else if (entry.field === 'es' || entry.field === 'ei') {
      writeSide(h, 'tol', entry.field, value, dec);
    }
  }
}

function focus(kind, index, field, side) {
  entry.kind = kind;
  entry.index = index || 0;
  entry.field = field || 'd';
  if (side) entry.side = side;
  entry.mirror = false;
  lockMsg = '';
  scanHint = '';
  syncBuf();
  render();
}

function subtitle(solved) {
  if (lockMsg) return { text: lockMsg, cls: 'bad' };
  if (scanHint) return { text: scanHint, cls: 'hint' };
  if (entry.kind === 'step') {
    const s = step();
    const st = solved.steps[entry.index];
    if (!s || !st) return { text: '', cls: '' };
    const bits = [];
    if (s.tol && st.dLimits) {
      bits.push('поле Ø ' + smartFmt(st.dLimits.min) + '…' + smartFmt(st.dLimits.max));
      if (Math.abs(st.dLimits.mid - st.dLimits.nom) >= 0.005) bits.push('держать ' + smartFmt(st.dLimits.mid));
    }
    if (st.stockSide > 0) bits.push('снять ' + smartFmt(st.stockSide) + ' на сторону — вводить не нужно');
    if (st.lenSource === 'rest' && st.lenLimits) {
      bits.push('остаток ' + smartFmt(st.len) + ', держать ' + smartFmt(st.lenLimits.mid));
    } else     if (st.lenSource === 'missing') {
      bits.push('если этой длины нет на чертеже — «остаток»');
    } else if (entry.field === 'fillet' && entry.index === part.steps.length - 1) {
      bits.push('галтель справа ставится на ступень, после которой есть ещё одна');
    } else if (st.lenLimits && Math.abs(st.lenLimits.mid - st.lenLimits.nom) >= 0.005) {
      bits.push('длину держать ' + smartFmt(st.lenLimits.mid));
    }
    return { text: bits.join(' · '), cls: 'hint' };
  }
  if (entry.kind === 'overall' && solved.overall && solved.overall.limits) {
    const b = solved.overall.limits;
    let t = 'поле ' + smartFmt(b.min) + '…' + smartFmt(b.max);
    if (Math.abs(b.mid - b.nom) >= 0.005) t += ' · держать ' + smartFmt(b.mid);
    return { text: t, cls: 'hint' };
  }
  if (entry.kind === 'none') return { text: 'Диаметр как на чертеже. Сколько снимать и остаток программа посчитает.', cls: '' };
  return { text: '', cls: '' };
}

function titleOf() {
  const s = step();
  const n = s ? 'Ступень ' + (entry.index + 1) + ' · ' : '';
  const names = {
    d: 'диаметр',
    es: 'верхнее отклонение',
    ei: 'нижнее отклонение',
    len: 'длина',
    lenEs: 'верхнее длины',
    lenEi: 'нижнее длины',
    fillet: 'галтель справа',
    c: 'катет фаски',
    ang: 'угол фаски',
    depth: 'глубина отверстия',
  };
  if (entry.kind === 'none') return 'Деталь';
  if (entry.kind === 'overall') return 'Общая длина · ' + (names[entry.field] || 'длина');
  if (entry.kind === 'chamfer') {
    const t = chamferTarget(entry.index, entry.side);
    const where = t.kind === 'part'
      ? (entry.side === 'left' ? 'слева, торец' : 'справа, торец')
      : 'уступа, ступень ' + (t.index + 1);
    return 'Фаска ' + where + ' · ' + (names[entry.field] || '');
  }
  if (entry.kind === 'hole') return 'Отверстие · ' + (names[entry.field] || 'диаметр');
  if (entry.field === 'len' && s && s.lenMode === 'rest') return n + 'длина, остаток';
  return n + (names[entry.field] || '');
}

function valueOf(solved) {
  if (lengthLocked()) {
    const st = solved.steps[entry.index];
    if (st && st.len != null) return { text: smartFmt(st.len), muted: false, rest: true };
    return { text: '…', muted: true, rest: true };
  }
  if (!entry.buf) return { text: '—', muted: true, rest: false };
  const shown = deviationSign(entry.field, entry.buf, parseEntry(entry.buf).n);
  const text = shown == null ? entry.buf : (entry.field === 'es' || entry.field === 'ei' || entry.field === 'lenEs' || entry.field === 'lenEi')
    ? fmtDev(shown, parseEntry(entry.buf).dec || 0)
    : entry.buf;
  return { text, muted: false, rest: false };
}

function renderChrome(solved) {
  const bar = document.getElementById('stepbar');
  bar.innerHTML = '';
  part.steps.forEach((s, i) => {
    const st = solved.steps[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'stepchip' + (entry.kind === 'step' && entry.index === i ? ' on' : '');
    b.dataset.act = 'step';
    b.dataset.index = String(i);
    const d = s.d == null ? 'Ø…' : 'Ø' + fmtDec(s.d, s.dDec == null ? 1 : s.dDec) + (s.ref ? '*' : '');
    let l = 'длина?';
    let rest = false;
    if (st.lenSource === 'rest' && st.len != null) {
      l = 'остаток ' + smartFmt(st.len);
      rest = true;
    } else if (s.lenMode === 'rest') {
      l = 'остаток';
      rest = true;
    } else if (s.len != null) l = 'L ' + fmtDec(s.len, s.lenDec || 0);
    b.innerHTML = '<span class="d">' + d + '</span><span class="l' + (rest ? ' rest' : '') + '">' + l + '</span>';
    bar.appendChild(b);
  });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'stepchip add';
  add.dataset.act = 'add';
  add.textContent = '+ ступень';
  bar.appendChild(add);

  document.getElementById('readK').textContent = titleOf();
  const val = valueOf(solved);
  const rv = document.getElementById('readV');
  rv.textContent = val.text;
  rv.className = (val.muted ? 'muted' : '') + (val.rest ? ' rest' : '');
  const sub = subtitle(solved);
  const rs = document.getElementById('readS');
  rs.textContent = sub.text;
  rs.className = sub.cls || '';

  const fields = document.getElementById('fields');
  fields.innerHTML = '';
  let spec = [];
  if (entry.kind === 'step') {
    spec = [
      ['d', 'Ø'],
      ['es', 'верх Ø'],
      ['ei', 'низ Ø'],
      ['len', 'длина'],
      ['lenEs', 'верх L'],
      ['lenEi', 'низ L'],
      ['fillet', 'R'],
    ];
  } else if (entry.kind === 'overall') spec = [['len', 'L'], ['es', 'верх'], ['ei', 'низ']];
  else if (entry.kind === 'chamfer') spec = [['c', 'катет'], ['ang', 'угол']];
  else if (entry.kind === 'hole') spec = [['d', 'Ø'], ['es', 'верх'], ['ei', 'низ'], ['depth', 'глубина']];
  for (const [id, label] of spec) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (entry.field === id ? ' on' : '');
    b.dataset.act = 'field';
    b.dataset.field = id;
    b.textContent = label;
    fields.appendChild(b);
  }

  const tg = document.getElementById('toggles');
  tg.innerHTML = '';
  const addBtn = (act, label, on, extra) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tog' + (on ? ' on' : '');
    b.dataset.act = act;
    if (extra) Object.assign(b.dataset, extra);
    b.textContent = label;
    tg.appendChild(b);
  };
  const s = step();
  if (s) {
    addBtn('chamfer', 'фаска слева', !!chamferOf(chamferTarget(entry.index, 'left')), { side: 'left' });
    addBtn('chamfer', 'фаска справа', !!chamferOf(chamferTarget(entry.index, 'right')), { side: 'right' });
    addBtn('rest', s.lenMode === 'rest' ? 'Остаток' : 'Это остаток', s.lenMode === 'rest');
    addBtn('ref', 'справ. *', s.ref);
    const techOn = entry.field.startsWith('len') ? s.lenTech : s.tech;
    addBtn('tech', 'техн.', techOn);
    addBtn('sym', '±', entry.mirror);
    addBtn('up', 'только верх', false);
    addBtn('down', 'только низ', false);
    addBtn('cleartol', 'убрать допуск', false);
    if (!entry.field.startsWith('len') && entry.field !== 'fillet') {
      for (const code of ['h7', 'h8', 'H7', 'H8']) addBtn('fit', code, false, { fit: code });
    }
    if (part.steps.length > 1) {
      addBtn('left', '←', false);
      addBtn('right', '→', false);
    }
    addBtn('del', 'удалить', false);
  } else if (entry.kind === 'overall') {
    addBtn('tech', 'техн.', !!(part.overall && part.overall.tech));
    addBtn('sym', '±', entry.mirror);
    addBtn('up', 'только верх', false);
    addBtn('down', 'только низ', false);
    addBtn('cleartol', 'убрать допуск', false);
    addBtn('clearoverall', 'убрать общую', false);
  } else if (entry.kind === 'hole') {
    addBtn('through', part.hole && part.hole.through ? 'сквозное' : 'глухое', !!(part.hole && part.hole.through));
    addBtn('holefrom', part.hole && part.hole.from === 'left' ? 'от левого' : 'от правого', false);
    addBtn('sym', '±', entry.mirror);
    addBtn('cleartol', 'убрать допуск', false);
    addBtn('delhole', 'убрать отверстие', false);
  } else if (entry.kind === 'chamfer') {
    addBtn('chamfer', 'фаска слева', !!chamferOf(chamferTarget(entry.index, 'left')), { side: 'left' });
    addBtn('chamfer', 'фаска справа', !!chamferOf(chamferTarget(entry.index, 'right')), { side: 'right' });
    addBtn('delchamfer', 'убрать фаску', false);
  }

  const ex = document.getElementById('extras');
  ex.innerHTML = '';
  const extra = (act, label, on, data) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tog' + (on ? ' on' : '');
    b.dataset.act = act;
    if (data) Object.assign(b.dataset, data);
    b.textContent = label;
    ex.appendChild(b);
  };
  if (entry.kind !== 'step' && entry.kind !== 'chamfer') {
    extra('chamfer', 'фаска слева', !!part.chamferLeft, { side: 'left' });
    extra('chamfer', 'фаска справа', !!part.chamferRight, { side: 'right' });
  }
  extra('hole', 'отверстие', !!part.hole);
  extra('chuck', part.settings.chuck === 'right' ? 'патрон справа' : 'патрон слева', false);
  extra('center', 'задний центр', !!part.settings.backCenter);

  document.getElementById('keypad').classList.toggle('locked', lengthLocked());

  const bad = solved.issues.filter((i) => i.level === 'error' || i.level === 'warn').length;
  const badge = document.getElementById('badge');
  badge.hidden = bad === 0;
  badge.textContent = String(bad);
}

function render() {
  last = solve(part);
  renderChrome(last);
  const canvas = document.getElementById('sketch');
  canvas._hits = drawPart(canvas, part, last, entry);
  if (sheet) showSheet();
  save();
}

function onPad(k) {
  scanHint = '';
  if (k === 'ok') {
    const map = {
      step: { d: 'es', es: 'ei', ei: 'len', len: 'lenEs', lenEs: 'lenEi', lenEi: 'fillet', fillet: 'fillet' },
      overall: { len: 'es', es: 'ei', ei: 'ei' },
      chamfer: { c: 'ang', ang: 'ang' },
      hole: { d: 'es', es: 'ei', ei: 'depth', depth: 'depth' },
    };
    let next = (map[entry.kind] || {})[entry.field] || entry.field;
    const s = step();
    if (s && s.lenMode === 'rest' && (next === 'len' || next === 'lenEs' || next === 'lenEi')) next = 'fillet';
    entry.field = next;
    entry.mirror = false;
    lockMsg = '';
    syncBuf();
    render();
    return;
  }
  if (k === 'sign') {
    if (!/es|ei|Es|Ei/.test(entry.field) && entry.field !== 'es' && entry.field !== 'ei') return;
    remember('type');
    if (entry.replace) entry.replace = false;
    if (entry.buf.startsWith('−')) entry.buf = '+' + entry.buf.slice(1);
    else if (entry.buf.startsWith('-')) entry.buf = '+' + entry.buf.slice(1);
    else if (entry.buf.startsWith('+')) entry.buf = '−' + entry.buf.slice(1);
    else entry.buf = '−' + entry.buf;
    applyBuf();
    render();
    return;
  }
  if (lengthLocked() && k !== 'ok') {
    lockMsg = 'Эта длина на чертеже не стоит. Она остаток — вводить её не нужно.';
    render();
    return;
  }
  if (entry.kind === 'none') {
    remember('type');
    const s = newStep(part);
    part.steps.push(s);
    entry = { kind: 'step', index: 0, field: 'd', side: 'left', buf: '', replace: false, mirror: false };
  } else {
    remember('type');
  }
  if (k === 'c') {
    entry.buf = '';
    entry.replace = false;
    applyBuf();
    render();
    return;
  }
  if (k === 'bs') {
    entry.buf = entry.replace ? '' : entry.buf.slice(0, -1);
    entry.replace = false;
    applyBuf();
    render();
    return;
  }
  if (entry.replace) {
    entry.buf = '';
    entry.replace = false;
  }
  if (k === ',') {
    if (!entry.buf.includes(',')) entry.buf += entry.buf ? ',' : '0,';
  } else if (/^[0-9]$/.test(k)) {
    entry.buf += k;
  }
  if (entry.buf.length > 14) entry.buf = entry.buf.slice(0, 14);
  applyBuf();
  render();
}

function onAct(act, btn) {
  lockMsg = '';
  if (act === 'step') {
    focus('step', Number(btn.dataset.index), 'd');
    return;
  }
  if (act === 'field') {
    entry.field = btn.dataset.field;
    entry.mirror = false;
    syncBuf();
    render();
    return;
  }
  if (act === 'add') {
    remember('tap');
    const s = newStep(part);
    part.steps.push(s);
    entry = { kind: 'step', index: part.steps.length - 1, field: 'd', side: 'left', buf: '', replace: true, mirror: false };
    render();
    return;
  }
  if (act === 'overall') {
    if (!part.overall) {
      remember('tap');
      part.overall = { len: null, lenDec: 0, tol: null, tech: false };
    }
    focus('overall', 0, 'len');
    return;
  }
  if (act === 'rest') {
    const s = step();
    if (!s) return;
    remember('tap');
    if (s.lenMode === 'rest') {
      s.lenMode = null;
      entry.field = 'len';
    } else {
      part.steps.forEach((other, i) => {
        if (i !== entry.index && other.lenMode === 'rest') other.lenMode = null;
      });
      s.lenMode = 'rest';
      s.len = null;
      entry.field = 'len';
    }
    syncBuf();
    render();
    return;
  }
  if (act === 'ref') {
    const s = step();
    if (!s) return;
    remember('tap');
    s.ref = !s.ref;
    render();
    return;
  }
  if (act === 'tech') {
    remember('tap');
    if (entry.kind === 'overall') {
      if (!part.overall) part.overall = { len: null, lenDec: 0, tol: null, tech: false };
      part.overall.tech = !part.overall.tech;
    } else if (step()) {
      if (entry.field.startsWith('len')) step().lenTech = !step().lenTech;
      else step().tech = !step().tech;
    }
    render();
    return;
  }
  if (act === 'sym') {
    remember('tap');
    entry.mirror = true;
    const g = activeGroup();
    const cur = getTol(g);
    if (cur && cur.es != null) {
      cur.es = Math.abs(cur.es);
      cur.ei = -Math.abs(cur.es);
      setTol(g, cur);
    }
    entry.field = g === 'len' ? 'lenEs' : 'es';
    syncBuf();
    render();
    return;
  }
  if (act === 'up' || act === 'down') {
    remember('tap');
    const g = activeGroup();
    const cur = getTol(g) || { es: 0, ei: 0, dec: 1 };
    if (act === 'up') cur.ei = 0;
    else cur.es = 0;
    setTol(g, cur);
    entry.mirror = false;
    entry.field = g === 'len' ? (act === 'up' ? 'lenEs' : 'lenEi') : act === 'up' ? 'es' : 'ei';
    syncBuf();
    render();
    return;
  }
  if (act === 'cleartol') {
    remember('tap');
    setTol(activeGroup(), null);
    syncBuf();
    render();
    return;
  }
  if (act === 'fit') {
    const s = step();
    if (!s) return;
    const t = fitTol(s.d, btn.dataset.fit);
    if (!t) {
      lockMsg = 'Сначала введите диаметр — поле посадки от него зависит.';
      render();
      return;
    }
    remember('tap');
    s.tol = t;
    entry.field = 'es';
    syncBuf();
    render();
    return;
  }
  if (act === 'del') {
    if (!step()) return;
    remember('tap');
    part.steps.splice(entry.index, 1);
    if (!part.steps.length) entry.kind = 'none';
    else entry.index = Math.min(entry.index, part.steps.length - 1);
    syncBuf();
    render();
    return;
  }
  if (act === 'left' || act === 'right') {
    const i = entry.index;
    const j = act === 'left' ? i - 1 : i + 1;
    if (!part.steps[j]) return;
    remember('tap');
    const tmp = part.steps[i];
    part.steps[i] = part.steps[j];
    part.steps[j] = tmp;
    entry.index = j;
    render();
    return;
  }
  if (act === 'chamfer') {
    const side = btn.dataset.side === 'left' ? 'left' : 'right';
    const idx = entry.kind === 'step' || entry.kind === 'chamfer' ? entry.index : side === 'left' ? 0 : Math.max(0, part.steps.length - 1);
    const target = entry.kind === 'step' || entry.kind === 'chamfer'
      ? chamferTarget(idx, side)
      : { kind: 'part', key: side === 'left' ? 'chamferLeft' : 'chamferRight' };
    remember('tap');
    if (chamferOf(target)) {
      setChamferOf(target, null);
      if (entry.kind === 'chamfer' && entry.side === side) {
        entry.kind = part.steps.length ? 'step' : 'none';
        entry.field = 'd';
      }
    } else {
      setChamferOf(target, inferredChamfer(idx, side, 45));
      entry.kind = 'chamfer';
      entry.index = idx;
      entry.side = side;
      entry.field = 'c';
    }
    syncBuf();
    render();
    return;
  }
  if (act === 'delchamfer') {
    remember('tap');
    setChamferOf(chamferTarget(entry.index, entry.side), null);
    entry.kind = part.steps.length ? 'step' : 'none';
    entry.field = 'd';
    syncBuf();
    render();
    return;
  }
  if (act === 'hole') {
    remember('tap');
    if (part.hole) {
      part.hole = null;
      if (entry.kind === 'hole') {
        entry.kind = part.steps.length ? 'step' : 'none';
        entry.field = 'd';
      }
    } else {
      part.hole = { d: null, dDec: 1, tol: null, depth: null, depthDec: 0, through: false, from: 'right' };
      entry.kind = 'hole';
      entry.field = 'd';
    }
    syncBuf();
    render();
    return;
  }
  if (act === 'delhole') {
    remember('tap');
    part.hole = null;
    entry.kind = part.steps.length ? 'step' : 'none';
    syncBuf();
    render();
    return;
  }
  if (act === 'through') {
    if (!part.hole) return;
    remember('tap');
    part.hole.through = !part.hole.through;
    render();
    return;
  }
  if (act === 'holefrom') {
    if (!part.hole) return;
    remember('tap');
    part.hole.from = part.hole.from === 'left' ? 'right' : 'left';
    render();
    return;
  }
  if (act === 'clearoverall') {
    remember('tap');
    part.overall = null;
    entry.kind = part.steps.length ? 'step' : 'none';
    entry.field = 'd';
    syncBuf();
    render();
    return;
  }
  if (act === 'chuck') {
    remember('tap');
    part.settings.chuck = part.settings.chuck === 'right' ? 'left' : 'right';
    render();
    return;
  }
  if (act === 'center') {
    remember('tap');
    part.settings.backCenter = !part.settings.backCenter;
    render();
    return;
  }
  if (act === 'undo') {
    const raw = undo.pop();
    if (!raw) return;
    part = JSON.parse(raw);
    typed = false;
    if (entry.kind === 'step' && !part.steps[entry.index]) {
      entry.kind = part.steps.length ? 'step' : 'none';
      entry.index = 0;
    }
    syncBuf();
    render();
    return;
  }
  if (act === 'new') {
    if (part.steps.length && !confirm('Стереть деталь?')) return;
    part = emptyPart();
    undo = [];
    entry = { kind: 'none', index: 0, field: 'd', side: 'left', buf: '', replace: true, mirror: false };
    closeSheet();
    render();
    return;
  }
  if (act === 'shot') {
    document.getElementById('shot').click();
    return;
  }
  if (act === 'notes') {
    openSheet('notes');
    return;
  }
  if (act === 'gcode') {
    openSheet('gcode');
    return;
  }
}

function closeSheet() {
  sheet = null;
  sheetBuilt = null;
  document.getElementById('sheet').hidden = true;
}

function fillNotes() {
  const list = document.getElementById('noteList');
  if (!list) return;
  list.innerHTML = '';
  if (!last.issues.length) {
    const row = document.createElement('div');
    row.className = 'note info';
    row.textContent = 'Замечаний нет. Размеры сходятся, припуск посчитан.';
    list.appendChild(row);
    return;
  }
  for (const issue of last.issues) {
    const row = document.createElement('div');
    row.className = 'note ' + issue.level;
    row.textContent = issue.text;
    list.appendChild(row);
  }
}

function fillGcode() {
  const pre = document.getElementById('gcodePre');
  if (!pre) return;
  const built = buildGcode(part);
  pre.textContent = built.text;
  const note = document.getElementById('gcodeNote');
  note.textContent = built.note || '';
}

function showSheet() {
  const el = document.getElementById('sheet');
  el.hidden = false;
  document.getElementById('sheetTitle').textContent = sheet === 'notes' ? 'Замечания' : 'Программа';
  const action = document.getElementById('sheetAction');
  action.textContent = sheet === 'gcode' ? 'Копировать' : '';
  action.hidden = sheet !== 'gcode';
  if (sheetBuilt === sheet) {
    if (sheet === 'notes') fillNotes();
    else fillGcode();
    return;
  }
  sheetBuilt = sheet;
  const body = document.getElementById('sheetBody');
  body.innerHTML = '';
  if (sheet === 'notes') {
    const list = document.createElement('div');
    list.id = 'noteList';
    body.appendChild(list);
    const box = document.createElement('div');
    box.className = 'tools';
    box.innerHTML = '<label>Радиус пластины, мм <input id="noseIn" inputmode="decimal"></label><label>Глубина резания t, мм <input id="docIn" inputmode="decimal"></label>';
    body.appendChild(box);
    const nose = box.querySelector('#noseIn');
    const doc = box.querySelector('#docIn');
    nose.value = String(part.settings.noseR).replace('.', ',');
    doc.value = String(part.settings.doc).replace('.', ',');
    const bind = (input, key) => {
      input.addEventListener('input', () => {
        const p = parseEntry(input.value);
        if (p.ok && p.n > 0) {
          part.settings[key] = p.n;
          last = solve(part);
          fillNotes();
          renderChrome(last);
          document.getElementById('sketch')._hits = drawPart(document.getElementById('sketch'), part, last, entry);
          save();
        }
      });
    };
    bind(nose, 'noseR');
    bind(doc, 'doc');
    fillNotes();
  } else {
    const note = document.createElement('div');
    note.id = 'gcodeNote';
    note.className = 'note warn';
    body.appendChild(note);
    const pre = document.createElement('pre');
    pre.id = 'gcodePre';
    body.appendChild(pre);
    fillGcode();
  }
}

function openSheet(name) {
  sheet = name;
  sheetBuilt = null;
  last = solve(part);
  showSheet();
}

async function copyCode() {
  const text = buildGcode(part).text;
  const btn = document.getElementById('sheetAction');
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  btn.textContent = 'Скопировано';
  setTimeout(() => {
    if (sheet === 'gcode') btn.textContent = 'Копировать';
  }, 1200);
}

async function loadPhoto(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (err) {}
    try {
      return await createImageBitmap(file);
    } catch (err) {}
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('фото'));
      img.src = url;
    });
    return { image: img, url };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function onPhoto(file) {
  if (!file) return;
  if (part.steps.length && !confirm('Заменить деталь тем, что на снимке?')) return;
  scanHint = 'Читаю чертёж…';
  closeSheet();
  render();
  let photo = null;
  try {
    photo = await loadPhoto(file);
    const bitmap = photo.image || photo;
    const labels = await readPhoto(bitmap, (text) => {
      scanHint = text;
      render();
    });
    const built = labelsToPart(labels);
    if (!built.steps.length) {
      scanHint = built.notes[0] || 'На снимке не разобрал диаметры.';
      render();
      return;
    }
    const next = emptyPart();
    next.steps = built.steps.map((s) => Object.assign(newStep(next), s));
    next.overall = built.overall;
    next.chamferLeft = built.chamferLeft || null;
    next.chamferRight = built.chamferRight || null;
    part = next;
    undo = [];
    typed = false;
    const rest = part.steps.findIndex((s) => s.lenMode === 'rest');
    entry = {
      kind: 'step',
      index: rest >= 0 ? rest : 0,
      field: rest >= 0 ? 'len' : 'd',
      side: 'left',
      buf: '',
      replace: true,
      mirror: false,
    };
    scanHint = built.notes.slice(0, 2).join(' ');
    syncBuf();
    render();
  } catch (err) {
    scanHint = String(err && err.message) === 'фото'
      ? 'Фото не открылось. Снимите чертёж ещё раз.'
      : 'Снимок не прочитался. Снимите лист целиком, без блика и без пальца.';
    render();
  } finally {
    if (photo && photo.close) photo.close();
    if (photo && photo.url) URL.revokeObjectURL(photo.url);
  }
}

function init() {
  if (part.steps.length) {
    const rest = part.steps.findIndex((s) => s.lenMode === 'rest');
    entry = { kind: 'step', index: rest >= 0 ? rest : 0, field: rest >= 0 ? 'len' : 'd', side: 'left', buf: '', replace: true, mirror: false };
    syncBuf();
  }
  document.getElementById('shot').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    onPhoto(file);
  });
  document.body.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.k) {
      onPad(btn.dataset.k);
      return;
    }
    if (btn.id === 'sheetBack') {
      closeSheet();
      return;
    }
    if (btn.id === 'sheetAction') {
      copyCode();
      return;
    }
    if (btn.dataset.act) onAct(btn.dataset.act, btn);
  });
  document.getElementById('sketch').addEventListener('pointerdown', (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hits = e.currentTarget._hits || [];
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) {
        focus(h.kind, h.index, h.field, h.side);
        return;
      }
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'Escape') {
      closeSheet();
      return;
    }
    if (sheet) return;
    if (/^[0-9]$/.test(e.key)) onPad(e.key);
    else if (e.key === ',' || e.key === '.') onPad(',');
    else if (e.key === 'Backspace') onPad('bs');
    else if (e.key === 'Enter') onPad('ok');
    else if (e.key === '+' || e.key === '-') onPad('sign');
  });
  window.addEventListener('resize', () => {
    if (!last) return;
    const canvas = document.getElementById('sketch');
    canvas._hits = drawPart(canvas, part, last, entry);
  });
  render();
}

init();
