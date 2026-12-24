import {
  emptyPart,
  exampleShaft130,
  newStep,
  solve,
  smartFmt,
  fmtDec,
  fmtDev,
  inferDec,
  parseEntry,
  fitTol,
  chamferFromDims,
  newGroove,
  grooveChamferDraft,
  holeForStep,
  holeDepthFrom,
  turnDown,
  resolveCut,
  syncBackCenter,
  sigmaFromInput,
  sigmaToInput,
  spanOf,
  raWill,
  raShort,
  putFillet,
  filletShoulderIndex,
} from './model.js';
import {
  METAL_GROUPS,
  metalById,
  findMetal,
  searchMetals,
  decodeMetal,
  cardFields,
} from './metals.js';
import {
  OP_KINDS,
  HEAT_KINDS,
  fmtOpNo,
  ensureTech,
  rebuildTech,
  newOp,
  makeHeatOp,
  insertOp,
  moveOp,
  removeOp,
  applyHeatKind,
  routeListText,
  defaultHeatKind,
  analyzeTech,
  techSummary,
  resolveBar,
} from './route.js';
import { buildGostSet, fmtScale } from './gost.js';
import { drawGostPage, gostFileName } from './drawGost.js';
import {
  THREAD_FAMILIES,
  newThread,
  specToThread,
  suggestThread,
  threadById,
  threadLabel,
  threadGeom,
  nomsOf,
  pitchesOf,
  usesTpi,
} from './threads.js';
import { buildGcode, gcodeHazards } from './gcode.js';
import { buildCutPlan, createPlayer, playerTick, drawSim } from './sim.js';
import { sceneAtStep, actionDuration, drawRunScene } from './runAnim.js';
import { drawPart } from './draw.js';
import { labelsToPart } from './readDrawing.js';
import { readPhoto } from './ocr.js';
import {
  shopJob,
  fmtShopTime,
  SHOP_ROLES,
} from './shop.js';
import { opWhy } from './why.js';

const STORAGE = 'tokar.part.v1';
const metalUi = { group: 'hot', q: '' };
const techUi = { insertAt: null, openId: null };
const gostUi = { page: 0, format: 'A4' };
const SHOP_ROLE_KEY = 'tokar.shop.role';
const shopUi = { i: 0, role: 'all', auto: false };
let shopAutoTid = 0;
const spanUi = { on: false, i0: null, i1: null, second: false, face: null };

let part = loadPart();
let entry = { kind: 'none', index: 0, field: 'd', side: 'left', buf: '', replace: true, mirror: false, turn: null };
let undo = [];
let typed = false;
let lockMsg = '';
let scanHint = '';
let sheet = null;
let sheetBuilt = null;
let tab = 'part';
let sub = 'step';
let subBuilt = null;
let last = null;
let simPlayer = null;
let simRaf = 0;
let simLastTs = 0;
let gostSet = null;

function loadPart() {
  try {
    const raw = localStorage.getItem(STORAGE);
    if (!raw) return emptyPart();
    const p = JSON.parse(raw);
    if (!p || !Array.isArray(p.steps)) return emptyPart();
    if (!p.settings) p.settings = emptyPart().settings;
    else p.settings = Object.assign({}, emptyPart().settings, p.settings);
    syncBackCenter(p);
    if (!p.seq) p.seq = p.steps.length + 1;
    if (!p.tech || !Array.isArray(p.tech.ops)) p.tech = { ops: [], auto: true };
    if (!p.techSeq) p.techSeq = p.tech.ops.length + 1;
    if (!p.drawing) p.drawing = { name: 'Вал', code: '', format: 'A4' };
    else p.drawing = Object.assign({ name: 'Вал', code: '', format: 'A4' }, p.drawing);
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

function draftTurn() {
  if (!entry.turn) {
    entry.turn = { d: null, dDec: 1, len: null, lenDec: 0, from: 'right', tol: null, lenTol: null };
  }
  return entry.turn;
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

function grooveOf() {
  const s = part.steps[entry.index];
  return s && s.groove ? s.groove : null;
}

function threadOf() {
  const s = part.steps[entry.index];
  return s && s.thread ? s.thread : null;
}

function fillThreadPicker() {
  const nomEl = document.getElementById('threadNom');
  const pitchEl = document.getElementById('threadPitch');
  if (!nomEl || !pitchEl) return;
  const th = entry.kind === 'thread' ? threadOf() : null;
  nomEl.hidden = !th;
  pitchEl.hidden = !th;
  nomEl.innerHTML = '';
  pitchEl.innerHTML = '';
  if (!th) return;
  const s = part.steps[entry.index];
  const refD = s && s.d > 0 ? s.d : th.d;
  const noms = nomsOf(th.family).slice().sort((a, b) => Math.abs(a.d - refD) - Math.abs(b.d - refD) || a.d - b.d);
  for (const n of noms) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (n.nomKey === th.nomKey ? ' on' : '');
    b.dataset.act = 'thnom';
    b.dataset.nom = n.nomKey;
    b.textContent = n.chip;
    nomEl.appendChild(b);
  }
  const pitches = pitchesOf(th.family, th.nomKey);
  if (pitches.length < 2) {
    pitchEl.hidden = true;
    return;
  }
  pitchEl.hidden = false;
  for (const p of pitches) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (p.id === th.id ? ' on' : '');
    b.dataset.act = 'thpitch';
    b.dataset.id = p.id;
    let txt;
    if (usesTpi(p) && p.tpi) txt = (p.coarse ? p.tpi + ' ниток' : String(p.tpi));
    else txt = String(p.pitch).replace('.', ',') + (p.coarse ? ' осн.' : '');
    b.textContent = txt;
    pitchEl.appendChild(b);
  }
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
    if (f === 'fillet') {
      const own = filletShoulderIndex(part, entry.index);
      const fs = own >= 0 ? part.steps[own] : s;
      return !fs || fs.fillet == null ? '' : fmtDec(fs.fillet, fs.filletDec == null ? 1 : fs.filletDec);
    }
  }
  if ((entry.kind === 'groove' || entry.kind === 'gchamfer') && part.steps[entry.index] && part.steps[entry.index].groove) {
    const g = part.steps[entry.index].groove;
    if (entry.kind === 'gchamfer') {
      const c = entry.side === 'left' ? g.chamferLeft : g.chamferRight;
      if (!c) return '';
      if (f === 'ang') return c.ang == null ? '' : fmtDec(c.ang, c.angDec || 0);
      return c.c == null ? '' : fmtDec(c.c, c.cDec || 0);
    }
    if (f === 'd') return g.d == null ? '' : fmtDec(g.d, g.dDec == null ? 1 : g.dDec);
    if (f === 'es') return g.tol ? fmtDev(g.tol.es, g.tol.dec) : '';
    if (f === 'ei') return g.tol ? fmtDev(g.tol.ei, g.tol.dec) : '';
    if (f === 'width') return g.width == null ? '' : fmtDec(g.width, g.widthDec || 0);
    if (f === 'offset') return g.offset == null ? '' : fmtDec(g.offset, g.offsetDec || 0);
  }
  if (entry.kind === 'thread' && threadOf()) {
    const th = threadOf();
    if (f === 'pitch') {
      if (usesTpi(th) && th.tpi) return String(th.tpi).replace('.', ',');
      return th.pitch == null ? '' : fmtDec(th.pitch, inferDec(th.pitch));
    }
    if (f === 'len') return th.len == null ? '' : fmtDec(th.len, th.lenDec || 0);
    if (f === 'offset') return th.offset == null ? '' : fmtDec(th.offset, th.offsetDec || 0);
  }
  if (entry.kind === 'turn' && entry.turn) {
    const t = entry.turn;
    if (f === 'd') return t.d == null ? '' : fmtDec(t.d, t.dDec == null ? 1 : t.dDec);
    if (f === 'es') return t.tol ? fmtDev(t.tol.es, t.tol.dec) : '';
    if (f === 'ei') return t.tol ? fmtDev(t.tol.ei, t.tol.dec) : '';
    if (f === 'len') return t.len == null ? '' : fmtDec(t.len, t.lenDec || 0);
    if (f === 'lenEs') return t.lenTol ? fmtDev(t.lenTol.es, t.lenTol.dec) : '';
    if (f === 'lenEi') return t.lenTol ? fmtDev(t.lenTol.ei, t.lenTol.dec) : '';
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
  if (entry.kind === 'groove') return 'groove';
  if (entry.field === 'len' || entry.field === 'lenEs' || entry.field === 'lenEi') return 'len';
  return 'dia';
}

function getTol(group) {
  if (entry.kind === 'turn' && entry.turn) {
    if (group === 'dia') return entry.turn.tol;
    if (group === 'len') return entry.turn.lenTol;
  }
  if (group === 'dia') return step() && step().tol;
  if (group === 'len') return step() && step().lenTol;
  if (group === 'overall') return part.overall && part.overall.tol;
  if (group === 'hole') return part.hole && part.hole.tol;
  if (group === 'groove') {
    const s = part.steps[entry.index];
    return s && s.groove && s.groove.tol;
  }
  return null;
}

function setTol(group, tol) {
  if (entry.kind === 'turn') {
    const t = draftTurn();
    if (group === 'dia') t.tol = tol;
    else if (group === 'len') t.lenTol = tol;
    return;
  }
  if (group === 'dia' && step()) step().tol = tol;
  else if (group === 'len' && step()) step().lenTol = tol;
  else if (group === 'overall') {
    if (!part.overall) part.overall = { len: null, lenDec: 0, tol: null, tech: false };
    part.overall.tol = tol;
  } else if (group === 'hole' && part.hole) part.hole.tol = tol;
  else if (group === 'groove' && part.steps[entry.index] && part.steps[entry.index].groove) {
    part.steps[entry.index].groove.tol = tol;
  }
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
      const own = putFillet(part, entry.index, value);
      if (own >= 0) entry.index = own;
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
  } else if (entry.kind === 'groove' && part.steps[entry.index] && part.steps[entry.index].groove) {
    const g = part.steps[entry.index].groove;
    if (entry.field === 'd') {
      g.d = value;
      if (value != null) g.dDec = dec;
    } else if (entry.field === 'width') {
      g.width = value;
      if (value != null) g.widthDec = dec;
    } else if (entry.field === 'offset') {
      g.offset = value == null ? 0 : value;
      if (value != null) g.offsetDec = dec;
    } else if (entry.field === 'es' || entry.field === 'ei') {
      writeSide(g, 'tol', entry.field, value, dec);
    }
  } else if (entry.kind === 'thread' && threadOf()) {
    const th = threadOf();
    if (entry.field === 'pitch') {
      if (usesTpi(th)) {
        if (value != null && value > 0) {
          th.tpi = value;
          th.pitch = Math.round((25.4 / value) * 10000) / 10000;
        }
      } else if (value != null && value > 0) {
        th.pitch = value;
        if (th.family === 'metric') th.label = 'M' + String(th.d).replace('.', ',') + '×' + String(value).replace('.', ',');
        else if (th.family === 'tr') th.label = 'Tr' + th.d + '×' + String(value).replace('.', ',');
      }
    } else if (entry.field === 'len') {
      th.len = value;
      if (value != null) th.lenDec = dec;
    } else if (entry.field === 'offset') {
      th.offset = value == null ? 0 : value;
      if (value != null) th.offsetDec = dec;
    }
  } else if (entry.kind === 'gchamfer' && part.steps[entry.index] && part.steps[entry.index].groove) {
    const g = part.steps[entry.index].groove;
    const key = entry.side === 'left' ? 'chamferLeft' : 'chamferRight';
    if (!g[key]) g[key] = grooveChamferDraft(part.steps[entry.index], 45);
    const c = g[key];
    if (entry.field === 'ang') {
      c.ang = value == null ? 45 : value;
      c.angDec = dec;
      const inferred = grooveChamferDraft(part.steps[entry.index], c.ang);
      c.c = inferred.c;
      c.cDec = inferred.cDec;
    } else {
      c.c = value;
      if (value != null) c.cDec = dec;
    }
  } else if (entry.kind === 'turn') {
    const t = draftTurn();
    const f = entry.field;
    if (f === 'd') {
      t.d = value;
      if (value != null) t.dDec = dec;
    } else if (f === 'es' || f === 'ei') {
      writeSide(t, 'tol', f === 'es' ? 'es' : 'ei', value, dec);
      if (entry.mirror && f === 'es' && value != null) {
        t.tol.ei = -Math.abs(value);
        t.tol.es = Math.abs(value);
        t.tol.dec = dec;
      }
    } else if (f === 'len') {
      t.len = value;
      if (value != null) t.lenDec = dec;
    } else if (f === 'lenEs' || f === 'lenEi') {
      writeSide(t, 'lenTol', f === 'lenEs' ? 'es' : 'ei', value, dec);
      if (entry.mirror && f === 'lenEs' && value != null) {
        t.lenTol.ei = -Math.abs(value);
        t.lenTol.es = Math.abs(value);
        t.lenTol.dec = dec;
      }
    }
  }
}

function spanRange() {
  if (!spanUi.on || spanUi.i0 == null || spanUi.i1 == null) return null;
  return spanOf(last || solve(part), spanUi.i0, spanUi.i1);
}

function pickSpanStep(i) {
  const n = part.steps.length;
  if (!(i >= 0 && i < n)) return;
  if (spanUi.i0 == null || spanUi.second) {
    spanUi.i0 = i;
    spanUi.i1 = i;
    spanUi.second = false;
    spanUi.face = null;
  } else {
    spanUi.i1 = i;
    spanUi.second = true;
    spanUi.face = null;
  }
}

function pickSpanFace(f) {
  const n = part.steps.length;
  if (!(f >= 0 && f <= n)) return;
  if (spanUi.face == null || spanUi.second) {
    spanUi.face = f;
    spanUi.second = false;
    if (f < n) {
      spanUi.i0 = f;
      spanUi.i1 = f;
    } else if (n) {
      spanUi.i0 = n - 1;
      spanUi.i1 = n - 1;
    }
  } else {
    const a = Math.min(spanUi.face, f);
    const b = Math.max(spanUi.face, f);
    if (b > a) {
      spanUi.i0 = a;
      spanUi.i1 = b - 1;
    }
    spanUi.second = true;
    spanUi.face = null;
  }
}

function toggleSpan() {
  spanUi.on = !spanUi.on;
  spanUi.second = false;
  spanUi.face = null;
  spanUi.i0 = null;
  spanUi.i1 = null;
}

function focus(kind, index, field, side) {
  if (kind === 'overall') sub = 'common';
  else if (kind === 'step' || kind === 'chamfer' || kind === 'groove' || kind === 'hole' || kind === 'thread' || kind === 'turn') sub = 'step';
  paintTabs();
  entry.kind = kind;
  entry.index = index || 0;
  entry.field = field || 'd';
  if (side) entry.side = side;
  if (kind !== 'turn') entry.turn = null;
  entry.mirror = false;
  lockMsg = '';
  scanHint = '';
  syncBuf();
  render();
}

function applyTurn() {
  const t = entry.turn;
  if (!t || t.d == null || t.len == null) {
    lockMsg = 'Нужны Ø и длина проточки. Общая не меняется — длина снимается с этой ступени.';
    return false;
  }
  const result = turnDown(part, entry.index, t, last || solve(part));
  if (result.error) {
    lockMsg = result.error;
    return false;
  }
  entry.turn = null;
  entry.kind = 'step';
  entry.index = result.index;
  entry.field = 'd';
  entry.mirror = false;
  lockMsg = '';
  return true;
}

function subtitle(solved) {
  if (lockMsg) return { text: lockMsg, cls: 'bad' };
  if (scanHint) return { text: scanHint, cls: 'hint' };
  if (spanUi.on) {
    const sp = spanRange();
    if (!sp) return { text: 'Ткните ступень или торец на эскизе, потом второй — будет сумма.', cls: 'hint' };
    if (sp.len == null) return { text: 'На этом участке нет длины. Впишите размер или «остаток».', cls: 'hint' };
    const bits = [];
    bits.push(
      sp.idx
        .map((i) => {
          const d = part.steps[i] && part.steps[i].d;
          const L = solved.steps[i] && solved.steps[i].len;
          return (d != null ? 'Ø' + smartFmt(d) : 'ступень ' + (i + 1)) + (L != null ? ' ' + smartFmt(L) : '');
        })
        .join(' + ')
    );
    if (sp.missing) bits.push('частично: не у всех есть длина');
    if (sp.min != null && sp.max != null && Math.abs(sp.max - sp.min) >= 0.005) {
      bits.push('поле ' + smartFmt(sp.min) + '…' + smartFmt(sp.max));
    }
    if (sp.mid != null && Math.abs(sp.mid - sp.len) >= 0.005) bits.push('держать ' + smartFmt(sp.mid));
    const neck = sp.idx
      .map((i) => part.steps[i] && part.steps[i].d)
      .filter((d) => d != null);
    if (neck.length) bits.push('тонкое Ø' + smartFmt(Math.min.apply(null, neck)));
    if (!spanUi.second && sp.i0 === sp.i1) bits.push('ещё ступень или торец — сумма');
    return { text: bits.join(' · '), cls: 'hint' };
  }
  if (entry.kind === 'step') {
    const s = step();
    const st = solved.steps[entry.index];
    if (!s || !st) return { text: '', cls: '' };
    const bits = [];
    if (s.tol && st.dLimits) {
      bits.push('поле Ø ' + smartFmt(st.dLimits.min) + '…' + smartFmt(st.dLimits.max));
      if (Math.abs(st.dLimits.mid - st.dLimits.nom) >= 0.005) bits.push('держать ' + smartFmt(st.dLimits.mid));
    }
    if (st.stockSide > 0) {
      bits.push(
        'снять ' +
          smartFmt(st.stockSide) +
          ' на сторону' +
          (solved.stockD > 0 ? ' с Ø' + smartFmt(solved.stockD) : '') +
          ' — вводить не нужно'
      );
    }
    if (st.lenSource === 'rest' && st.lenLimits) {
      bits.push('остаток ' + smartFmt(st.len) + ', держать ' + smartFmt(st.lenLimits.mid));
    } else if (s.lenComputed && st.len != null) {
      bits.push('длины нет на чертеже: ' + smartFmt(st.len));
    } else     if (st.lenSource === 'missing') {
      bits.push('если этой длины нет на чертеже — «остаток»');
    } else if (entry.field === 'fillet') {
      const own = filletShoulderIndex(part, entry.index);
      const r = own >= 0 && part.steps[own] ? part.steps[own].fillet : null;
      bits.push(r > 0 ? 'галтель R' + smartFmt(r) + ' на уступе' : 'галтель на уступе, не на последней ступени');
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
  if (entry.kind === 'hole') {
    const h = part.hole;
    if (!h || h.d == null) {
      const from = h && h.from === 'left' ? 'левого' : 'правого';
      const dep = h && h.depth != null ? ' Глубина ' + smartFmt(h.depth) + ' от ' + from + ' торца.' : ' Глубина от выбранной ступени.';
      return { text: 'Введите Ø отверстия.' + dep, cls: 'hint' };
    }
    return { text: '', cls: '' };
  }
  if (entry.kind === 'groove') return { text: 'Ø паза — по дну канавки. Ширина вдоль оси, отступ от торца ступени.', cls: 'hint' };
  if (entry.kind === 'gchamfer') return { text: 'Фаска на ребре паза, не на уступе ступени.', cls: 'hint' };
  if (entry.kind === 'turn') {
    const from = entry.turn && entry.turn.from === 'left' ? 'левого' : 'правого';
    const t = entry.turn;
    const bits = ['Длина с ' + from + ' торца. Общая не растёт.'];
    if (t && t.tol) bits.push('допуск Ø ' + fmtDev(t.tol.es, t.tol.dec) + ' / ' + fmtDev(t.tol.ei, t.tol.dec));
    if (t && t.lenTol) bits.push('допуск длины ' + fmtDev(t.lenTol.es, t.lenTol.dec) + ' / ' + fmtDev(t.lenTol.ei, t.lenTol.dec));
    return { text: bits.join(' · '), cls: 'hint' };
  }
  if (entry.kind === 'thread') {
    const th = threadOf();
    if (!th) return { text: 'Выберите номинал резьбы.', cls: 'hint' };
    const geom = threadGeom(th);
    const bits = [threadLabel(th)];
    if (th.side === 'int') bits.push('внутрь, сверло Ø' + smartFmt(geom.tap));
    else bits.push('впадина Ø' + smartFmt(geom.minor));
    if (th.hand === 'lh') bits.push('левая');
    if (th.tpi) bits.push(th.tpi + ' ниток');
    else bits.push('шаг ' + smartFmt(th.pitch));
    bits.push('длина пустая — на всю ступень');
    return { text: bits.join(' · '), cls: 'hint' };
  }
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
    width: 'ширина паза',
    offset: 'отступ паза',
    pitch: 'шаг',
  };
  if (spanUi.on) {
    const sp = spanRange();
    if (!sp) return 'Замер · ткните ступень или торец';
    if (sp.i0 === sp.i1) return 'Замер · ступень ' + (sp.i0 + 1);
    return 'Замер · ступени ' + (sp.i0 + 1) + '–' + (sp.i1 + 1);
  }
  if (entry.kind === 'none') return 'Деталь';
  if (entry.kind === 'overall') return 'Общая длина · ' + (names[entry.field] || 'длина');
  if (entry.kind === 'chamfer') {
    const t = chamferTarget(entry.index, entry.side);
    const where = t.kind === 'part'
      ? (entry.side === 'left' ? 'слева, торец' : 'справа, торец')
      : 'уступа, ступень ' + (t.index + 1);
    return 'Фаска ' + where + ' · ' + (names[entry.field] || '');
  }
  if (entry.kind === 'hole') {
    const h = part.hole;
    const from = h && h.from === 'left' ? 'слева' : 'справа';
    const st = h && h.step != null ? ', ступень ' + (h.step + 1) : '';
    return 'Отверстие ' + from + st + ' · ' + (names[entry.field] || 'диаметр');
  }
  if (entry.kind === 'groove') return 'Паз, ступень ' + (entry.index + 1) + ' · ' + (names[entry.field] || 'диаметр');
  if (entry.kind === 'gchamfer') {
    const side = entry.side === 'left' ? 'слева' : 'справа';
    return 'Фаска паза ' + side + ', ступень ' + (entry.index + 1) + ' · ' + (names[entry.field] || '');
  }
  if (entry.kind === 'turn') {
    const from = entry.turn && entry.turn.from === 'left' ? 'слева' : 'справа';
    return 'Проточить ступень ' + (entry.index + 1) + ' ' + from + ' · ' + (names[entry.field] || 'диаметр');
  }
  if (entry.kind === 'thread') {
    const th = threadOf();
    const lab = th ? threadLabel(th) : 'резьба';
    const pitchName = th && usesTpi(th) ? 'ниток на дюйм' : 'шаг';
    const field = entry.field === 'pitch' ? pitchName : names[entry.field] || '';
    return lab + ', ступень ' + (entry.index + 1) + ' · ' + field;
  }
  if (entry.field === 'len' && s && s.lenMode === 'rest') return n + 'длина, остаток';
  if (entry.field === 'len' && s && s.lenComputed) return n + 'длина, на чертеже нет';
  return n + (names[entry.field] || '');
}

function valueOf(solved) {
  if (spanUi.on) {
    const sp = spanRange();
    if (!sp) return { text: '…', muted: true, rest: true };
    if (sp.len == null) return { text: '—', muted: true, rest: true };
    return { text: smartFmt(sp.len), muted: false, rest: true };
  }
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
    const onStep = (entry.kind === 'step' || entry.kind === 'groove' || entry.kind === 'gchamfer' || entry.kind === 'turn' || entry.kind === 'thread') && entry.index === i;
    const onHole = entry.kind === 'hole' && part.hole && part.hole.step === i;
    const inSpan = spanUi.on && spanUi.i0 != null && spanUi.i1 != null && i >= Math.min(spanUi.i0, spanUi.i1) && i <= Math.max(spanUi.i0, spanUi.i1);
    b.className = 'stepchip' + (onStep || onHole ? ' on' : '') + (inSpan ? ' span' : '');
    b.dataset.act = 'step';
    b.dataset.index = String(i);
    const d = s.d == null ? 'Ø…' : 'Ø' + fmtDec(s.d, s.dDec == null ? 1 : s.dDec) + (s.ref ? '*' : '') + (s.thread ? ' ' + (s.thread.chip || 'M') : '');
    let l = 'длина?';
    let rest = false;
    if (st.lenSource === 'rest' && st.len != null) {
      l = 'остаток ' + smartFmt(st.len);
      rest = true;
    } else if (s.lenMode === 'rest') {
      l = 'остаток';
      rest = true;
    } else if (s.lenComputed && st.len != null) {
      l = 'не указан ' + smartFmt(st.len);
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
      ['es', 'верх'],
      ['ei', 'низ'],
      ['len', 'L'],
      ['lenEs', 'верх L'],
      ['lenEi', 'низ L'],
      ['fillet', 'R'],
    ];
  } else if (entry.kind === 'overall') spec = [['len', 'L'], ['es', 'верх'], ['ei', 'низ']];
  else if (entry.kind === 'chamfer' || entry.kind === 'gchamfer') spec = [['c', 'катет'], ['ang', 'угол']];
  else if (entry.kind === 'hole') spec = [['d', 'Ø'], ['es', 'верх'], ['ei', 'низ'], ['depth', 'глуб.']];
  else if (entry.kind === 'groove') spec = [['d', 'Ø'], ['es', 'верх'], ['ei', 'низ'], ['width', 'шир.'], ['offset', 'отступ']];
  else if (entry.kind === 'thread') {
    const th = threadOf();
    spec = [
      [ 'pitch', th && usesTpi(th) ? 'ниток' : 'шаг' ],
      ['len', 'длина'],
      ['offset', 'отступ'],
    ];
  }
  else if (entry.kind === 'turn') {
    spec = [
      ['d', 'Ø'],
      ['es', 'верх'],
      ['ei', 'низ'],
      ['len', 'L'],
      ['lenEs', 'верх L'],
      ['lenEi', 'низ L'],
    ];
  }
  for (const [id, label] of spec) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (entry.field === id ? ' on' : '');
    b.dataset.act = 'field';
    b.dataset.field = id;
    b.textContent = label;
    fields.appendChild(b);
  }
  if (entry.kind === 'step' && entry.field === 'fillet') {
    const own = filletShoulderIndex(part, entry.index);
    const cur = own >= 0 && part.steps[own] ? part.steps[own].fillet : null;
    for (const r of [0.2, 0.4, 0.8, 1, 1.5, 2, 3]) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (cur != null && Math.abs(cur - r) < 0.001 ? ' on' : '');
      chip.dataset.act = 'filletchip';
      chip.dataset.r = String(r);
      chip.textContent = 'R' + smartFmt(r);
      fields.appendChild(chip);
    }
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
    const techOn = entry.field.startsWith('len') ? s.lenTech : s.tech;
    addBtn('tech', 'техн.', techOn);
    addBtn('sym', '±', entry.mirror);
    addBtn('up', 'только верх', false);
    addBtn('down', 'только низ', false);
    addBtn('cleartol', 'сброс', false);
    addBtn('chamfer', 'фаска Л', !!chamferOf(chamferTarget(entry.index, 'left')), { side: 'left' });
    addBtn('chamfer', 'фаска П', !!chamferOf(chamferTarget(entry.index, 'right')), { side: 'right' });
    addBtn('groove', 'паз', !!s.groove);
    if (s.groove) {
      addBtn('gchamfer', 'паз Л', !!s.groove.chamferLeft, { side: 'left' });
      addBtn('gchamfer', 'паз П', !!s.groove.chamferRight, { side: 'right' });
    }
    addBtn('hole', 'отв.', !!part.hole && part.hole.step === entry.index);
    addBtn('thread', s.thread ? threadLabel(s.thread) : 'резьба', !!s.thread);
    addBtn('turn', 'проточить', false);
    if (!entry.field.startsWith('len') && entry.field !== 'fillet') {
      for (const code of ['h7', 'h8', 'H7', 'H8']) addBtn('fit', code, false, { fit: code });
    }
    addBtn('rest', 'остаток', s.lenMode === 'rest');
    addBtn('ref', 'справ.', s.ref);
    if (entry.field === 'fillet') addBtn('delfillet', 'без R', false);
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
    addBtn('cleartol', 'сброс', false);
    addBtn('clearoverall', 'убрать L', false);
  } else if (entry.kind === 'hole') {
    addBtn('through', part.hole && part.hole.through ? 'сквозное' : 'глухое', !!(part.hole && part.hole.through));
    addBtn('holefrom', part.hole && part.hole.from === 'left' ? 'слева' : 'справа', false);
    addBtn('sym', '±', entry.mirror);
    addBtn('up', 'только верх', false);
    addBtn('down', 'только низ', false);
    addBtn('cleartol', 'сброс', false);
    addBtn('delhole', 'убрать', false);
  } else if (entry.kind === 'groove') {
    const g = grooveOf();
    addBtn('groovefrom', g && g.from === 'left' ? 'слева' : 'справа', false);
    addBtn('gchamfer', 'паз Л', !!(g && g.chamferLeft), { side: 'left' });
    addBtn('gchamfer', 'паз П', !!(g && g.chamferRight), { side: 'right' });
    addBtn('sym', '±', entry.mirror);
    addBtn('up', 'только верх', false);
    addBtn('down', 'только низ', false);
    addBtn('cleartol', 'сброс', false);
    addBtn('delgroove', 'убрать', false);
  } else if (entry.kind === 'gchamfer') {
    const g = grooveOf();
    addBtn('gchamfer', 'паз Л', !!(g && g.chamferLeft), { side: 'left' });
    addBtn('gchamfer', 'паз П', !!(g && g.chamferRight), { side: 'right' });
    addBtn('delgchamfer', 'убрать', false);
  } else if (entry.kind === 'chamfer') {
    addBtn('chamfer', 'фаска Л', !!chamferOf(chamferTarget(entry.index, 'left')), { side: 'left' });
    addBtn('chamfer', 'фаска П', !!chamferOf(chamferTarget(entry.index, 'right')), { side: 'right' });
    addBtn('delchamfer', 'убрать', false);
  } else if (entry.kind === 'turn') {
    const fromLeft = !!(entry.turn && entry.turn.from === 'left');
    addBtn('sym', '±', entry.mirror);
    addBtn('up', 'только верх', false);
    addBtn('down', 'только низ', false);
    addBtn('cleartol', 'сброс', false);
    if (!entry.field.startsWith('len')) {
      for (const code of ['h7', 'h8', 'H7', 'H8']) addBtn('fit', code, false, { fit: code });
    }
    addBtn('turnfrom', fromLeft ? 'слева' : 'справа', false);
    addBtn('turn', 'проточить', true);
    addBtn('delturn', 'отмена', false);
  } else if (entry.kind === 'thread') {
    const th = threadOf();
    addBtn('thside', th && th.side === 'int' ? 'внутр.' : 'наруж.', !!(th && th.side === 'int'));
    addBtn('thhand', th && th.hand === 'lh' ? 'левая' : 'правая', !!(th && th.hand === 'lh'));
    addBtn('thfrom', th && th.from === 'left' ? 'слева' : 'справа', false);
    addBtn('delthread', 'убрать', false);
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
  extra('span', 'замер', spanUi.on);
  if (entry.kind === 'thread') {
    const th = threadOf();
    for (const fam of THREAD_FAMILIES) {
      extra('thfam', fam.name, !!(th && th.family === fam.id), { family: fam.id });
    }
    extra('chuck', part.settings.chuck === 'right' ? 'патрон П' : 'патрон Л', false);
    extra('center', 'центр', !!part.settings.backCenter);
  } else {
    if (entry.kind !== 'step' && entry.kind !== 'chamfer' && entry.kind !== 'groove' && entry.kind !== 'gchamfer' && entry.kind !== 'turn') {
      extra('chamfer', 'фаска Л', !!part.chamferLeft, { side: 'left' });
      extra('chamfer', 'фаска П', !!part.chamferRight, { side: 'right' });
    }
    if (entry.kind !== 'step' && entry.kind !== 'groove' && entry.kind !== 'gchamfer' && entry.kind !== 'turn') {
      extra('hole', 'отв.', !!part.hole);
    }
    extra('chuck', part.settings.chuck === 'right' ? 'патрон П' : 'патрон Л', false);
    extra('center', 'центр', !!part.settings.backCenter);
  }
  fillThreadPicker();

  document.getElementById('keypad').classList.toggle('locked', lengthLocked() || spanUi.on);

  const bad = solved.issues.concat(gcodeHazards(part)).filter((i) => i.level === 'error' || i.level === 'warn').length;
  const badge = document.getElementById('badge');
  badge.hidden = bad === 0;
  badge.textContent = String(bad);
}

function blockHeight(id) {
  const el = document.getElementById(id);
  if (!el || el.hidden) return 0;
  const cs = getComputedStyle(el);
  if (cs.display === 'none') return 0;
  return el.offsetHeight;
}

function fitPartPaper() {
  if (tab !== 'part' || (sub !== 'step' && sub !== 'common')) return;
  const scroll = document.getElementById('partScroll');
  const paper = document.getElementById('paper');
  if (!scroll || !paper || !scroll.clientHeight) return;
  scroll.style.marginBottom = '0px';

  const minH = 148;
  const floorH = 104;
  const maxH = 220;
  let h = maxH;
  paper.style.height = h + 'px';

  const mustBottom = () => {
    const fields = document.getElementById('fields');
    const toggles = document.getElementById('toggles');
    let bottom = fields ? fields.getBoundingClientRect().bottom : 0;
    if (toggles && toggles.offsetHeight) {
      const buttons = [...toggles.querySelectorAll('button')];
      const needTol = buttons.some((b) => b.dataset.act === 'up' || b.dataset.act === 'down' || b.dataset.act === 'sym');
      const keep = { sym: 1, up: 1, down: 1, cleartol: 1, fit: 1, chamfer: 1, groove: 1, hole: 1, thread: 1, turn: 1, turnfrom: 1, delturn: 1 };
      if (needTol) {
        for (const b of buttons) {
          if (keep[b.dataset.act]) bottom = Math.max(bottom, b.getBoundingClientRect().bottom);
        }
        if (toggles.offsetHeight <= 120) bottom = Math.max(bottom, toggles.getBoundingClientRect().bottom);
      } else if (buttons.length) {
        const top = buttons[0].getBoundingClientRect().top;
        for (const b of buttons) {
          const r = b.getBoundingClientRect();
          if (r.top <= top + 6) bottom = Math.max(bottom, r.bottom);
        }
        if (toggles.offsetHeight <= 84) bottom = Math.max(bottom, toggles.getBoundingClientRect().bottom);
      }
    }
    const nom = document.getElementById('threadNom');
    const pitch = document.getElementById('threadPitch');
    if (nom && !nom.hidden && nom.offsetHeight) bottom = Math.max(bottom, nom.getBoundingClientRect().bottom);
    if (pitch && !pitch.hidden && pitch.offsetHeight) bottom = Math.max(bottom, pitch.getBoundingClientRect().bottom);
    return bottom;
  };

  const shrinkPaper = (limit) => {
    for (let pass = 0; pass < 24 && h > limit; pass++) {
      const room = scroll.getBoundingClientRect().bottom - 6;
      const need = mustBottom();
      if (need <= room) break;
      h = Math.max(limit, Math.round(h - Math.max(4, need - room)));
      paper.style.height = h + 'px';
    }
  };
  shrinkPaper(minH);
  if (mustBottom() > scroll.getBoundingClientRect().bottom - 6) shrinkPaper(floorH);

  const partialSliver = () => {
    const sb = scroll.getBoundingClientRect();
    let sliver = 0;
    let reveal = 0;
    for (const b of scroll.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      if (r.height < 8 || r.top >= sb.bottom - 1) continue;
      const vis = Math.min(r.bottom, sb.bottom) - Math.max(r.top, sb.top);
      if (vis > 0.5 && vis < r.height - 0.5) {
        sliver = Math.max(sliver, sb.bottom - r.top);
        const act = b.dataset.act;
        const must = b.closest('#fields')
          || act === 'sym' || act === 'up' || act === 'down' || act === 'cleartol'
          || act === 'chamfer' || act === 'groove' || act === 'hole' || act === 'thread' || act === 'turn'
          || (b.closest('#toggles') && b.parentElement.offsetHeight <= 120);
        if (must) reveal = Math.max(reveal, r.bottom - sb.bottom);
      }
    }
    return { sliver, reveal };
  };

  for (let pass = 0; pass < 6; pass++) {
    const cut = partialSliver();
    if (cut.sliver <= 1) break;
    if (cut.reveal > 0 && cut.reveal < 36 && h - cut.reveal - 4 >= floorH) {
      h = Math.max(minH, Math.round(h - cut.reveal - 4));
      paper.style.height = h + 'px';
      continue;
    }
    scroll.style.marginBottom = Math.ceil(cut.sliver + 2) + 'px';
    break;
  }
}

function render() {
  syncBackCenter(part);
  last = solve(part);
  renderChrome(last);
  const canvas = document.getElementById('sketch');
  if (tab === 'part') paintSub();
  if (tab === 'part' && (sub === 'step' || sub === 'common')) fitPartPaper();
  if (tab === 'part' && (sub === 'step' || sub === 'common') && canvas && canvas.clientWidth) {
    canvas._hits = drawPart(canvas, part, last, entry, spanUi.on ? spanUi : null);
    requestAnimationFrame(() => {
      if (tab !== 'part' || (sub !== 'step' && sub !== 'common')) return;
      fitPartPaper();
      const again = document.getElementById('sketch');
      if (again && again.clientWidth) {
        again._hits = drawPart(again, part, last, entry, spanUi.on ? spanUi : null);
      }
    });
  }
  if (sheet) showSheet();
  save();
}

function onPad(k) {
  scanHint = '';
  if (spanUi.on) {
    if (k === 'ok' || k === 'c') {
      spanUi.on = false;
      spanUi.i0 = spanUi.i1 = null;
      spanUi.second = false;
      spanUi.face = null;
      render();
    }
    return;
  }
  if (k === 'ok') {
    if (entry.kind === 'turn') {
      const next = { d: 'len', es: 'ei', ei: 'len', lenEs: 'lenEi' };
      if (next[entry.field]) {
        entry.field = next[entry.field];
        entry.mirror = false;
        lockMsg = '';
        syncBuf();
        render();
        return;
      }
      remember('tap');
      applyTurn();
      syncBuf();
      render();
      return;
    }
    const map = {
      step: { d: 'es', es: 'ei', ei: 'len', len: 'lenEs', lenEs: 'lenEi', lenEi: 'fillet', fillet: 'fillet' },
      overall: { len: 'es', es: 'ei', ei: 'ei' },
      chamfer: { c: 'ang', ang: 'ang' },
      gchamfer: { c: 'ang', ang: 'ang' },
      hole: { d: 'es', es: 'ei', ei: 'depth', depth: 'depth' },
      groove: { d: 'es', es: 'ei', ei: 'width', width: 'offset', offset: 'offset' },
      thread: { pitch: 'len', len: 'offset', offset: 'offset' },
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
    if (lengthLocked()) return;
    const tolField = entry.field === 'd' ? 'es'
      : entry.field === 'len' ? 'lenEs'
      : entry.field;
    if (!/^(es|ei|lenEs|lenEi)$/.test(tolField)) return;
    if (entry.kind !== 'step' && entry.kind !== 'overall' && entry.kind !== 'hole' && entry.kind !== 'groove' && entry.kind !== 'turn') return;
    remember('type');
    if (tolField !== entry.field) {
      entry.field = tolField;
      entry.mirror = false;
      syncBuf();
    }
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
    entry = { kind: 'step', index: 0, field: 'd', side: 'left', buf: '', replace: false, mirror: false, turn: null };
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
    if (spanUi.on) {
      pickSpanStep(Number(btn.dataset.index));
      render();
      return;
    }
    focus('step', Number(btn.dataset.index), 'd');
    return;
  }
  if (act === 'span') {
    toggleSpan();
    render();
    return;
  }
  if (act === 'field') {
    entry.field = btn.dataset.field;
    entry.mirror = false;
    if (entry.kind === 'step' && btn.dataset.field === 'fillet') {
      const own = filletShoulderIndex(part, entry.index);
      if (own >= 0) {
        const cur = part.steps[own];
        if (!(cur && cur.fillet > 0)) {
          remember('tap');
          const nose = (part.settings && part.settings.noseR) || 0.4;
          putFillet(part, entry.index, Math.max(0.4, nose));
        }
        entry.index = own;
      }
    }
    syncBuf();
    render();
    return;
  }
  if (act === 'add') {
    remember('tap');
    const s = newStep(part);
    part.steps.push(s);
    entry = { kind: 'step', index: part.steps.length - 1, field: 'd', side: 'left', buf: '', replace: true, mirror: false, turn: null };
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
  if (act === 'turn') {
    if (entry.kind === 'turn') {
      entry.kind = 'step';
      entry.turn = null;
      entry.field = 'd';
      lockMsg = '';
      syncBuf();
      render();
      return;
    }
    const idx = entry.kind === 'step' || entry.kind === 'chamfer' || entry.kind === 'groove' || entry.kind === 'gchamfer' || entry.kind === 'thread'
      ? entry.index
      : 0;
    if (!part.steps[idx]) return;
    entry.kind = 'turn';
    entry.index = idx;
    entry.turn = null;
    draftTurn();
    entry.field = 'd';
    entry.mirror = false;
    lockMsg = '';
    scanHint = '';
    syncBuf();
    render();
    return;
  }
  if (act === 'turnfrom') {
    if (entry.kind !== 'turn') return;
    const t = draftTurn();
    t.from = t.from === 'left' ? 'right' : 'left';
    render();
    return;
  }
  if (act === 'delturn') {
    entry.kind = 'step';
    entry.turn = null;
    entry.field = 'd';
    lockMsg = '';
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
    const d = entry.kind === 'turn' && entry.turn ? entry.turn.d : step() && step().d;
    if (entry.kind !== 'turn' && !step()) return;
    const fit = fitTol(d, btn.dataset.fit);
    if (!fit) {
      lockMsg = 'Сначала введите диаметр — поле посадки от него зависит.';
      render();
      return;
    }
    remember('tap');
    if (entry.kind === 'turn') draftTurn().tol = fit;
    else step().tol = fit;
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
  if (act === 'filletchip') {
    const r = parseFloat(btn.dataset.r);
    if (!(r > 0)) return;
    remember('tap');
    const own = putFillet(part, entry.index, r);
    if (own >= 0) entry.index = own;
    entry.kind = 'step';
    entry.field = 'fillet';
    syncBuf();
    render();
    return;
  }
  if (act === 'delfillet') {
    remember('tap');
    putFillet(part, entry.index, null);
    entry.kind = 'step';
    entry.field = 'd';
    syncBuf();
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
    const fromStep = entry.kind === 'step' || entry.kind === 'chamfer' || entry.kind === 'groove' || entry.kind === 'gchamfer' || entry.kind === 'thread';
    const idx = fromStep
      ? entry.index
      : entry.kind === 'hole' && part.hole && part.hole.step != null
        ? part.hole.step
        : Math.max(0, part.steps.length - 1);
    if (!part.hole || (fromStep && part.hole.step !== idx)) {
      const prev = part.hole;
      const next = holeForStep(part, idx, last || solve(part));
      if (prev && prev.d != null) {
        next.d = prev.d;
        next.dDec = prev.dDec;
        next.tol = prev.tol;
      }
      part.hole = next;
    }
    entry.kind = 'hole';
    entry.index = part.hole.step != null ? part.hole.step : idx;
    entry.field = 'd';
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
    const i = part.hole.step != null ? part.hole.step : 0;
    const d = holeDepthFrom(part, i, part.hole.from, last || solve(part));
    part.hole.depth = d.depth;
    part.hole.depthDec = d.depthDec;
    part.hole.through = false;
    if (entry.kind === 'hole' && entry.field === 'depth') syncBuf();
    render();
    return;
  }
  if (act === 'thread') {
    const idx = entry.kind === 'step' || entry.kind === 'thread' || entry.kind === 'groove' || entry.kind === 'gchamfer' || entry.kind === 'chamfer'
      ? entry.index
      : 0;
    const s = part.steps[idx];
    if (!s) return;
    remember('tap');
    if (!s.thread) s.thread = newThread(s);
    entry.kind = 'thread';
    entry.index = idx;
    entry.field = 'pitch';
    syncBuf();
    render();
    return;
  }
  if (act === 'delthread') {
    remember('tap');
    if (part.steps[entry.index]) part.steps[entry.index].thread = null;
    entry.kind = 'step';
    entry.field = 'd';
    syncBuf();
    render();
    return;
  }
  if (act === 'thfam') {
    const s = part.steps[entry.index];
    if (!s) return;
    remember('tap');
    const spec = suggestThread(s.d, btn.dataset.family);
    s.thread = specToThread(spec, s.thread);
    entry.kind = 'thread';
    entry.field = 'pitch';
    syncBuf();
    render();
    return;
  }
  if (act === 'thnom') {
    const s = part.steps[entry.index];
    if (!s || !s.thread) return;
    remember('tap');
    const list = pitchesOf(s.thread.family, btn.dataset.nom);
    const spec = list.find((t) => t.coarse) || list[0];
    if (!spec) return;
    s.thread = specToThread(spec, s.thread);
    entry.field = 'pitch';
    syncBuf();
    render();
    return;
  }
  if (act === 'thpitch') {
    const s = part.steps[entry.index];
    if (!s) return;
    const spec = threadById(btn.dataset.id);
    if (!spec) return;
    remember('tap');
    s.thread = specToThread(spec, s.thread);
    entry.field = 'pitch';
    syncBuf();
    render();
    return;
  }
  if (act === 'thside') {
    const th = threadOf();
    if (!th) return;
    remember('tap');
    th.side = th.side === 'int' ? 'ext' : 'int';
    render();
    return;
  }
  if (act === 'thhand') {
    const th = threadOf();
    if (!th) return;
    remember('tap');
    th.hand = th.hand === 'lh' ? 'rh' : 'lh';
    render();
    return;
  }
  if (act === 'thfrom') {
    const th = threadOf();
    if (!th) return;
    remember('tap');
    th.from = th.from === 'left' ? 'right' : 'left';
    render();
    return;
  }
  if (act === 'groove') {
    const idx = entry.kind === 'step' || entry.kind === 'groove' || entry.kind === 'gchamfer' || entry.kind === 'thread' ? entry.index : 0;
    const s = part.steps[idx];
    if (!s) return;
    remember('tap');
    if (s.groove) {
      entry.kind = 'groove';
      entry.index = idx;
      entry.field = 'd';
    } else {
      s.groove = newGroove(s);
      entry.kind = 'groove';
      entry.index = idx;
      entry.field = 'd';
    }
    syncBuf();
    render();
    return;
  }
  if (act === 'delgroove') {
    remember('tap');
    if (part.steps[entry.index]) part.steps[entry.index].groove = null;
    entry.kind = 'step';
    entry.field = 'd';
    syncBuf();
    render();
    return;
  }
  if (act === 'groovefrom') {
    const g = grooveOf();
    if (!g) return;
    remember('tap');
    g.from = g.from === 'left' ? 'right' : 'left';
    render();
    return;
  }
  if (act === 'gchamfer') {
    const idx = entry.kind === 'groove' || entry.kind === 'gchamfer' || entry.kind === 'step' ? entry.index : 0;
    const s = part.steps[idx];
    if (!s || !s.groove) return;
    const side = btn.dataset.side === 'left' ? 'left' : 'right';
    const key = side === 'left' ? 'chamferLeft' : 'chamferRight';
    remember('tap');
    if (s.groove[key]) {
      if (entry.kind === 'gchamfer' && entry.side === side) {
        s.groove[key] = null;
        entry.kind = 'groove';
        entry.field = 'd';
      } else {
        entry.kind = 'gchamfer';
        entry.index = idx;
        entry.side = side;
        entry.field = 'c';
      }
    } else {
      s.groove[key] = grooveChamferDraft(s, 45);
      entry.kind = 'gchamfer';
      entry.index = idx;
      entry.side = side;
      entry.field = 'c';
    }
    syncBuf();
    render();
    return;
  }
  if (act === 'delgchamfer') {
    remember('tap');
    const g = grooveOf();
    if (g) {
      if (entry.side === 'left') g.chamferLeft = null;
      else g.chamferRight = null;
    }
    entry.kind = 'groove';
    entry.field = 'd';
    syncBuf();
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
    part.settings.backCenterLock = true;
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
    entry = { kind: 'none', index: 0, field: 'd', side: 'left', buf: '', replace: true, mirror: false, turn: null };
    closeSheet();
    sub = 'step';
    subBuilt = null;
    render();
    return;
  }
  if (act === 'shot') {
    document.getElementById('shot').click();
    return;
  }
  if (act === 'notes') {
    setSub('notes');
    return;
  }
  if (act === 'gcode') {
    setTab('gcode');
    return;
  }
  if (act === 'route') {
    setTab('route');
    return;
  }
  if (act === 'gost') {
    setTab('gost');
    return;
  }
  if (act === 'runreplay') {
    goRun(runUi.i, true);
    return;
  }
  if (act === 'runprev' || act === 'runnext') {
    goRun(act === 'runprev' ? runUi.i - 1 : runUi.i + 1, true);
    return;
  }
  if (act === 'gostpage') {
    gostUi.page = Number(btn.dataset.page) || 0;
    paintGostChrome();
    paintGost();
    return;
  }
  if (act === 'gostfmt') {
    gostUi.format = btn.dataset.format || 'A4';
    if (!part.drawing) part.drawing = { name: 'Вал', code: '', format: 'A4' };
    part.drawing.format = gostUi.format;
    rebuildGost();
    paintGostChrome();
    paintGost();
    save();
    return;
  }
  if (act === 'simstart') {
    toggleSim();
    return;
  }
  if (act === 'simreset') {
    resetSim();
    return;
  }
}

function stopSim() {
  if (simRaf) cancelAnimationFrame(simRaf);
  simRaf = 0;
  simLastTs = 0;
  if (simPlayer) simPlayer.playing = false;
}

function paintSim() {
  if (!simPlayer) return;
  const opt = { playing: simPlayer.playing, spin: simPlayer.spin };
  const canvas = document.getElementById('simView');
  if (canvas) drawSim(canvas, simPlayer.plan, simPlayer.stock, opt);
  paintRunReadout();
  const st = document.getElementById('simStatus');
  if (st) {
    const p = simPlayer.plan;
    const cut =
      p && p.ok && p.vc
        ? (p.cutName ? p.cutName + ' · ' : '') +
          'Vc ' +
          p.vc +
          (raShort(p) ? ' · ' + raShort(p) : '')
        : '';
    const lab = simPlayer.label || '';
    st.textContent = lab && cut && lab !== cut ? lab + ' · ' + cut : lab || cut;
  }
  const go = document.getElementById('simGo');
  if (go) go.textContent = simPlayer.playing ? 'Стоп' : simPlayer.done ? 'Ещё раз' : 'Запуск';
}

function loopSim(ts) {
  simRaf = 0;
  if (!simPlayer || !simPlayer.playing) {
    paintSim();
    return;
  }
  const dt = simLastTs ? Math.min(48, ts - simLastTs) : 16;
  simLastTs = ts;
  playerTick(simPlayer, dt);
  paintSim();
  if (simPlayer.playing) simRaf = requestAnimationFrame(loopSim);
}

function resetSim() {
  stopSim();
  const plan = buildCutPlan(part);
  simPlayer = createPlayer(plan);
  const note = document.getElementById('gcodeNote');
  if (note) {
    note.textContent = plan.ok ? '' : plan.note || '';
    note.hidden = plan.ok;
  }
  paintSim();
}

function toggleSim() {
  if (!simPlayer || !simPlayer.plan.ok) {
    resetSim();
    if (!simPlayer || !simPlayer.plan.ok) return;
  }
  if (simPlayer.playing) {
    stopSim();
    paintSim();
    return;
  }
  if (simPlayer.done) resetSim();
  simPlayer.playing = true;
  simLastTs = 0;
  simRaf = requestAnimationFrame(loopSim);
}

function haltShopAuto() {
  clearTimeout(shopAutoTid);
  shopUi.auto = false;
}

// Длинный переход читают дольше: около 14 знаков в секунду, но не меньше 7 с.
function armShopAuto(card) {
  clearTimeout(shopAutoTid);
  const chars = card ? (card.title + card.line + card.tool + card.check + card.note).length : 0;
  shopAutoTid = setTimeout(() => {
    if (shopUi.i >= shopJob(part, shopUi.role).mine.length - 2) shopUi.auto = false;
    goShop(shopUi.i + 1);
  }, Math.max(7000, (chars / 14) * 1000));
}

function paintTabs() {
  document.querySelectorAll('#maintabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === tab);
  });
  document.querySelectorAll('#subtabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.sub === sub);
  });
}

function closeSheet() {
  haltShopAuto();
  stopRunAnim();
  stopSim();
  simPlayer = null;
  sheet = null;
  sheetBuilt = null;
  tab = 'part';
  const sheetEl = document.getElementById('sheet');
  if (sheetEl) sheetEl.hidden = true;
  const body = document.getElementById('sheetBody');
  if (body) body.innerHTML = '';
  const partView = document.getElementById('partView');
  if (partView) partView.hidden = false;
  paintTabs();
  paintSub();
}

function setTab(name) {
  const next = name || 'part';
  if (next === 'part') {
    closeSheet();
    render();
    return;
  }
  const sheetOf = { route: 'route', shop: 'shop', run: 'run', gcode: 'gcode', gost: 'gost' };
  openSheet(sheetOf[next] || 'route');
}

function setSub(name) {
  sub = name || 'step';
  subBuilt = null;
  if (tab !== 'part') {
    tab = 'part';
    sheet = null;
    sheetBuilt = null;
    document.getElementById('sheet').hidden = true;
    document.getElementById('sheetBody').innerHTML = '';
    document.getElementById('partView').hidden = false;
  }
  if (sub === 'common') {
    if (!part.overall) part.overall = { len: null, lenDec: 0, tol: null, tech: false };
    entry = { kind: 'overall', index: 0, field: 'len', side: 'left', buf: '', replace: true, mirror: false, turn: null };
    syncBuf();
  } else if (sub === 'step' && entry.kind === 'overall' && part.steps.length) {
    entry = { kind: 'step', index: 0, field: 'd', side: 'left', buf: '', replace: true, mirror: false, turn: null };
    syncBuf();
  }
  paintTabs();
  paintSub();
  render();
}

function paintSteel() {
  const wrap = document.getElementById('steelPanel');
  if (!wrap) return;
  wrap.querySelectorAll('#metalGroups button').forEach((b) => {
    b.classList.toggle('on', b.dataset.group === metalUi.group);
  });
  fillMetalChips(wrap);
  const card = wrap.querySelector('#metalCard');
  if (card) card.innerHTML = renderMetalCardHtml();
  wrap.querySelectorAll('#cutUnits button').forEach((b) => {
    b.classList.toggle('on', b.dataset.unit === (part.settings.sigmaUnit || 'mpa'));
  });
  const sigma = wrap.querySelector('#sigmaIn');
  if (sigma && document.activeElement !== sigma) {
    const cut = resolveCut(part);
    sigma.value = fmtCutIn(sigmaToInput(part.settings.sigma || cut.sigma, part.settings.sigmaUnit || 'mpa'));
  }
  const plan = analyzeTech(part);
  const sum = wrap.querySelector('#steelSum');
  if (sum) sum.textContent = techSummary(plan);
}

function bindSteel(wrap) {
  wrap.querySelector('#metalGroups').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-group]');
    if (!b) return;
    metalUi.group = b.dataset.group;
    paintSteel();
  });
  wrap.querySelector('#cutMetals').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-metal]');
    if (!b) return;
    pickMetal(b.dataset.metal);
  });
  wrap.querySelector('#metalSearch').addEventListener('input', (e) => {
    metalUi.q = e.target.value;
    const exact = findMetal(metalUi.q);
    if (exact && exact.id !== part.settings.metal) {
      pickMetal(exact.id);
      return;
    }
    paintSteel();
  });
  wrap.querySelector('#cutUnits').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-unit]');
    if (!b) return;
    part.settings.sigmaUnit = b.dataset.unit;
    applyCutRefresh();
  });
  wrap.querySelector('#sigmaIn').addEventListener('input', () => {
    const p = parseEntry(wrap.querySelector('#sigmaIn').value);
    if (p.ok && p.n > 0) {
      const mpa = sigmaFromInput(p.n, part.settings.sigmaUnit || 'mpa');
      if (mpa) part.settings.sigma = mpa;
      applyCutRefresh();
    }
  });
  paintSteel();
}

function mountSteel(parent) {
  const wrap = document.createElement('div');
  wrap.id = 'steelPanel';
  wrap.innerHTML =
    '<input id="metalSearch" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Марка: 45, 40Х, 12Х18Н10Т">' +
    '<div class="metals" id="metalGroups">' +
    METAL_GROUPS.map((g) => '<button type="button" data-group="' + g.id + '">' + g.name + '</button>').join('') +
    '</div>' +
    '<div class="metals wrap" id="cutMetals"></div>' +
    '<div class="metalcard" id="metalCard"></div>' +
    '<div class="tools"><label>σв, сопротивление <input id="sigmaIn" inputmode="decimal"></label></div>' +
    '<div class="units" id="cutUnits">' +
    '<button type="button" data-unit="mpa">МПа</button>' +
    '<button type="button" data-unit="kgf">кгс/мм²</button>' +
    '</div>' +
    '<div class="cutread" id="steelSum"></div>';
  parent.appendChild(wrap);
  bindSteel(wrap);
}

function mountNotesPane(parent) {
  const list = document.createElement('div');
  list.id = 'noteList';
  parent.appendChild(list);
  fillNotes();
}

function paintTechModes() {
  const wrap = document.getElementById('techModes');
  if (!wrap) return;
  const cut = resolveCut(part);
  const auto = part.settings.cutMode !== 'manual';
  wrap.querySelectorAll('[data-cut]').forEach((b) => {
    b.classList.toggle('on', b.dataset.cut === (auto ? 'auto' : 'manual'));
  });
  const read = wrap.querySelector('#techCutRead');
  if (read) {
    read.textContent =
      (auto ? 'Авто: ' : 'Вручную: ') +
      cut.name +
      ' — Vc ' +
      cut.vc +
      ' м/мин, t ' +
      smartFmt(cut.doc) +
      ' мм, F ' +
      smartFmt(cut.feedRough) +
      ' / ' +
      smartFmt(cut.feedFinish);
  }
  const ra = wrap.querySelector('#techCutRa');
  if (ra) ra.textContent = raWill(cut) || '';
  const man = wrap.querySelector('#techManual');
  if (man) man.hidden = auto;
  const setIfIdle = (id, val) => {
    const input = wrap.querySelector('#' + id);
    if (!input || document.activeElement === input) return;
    input.value = val;
  };
  setIfIdle('techVc', fmtCutIn(cut.vc));
  setIfIdle('techDoc', fmtCutIn(cut.doc));
  setIfIdle('techFeedR', fmtCutIn(cut.feedRough));
  setIfIdle('techFeedF', fmtCutIn(cut.feedFinish));
  setIfIdle('noseIn', String(part.settings.noseR).replace('.', ','));
}

function mountTechPane(parent) {
  const wrap = document.createElement('div');
  wrap.id = 'techModes';
  wrap.innerHTML =
    '<div class="cutbar">' +
    '<button type="button" data-cut="auto">Авто</button>' +
    '<button type="button" data-cut="manual">Ручной</button>' +
    '</div>' +
    '<div class="cutread" id="techCutRead"></div>' +
    '<div class="cutread" id="techCutRa"></div>' +
    '<div class="tools" id="techManual">' +
    '<label>Vc, м/мин <input id="techVc" inputmode="decimal"></label>' +
    '<label>t, мм <input id="techDoc" inputmode="decimal"></label>' +
    '<label>F черн. <input id="techFeedR" inputmode="decimal"></label>' +
    '<label>F чист. <input id="techFeedF" inputmode="decimal"></label>' +
    '</div>' +
    '<div class="tools"><label>Радиус пластины, мм <input id="noseIn" inputmode="decimal"></label></div>';
  parent.appendChild(wrap);
  wrap.querySelector('.cutbar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cut]');
    if (!b) return;
    part.settings.cutMode = b.dataset.cut;
    applyCutRefresh();
    paintTechModes();
  });
  const bindNum = (id, key, manual) => {
    wrap.querySelector('#' + id).addEventListener('input', () => {
      const p = parseEntry(wrap.querySelector('#' + id).value);
      if (!(p.ok && p.n > 0)) return;
      if (manual) part.settings.cutMode = 'manual';
      part.settings[key] = p.n;
      applyCutRefresh();
      paintTechModes();
    });
  };
  bindNum('techVc', 'vc', true);
  bindNum('techDoc', 'doc', true);
  bindNum('techFeedR', 'feedRough', true);
  bindNum('techFeedF', 'feedFinish', true);
  bindNum('noseIn', 'noseR', false);
  paintTechModes();
}

function mountStockPane(parent) {
  const box = document.createElement('div');
  box.className = 'stockcard';
  box.innerHTML =
    '<div class="stocklab">Заготовка, пруток</div>' +
    '<div class="stockrow">' +
    '<label>Ø, мм<input id="partStockD" inputmode="decimal" autocomplete="off"></label>' +
    '<label>L, мм<input id="partStockL" inputmode="decimal" autocomplete="off"></label>' +
    '<button type="button" data-tech="stockauto">Авто</button>' +
    '</div>' +
    '<div class="stockhint" id="partStockHint"></div>' +
    '<p id="partStockBal"></p>';
  parent.appendChild(box);
  box.querySelector('#partStockD').addEventListener('change', applyStockFromInputs);
  box.querySelector('#partStockL').addEventListener('change', applyStockFromInputs);
  box.querySelector('#partStockD').addEventListener('blur', applyStockFromInputs);
  box.querySelector('#partStockL').addEventListener('blur', applyStockFromInputs);
  box.querySelector('[data-tech="stockauto"]').addEventListener('click', () => {
    part.settings.barD = null;
    part.settings.barL = null;
    if (!part.tech || part.tech.auto) rebuildTech(part);
    last = solve(part);
    save();
    fillStockBox();
    render();
  });
  fillStockBox();
}

function paintSub() {
  const view = document.getElementById('partView');
  const pane = document.getElementById('subpane');
  if (!view || !pane) return;
  const plain = sub !== 'step' && sub !== 'common';
  view.classList.toggle('plain', plain);
  pane.hidden = !plain;
  if (!plain) {
    subBuilt = sub;
    return;
  }
  if (subBuilt === sub && pane.childNodes.length) {
    if (sub === 'notes') fillNotes();
    else if (sub === 'stock') fillStockBox();
    else if (sub === 'steel') paintSteel();
    else if (sub === 'tech') paintTechModes();
    return;
  }
  subBuilt = sub;
  pane.innerHTML = '';
  if (sub === 'notes') mountNotesPane(pane);
  else if (sub === 'steel') mountSteel(pane);
  else if (sub === 'tech') mountTechPane(pane);
  else if (sub === 'stock') mountStockPane(pane);
}

let runUi = { i: 0, u: 0, playing: false, done: false, auto: false };
let runRaf = 0;
let runLastTs = 0;
let runAutoTid = 0;

function currentShopCard() {
  const job = shopJob(part, 'turner');
  const mine = job.mine || [];
  if (!mine.length) return { job, card: null, n: 0, total: 0 };
  const i = Math.max(0, Math.min(runUi.i, mine.length - 1));
  return { job, card: mine[i], n: i + 1, total: mine.length };
}

function runCards() {
  const job = shopJob(part, 'turner');
  return (job && job.mine) || [];
}

function currentRunScene() {
  const cards = runCards();
  if (!cards.length) return null;
  return sceneAtStep(part, cards, runUi.i, runUi.u);
}

function paintRunReadout() {
  const xEl = document.getElementById('runX');
  if (!xEl) return;
  const scene = currentRunScene();
  const tool = scene && scene.tool ? scene.tool : null;
  const idle = !tool || tool.kind === 'idle';
  const x = tool && tool.x != null ? tool.x : 0;
  const z = scene && scene.zRead != null ? scene.zRead : tool && tool.z != null ? tool.z : 0;
  xEl.textContent = idle ? '—' : x.toFixed(3).replace('.', ',');
  document.getElementById('runZ').textContent = idle ? '—' : z.toFixed(3).replace('.', ',');
  const state = document.getElementById('runState');
  const ready = runCards().length > 0;
  if (state) {
    const last = runCards().length > 0 && runUi.i >= runCards().length - 1;
    state.textContent = !ready ? 'НЕТ КОНТУРА' : runUi.playing ? 'РАБОТА' : runUi.done && last ? 'ГОТОВО' : runUi.done ? 'ГОТОВ' : runUi.u > 0 ? 'ПАУЗА' : 'ГОТОВ';
    state.style.color = !ready ? '' : runUi.playing ? '#ff9f0a' : runUi.done ? '#7ddea0' : runUi.u > 0 ? '#ffd60a' : '#7ddea0';
  }
  const replay = document.getElementById('runReplay');
  if (replay) replay.disabled = !ready;
  const bar = document.getElementById('runProgress');
  if (bar) {
    const total = Math.max(1, runCards().length);
    const frac = (runUi.i + (runUi.done ? 1 : runUi.u)) / total;
    bar.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
  }
}

function paintRun() {
  const head = document.getElementById('runHead');
  if (!head) return;
  const { job, card, n, total } = currentShopCard();
  head.textContent =
    'Режим «Точить» · ' +
    (job.metal && job.metal.name ? job.metal.name : 'Сталь') +
    ' · ' +
    (job.machine || '1И611П');
  const count = document.getElementById('runCount');
  if (count) count.textContent = total ? 'Переход ' + n + ' из ' + total : 'Нет переходов';
  document.getElementById('runTitle').textContent = card ? card.title : 'Нет размеров детали';
  document.getElementById('runN').textContent = card && card.n > 0 ? String(card.n) : '—';
  document.getElementById('runS').textContent = card && card.s > 0 ? smartFmt(card.s) : '—';
  document.getElementById('runT').textContent = card && card.t > 0 ? smartFmt(card.t) : '—';
  const line = document.getElementById('runLine');
  if (line) line.textContent = card ? card.line : 'Сначала наберите деталь на вкладке Деталь.';
  const next = document.getElementById('runNext');
  if (next) {
    const cards = runCards();
    const follow = cards[runUi.i + 1];
    next.textContent = follow ? 'Следующий: ' + follow.title : cards.length ? 'Последний переход' : '';
  }
  const back = document.getElementById('runBack');
  const fwd = document.getElementById('runFwd');
  if (back) back.disabled = !total || runUi.i <= 0;
  if (fwd) {
    fwd.disabled = !total || (runUi.i >= total - 1 && !runUi.done);
    fwd.textContent = total && runUi.i >= total - 1 ? 'Готово' : 'Далее';
  }
  paintRunReadout();
  const canvas = document.getElementById('runSimView');
  if (canvas) drawRunScene(canvas, currentRunScene());
}

function stopRunAnim() {
  if (runRaf) cancelAnimationFrame(runRaf);
  runRaf = 0;
  runLastTs = 0;
  runUi.playing = false;
  clearTimeout(runAutoTid);
  runAutoTid = 0;
}

function loopRun(ts) {
  runRaf = 0;
  if (!runUi.playing) {
    paintRun();
    return;
  }
  const dt = runLastTs ? Math.min(48, ts - runLastTs) : 16;
  runLastTs = ts;
  const card = runCards()[runUi.i];
  const dur = actionDuration(card);
  runUi.u = Math.min(1, runUi.u + dt / dur);
  if (runUi.u >= 1) {
    runUi.playing = false;
    runUi.done = true;
    paintRun();
    runAutoTid = setTimeout(() => {
      const total = runCards().length;
      if (runUi.i < total - 1) goRun(runUi.i + 1, true);
      else paintRun();
    }, 700);
    return;
  }
  paintRun();
  runRaf = requestAnimationFrame(loopRun);
}

function startRunAnim() {
  if (!runCards().length) {
    paintRun();
    return;
  }
  if (runUi.done) {
    runUi.u = 0;
    runUi.done = false;
  }
  runUi.playing = true;
  runLastTs = 0;
  if (runRaf) cancelAnimationFrame(runRaf);
  runRaf = requestAnimationFrame(loopRun);
}

function goRun(i, play) {
  stopRunAnim();
  const total = runCards().length;
  runUi.i = Math.max(0, Math.min(Math.max(0, total - 1), i));
  runUi.u = 0;
  runUi.done = false;
  paintRun();
  const body = document.getElementById('sheetBody');
  if (body) body.scrollTop = 0;
  if (play) startRunAnim();
}

function mountRun(parent) {
  stopRunAnim();
  runUi.i = 0;
  runUi.u = 0;
  runUi.done = false;
  runUi.auto = false;
  const wrap = document.createElement('div');
  wrap.id = 'runRoot';
  wrap.innerHTML =
    '<div class="runmeta" id="runHead"></div>' +
    '<div class="runtopline"><span id="runCount"></span><b id="runState">ГОТОВ</b></div>' +
    '<div class="runtitle" id="runTitle"></div>' +
    '<div class="runprogress"><i id="runProgress"></i></div>' +
    '<div id="simBox"><canvas id="runSimView"></canvas></div>' +
    '<div class="dro"><div><span>X, диаметр</span><b id="runX">0,000</b></div><div><span>Z, мм</span><b id="runZ">0,000</b></div></div>' +
    '<div class="runmodes"><div><span>n, об/мин</span><b id="runN">—</b></div><div><span>S, мм/об</span><b id="runS">—</b></div><div><span>t, мм</span><b id="runT">—</b></div></div>' +
    '<div class="runbtns">' +
    '<button type="button" class="goreplay" id="runReplay" data-act="runreplay">Повтор</button>' +
    '</div>' +
    '<div class="runcard"><b>Чек-лист перед рабочим ходом</b>' +
    '<ul class="runcheck">' +
    '<li>Выбрать люфт винта подачей в рабочую сторону и поджать каретку.</li>' +
    (part.settings && part.settings.backCenter ? '<li>Проверить стопорение пиноли задней бабки.</li>' : '') +
    '<li>Включить СОЖ. Сливную стружку ломать отводом резца.</li>' +
    '<li>Намотанную стружку снимать крючком при остановленном шпинделе.</li>' +
    '<li>Проверить биение и соосность индикатором ИЧ-10.</li>' +
    '</ul></div>' +
    '<p class="runnote" id="runLine"></p>' +
    '<div class="runlinks">' +
    '<button type="button" data-tab="shop">Открыть переходы</button>' +
    '<button type="button" data-tab="gcode">Открыть УП</button>' +
    '</div>' +
    '<div class="shopnext" id="runNext"></div>' +
    '<div class="runnav">' +
    '<button type="button" id="runBack" data-act="runprev">Назад</button>' +
    '<button type="button" class="shopgo" id="runFwd" data-act="runnext">Далее</button>' +
    '</div>';
  parent.appendChild(wrap);
  paintRun();
  if (runCards().length) startRunAnim();
  requestAnimationFrame(() => paintRun());
}

function fillNotes() {
  const list = document.getElementById('noteList');
  if (!list) return;
  list.innerHTML = '';
  const extra = gcodeHazards(part);
  const issues = (last.issues || []).concat(extra);
  if (!issues.length) {
    const row = document.createElement('div');
    row.className = 'note info';
    row.textContent = 'Замечаний нет. Размеры сходятся, припуск посчитан.';
    list.appendChild(row);
    return;
  }
  for (const issue of issues) {
    const row = document.createElement('div');
    row.className = 'note ' + issue.level;
    row.textContent = issue.text;
    list.appendChild(row);
  }
}

function fillGcode() {
  const pre = document.getElementById('gcodePre');
  if (!pre) return;
  const note = document.getElementById('gcodeNote');
  try {
    const built = buildGcode(part);
    pre.textContent = built.text || '(нет программы)';
    if (note) {
      note.textContent = built.note || '';
      note.hidden = !built.note;
    }
  } catch (err) {
    pre.textContent = '(не собрал УП)\n(' + (err && err.message ? err.message : String(err)) + ')';
    if (note) {
      note.textContent = 'Программа не собралась. Проверьте размеры.';
      note.hidden = false;
    }
  }
}

function fmtCutIn(n) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  return String(n).replace('.', ',');
}

function applyCutRefresh() {
  const cut = resolveCut(part);
  if (cut.auto) {
    part.settings.doc = cut.doc;
    part.settings.vc = cut.vc;
    part.settings.feedRough = cut.feedRough;
    part.settings.feedFinish = cut.feedFinish;
  }
  last = solve(part);
  save();
  paintCutPanel();
  fillGcode();
  if (document.getElementById('simView') || document.getElementById('runSimView')) resetSim();
  if (document.getElementById('steelPanel')) paintSteel();
  if (document.getElementById('techModes')) paintTechModes();
  renderChrome(last);
}

function escHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function metalsToShow() {
  let list = searchMetals(metalUi.q, metalUi.group);
  const cur = metalById(part.settings.metal);
  if (cur && !list.some((m) => m.id === cur.id)) {
    const same = metalUi.group === 'hot' || cur.group === metalUi.group;
    if (metalUi.q || same) list = [cur, ...list];
  }
  if (list.length > 36) list = list.slice(0, 36);
  return list;
}

function pickMetal(id) {
  const m = metalById(id);
  part.settings.metal = id;
  if (m && m.id !== 'custom') {
    part.settings.sigma = m.sigma;
    part.settings.sigmaUnit = 'mpa';
  }
  applyCutRefresh();
  if (!part.tech || part.tech.auto) {
    rebuildTech(part);
    if (sheet === 'route') paintTech();
    if (sheet === 'gost') {
      rebuildGost();
      paintGostChrome();
      paintGost();
    }
  }
}

function renderMetalCardHtml() {
  const q = metalUi.q;
  const exact = q ? findMetal(q) : null;
  const dec = q && q.length >= 3 && !exact ? decodeMetal(q) : null;
  if (dec && !dec.ok && dec.parsed && dec.parsed.kind && dec.parsed.kind !== 'unknown') {
    return (
      '<div class="mc-h">Расшифровка <span>нет в базе</span></div>' +
      '<div class="mc-d">' +
      escHtml(dec.parsed.text) +
      '</div>' +
      (dec.parsed.chem ? '<div class="mc-c">' + escHtml(dec.parsed.chem) + '</div>' : '') +
      (dec.near && dec.near.length
        ? '<div class="mc-g">Ближе в базе: ' + dec.near.map((m) => escHtml(m.name)).join(', ') + '</div>'
        : '')
    );
  }
  const metal = exact || metalById(part.settings.metal);
  const f = cardFields(metal);
  if (!f) return '<div class="mc-g">Введите марку — состав, σв, твёрдость и как режется</div>';
  const nums = [
    'σв ' + f.sigma + ' МПа',
    f.sigmaT ? 'σт ' + f.sigmaT : '',
    f.hb ? 'HB ' + f.hb : '',
    f.rho ? smartFmt(f.rho) + ' г/см³' : '',
    f.k != null ? 'k ' + smartFmt(f.k) : '',
  ].filter(Boolean);
  return (
    '<div class="mc-h">' +
    escHtml(f.name) +
    (f.gost ? ' <span>ГОСТ ' + escHtml(f.gost) + '</span>' : '') +
    '</div>' +
    '<div class="mc-g">' +
    escHtml(f.group) +
    (f.state ? ' · ' + escHtml(f.state) : '') +
    '</div>' +
    (f.decode ? '<div class="mc-d">' + escHtml(f.decode) + '</div>' : '') +
    (f.chem ? '<div class="mc-c">' + escHtml(f.chem) + '</div>' : '') +
    '<div class="mc-n">' +
    nums.map((n) => '<span>' + escHtml(n) + '</span>').join('') +
    '</div>' +
    (f.use ? '<div class="mc-u">' + escHtml(f.use) + '</div>' : '') +
    (f.shop ? '<div class="mc-s">' + escHtml(f.shop) + '</div>' : '') +
    (f.analog ? '<div class="mc-a">Аналог ' + escHtml(f.analog) + '</div>' : '')
  );
}

function fillMetalChips(wrap) {
  const box = wrap.querySelector('#cutMetals');
  if (!box) return;
  const list = metalsToShow();
  const ids = list.map((m) => m.id).join(',') + '|' + (part.settings.metal || '');
  if (box.dataset.ids !== ids) {
    box.dataset.ids = ids;
    box.innerHTML = list
      .map((m) => '<button type="button" data-metal="' + m.id + '">' + escHtml(m.mark) + '</button>')
      .join('');
  }
  box.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('on', b.dataset.metal === (part.settings.metal || 'st45'));
  });
}

function paintCutPanel() {
  const wrap = document.getElementById('cutPanel');
  if (!wrap) return;
  const st = part.settings;
  const cut = resolveCut(part);
  const auto = st.cutMode !== 'manual';
  wrap.querySelectorAll('#cutModeBar button').forEach((b) => {
    b.classList.toggle('on', b.dataset.cut === (auto ? 'auto' : 'manual'));
  });
  wrap.querySelectorAll('#metalGroups button').forEach((b) => {
    b.classList.toggle('on', b.dataset.group === metalUi.group);
  });
  fillMetalChips(wrap);
  const card = wrap.querySelector('#metalCard');
  if (card) card.innerHTML = renderMetalCardHtml();
  wrap.querySelectorAll('#cutUnits button').forEach((b) => {
    b.classList.toggle('on', b.dataset.unit === (st.sigmaUnit || 'mpa'));
  });
  const setIfIdle = (id, val) => {
    const input = wrap.querySelector('#' + id);
    if (!input || document.activeElement === input) return;
    input.value = val;
  };
  setIfIdle('sigmaIn', fmtCutIn(sigmaToInput(st.sigma || cut.sigma, st.sigmaUnit || 'mpa')));
  setIfIdle('vcIn', fmtCutIn(cut.vc));
  setIfIdle('cutDocIn', fmtCutIn(cut.doc));
  setIfIdle('feedRIn', fmtCutIn(cut.feedRough));
  setIfIdle('feedFIn', fmtCutIn(cut.feedFinish));
  const read = wrap.querySelector('#cutRead');
  if (read) {
    read.textContent =
      (auto ? (cut.flex && cut.flex.derated ? 'Режим с учётом вылета: ' : 'По таблице резания: ') : 'Вручную: ') +
      cut.name +
      ' — Vc ' +
      cut.vc +
      ' м/мин, t ' +
      smartFmt(cut.doc) +
      ' мм, F ' +
      smartFmt(cut.feedRough) +
      ' / ' +
      smartFmt(cut.feedFinish);
  }
  const raEl = wrap.querySelector('#cutRa');
  if (raEl) {
    const line = raWill(cut);
    raEl.hidden = !line;
    raEl.textContent = line;
    raEl.classList.toggle('hint', !!(cut.ra > 1.6 && cut.ra <= 3.2));
    raEl.classList.toggle('bad', !!(cut.ra > 3.2));
  }
  const fx = wrap.querySelector('#cutFlex');
  if (fx) {
    const notes = cut.flex && cut.flex.ok ? cut.flex.notes : '';
    fx.hidden = !notes;
    fx.textContent = notes;
    fx.classList.toggle('hint', !!(cut.flex && (cut.flex.level === 'mid' || cut.flex.derated)));
    fx.classList.toggle('bad', !!(cut.flex && cut.flex.level === 'high'));
  }
  const man = wrap.querySelector('#cutManual');
  if (man) man.hidden = auto;
}

function mountCutPanel(parent) {
  const wrap = document.createElement('div');
  wrap.id = 'cutPanel';
  wrap.innerHTML =
    '<div class="cutbar" id="cutModeBar">' +
    '<button type="button" data-cut="auto">Авто</button>' +
    '<button type="button" data-cut="manual">Ручной</button>' +
    '</div>' +
    '<input id="metalSearch" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Марка: 45, 40Х, 12Х18Н10Т">' +
    '<div class="metals" id="metalGroups">' +
    METAL_GROUPS.map((g) => '<button type="button" data-group="' + g.id + '">' + g.name + '</button>').join('') +
    '</div>' +
    '<div class="metals wrap" id="cutMetals"></div>' +
    '<div class="metalcard" id="metalCard"></div>' +
    '<div class="tools">' +
    '<label>σв, сопротивление <input id="sigmaIn" inputmode="decimal"></label>' +
    '</div>' +
    '<div class="units" id="cutUnits">' +
    '<button type="button" data-unit="mpa">МПа</button>' +
    '<button type="button" data-unit="kgf">кгс/мм²</button>' +
    '</div>' +
    '<div class="cutread" id="cutRead"></div>' +
    '<div class="cutread" id="cutRa" hidden></div>' +
    '<div class="cutread" id="cutFlex" hidden></div>' +
    '<div class="tools" id="cutManual">' +
    '<label>Vc, м/мин <input id="vcIn" inputmode="decimal"></label>' +
    '<label>t, мм <input id="cutDocIn" inputmode="decimal"></label>' +
    '<label>F черн. <input id="feedRIn" inputmode="decimal"></label>' +
    '<label>F чист. <input id="feedFIn" inputmode="decimal"></label>' +
    '</div>';
  parent.appendChild(wrap);
  wrap.querySelector('#cutModeBar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cut]');
    if (!b) return;
    part.settings.cutMode = b.dataset.cut;
    applyCutRefresh();
  });
  wrap.querySelector('#metalGroups').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-group]');
    if (!b) return;
    metalUi.group = b.dataset.group;
    paintCutPanel();
  });
  wrap.querySelector('#cutMetals').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-metal]');
    if (!b) return;
    pickMetal(b.dataset.metal);
  });
  const search = wrap.querySelector('#metalSearch');
  search.addEventListener('input', () => {
    metalUi.q = search.value;
    const exact = findMetal(search.value);
    if (exact && exact.id !== part.settings.metal) {
      pickMetal(exact.id);
      return;
    }
    paintCutPanel();
  });
  wrap.querySelector('#cutUnits').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-unit]');
    if (!b) return;
    part.settings.sigmaUnit = b.dataset.unit;
    applyCutRefresh();
  });
  wrap.querySelector('#sigmaIn').addEventListener('input', () => {
    const p = parseEntry(wrap.querySelector('#sigmaIn').value);
    if (p.ok && p.n > 0) {
      const mpa = sigmaFromInput(p.n, part.settings.sigmaUnit || 'mpa');
      if (mpa) part.settings.sigma = mpa;
      applyCutRefresh();
    }
  });
  const bindNum = (id, key) => {
    const input = wrap.querySelector('#' + id);
    if (!input) return;
    input.addEventListener('input', () => {
      const p = parseEntry(input.value);
      if (p.ok && p.n > 0) {
        part.settings.cutMode = 'manual';
        part.settings[key] = p.n;
        applyCutRefresh();
      }
    });
  };
  bindNum('vcIn', 'vc');
  bindNum('cutDocIn', 'doc');
  bindNum('feedRIn', 'feedRough');
  bindNum('feedFIn', 'feedFinish');
  paintCutPanel();
}

function techMetal() {
  return metalById(part.settings && part.settings.metal) || metalById('st45');
}

function touchTech() {
  ensureTech(part);
  part.tech.auto = false;
  save();
}

function stockInputs() {
  const pairs = [
    [document.getElementById('stockD'), document.getElementById('stockL')],
    [document.getElementById('partStockD'), document.getElementById('partStockL')],
  ];
  return pairs.filter((pair) => pair[0] && pair[1]);
}

function fillStockBox() {
  const pairs = stockInputs();
  const hint = document.getElementById('stockHint') || document.getElementById('partStockHint');
  if (!pairs.length) return;
  const plan = analyzeTech(part);
  const bar = plan.bar || resolveBar(part, plan.geom, plan.allow);
  const focused = document.activeElement;
  for (const [dIn, lIn] of pairs) {
    if (focused !== dIn) dIn.value = bar.d > 0 ? String(bar.d).replace('.', ',') : '';
    if (focused !== lIn) lIn.value = bar.len > 0 ? String(bar.len).replace('.', ',') : '';
  }
  const hints = [document.getElementById('stockHint'), document.getElementById('partStockHint')].filter(Boolean);
  if (hints.length) {
    const bits = [];
    if (bar.autoD || bar.autoL) {
      bits.push(
        'Авто под деталь: Ø' +
          smartFmt(bar.sug && bar.sug.d) +
          ' × ' +
          smartFmt(bar.sug && bar.sug.len) +
          '. Если пруток другой — впиши свой, маршрут и навигатор пересчитают.'
      );
    } else {
      bits.push('Считаем с этого прутка: съём, зажим, черновая.');
    }
    if (bar.issues && bar.issues.length) bits.push(bar.issues.join(' '));
    const text = bits.join(' ');
    const cls = 'stockhint' + (bar.issues && bar.issues.length ? ' bad' : '');
    for (const el of hints) {
      el.textContent = text;
      el.className = cls;
    }
  }
  const bal = document.getElementById('partStockBal');
  if (bal) {
    const job = shopJob(part);
    const b = job.bar || {};
    bal.textContent =
      b.budget > 0
        ? 'Баланс длины: ' +
          smartFmt(b.len) +
          ' = ' +
          smartFmt(b.faceT) +
          ' торец + ' +
          smartFmt(b.stub) +
          ' зажим + ' +
          (b.centerFace > 0.05 ? smartFmt(b.centerFace) + ' бурт + ' : '') +
          smartFmt(b.partL) +
          ' деталь.'
        : 'Длину прутка программа возьмёт от детали, зажима и бурта у центра.';
  }
}

function applyStockFromInputs(ev) {
  const src = ev && ev.target;
  const partSide = src && (src.id === 'partStockD' || src.id === 'partStockL');
  const dIn = document.getElementById(partSide ? 'partStockD' : 'stockD') || document.getElementById('partStockD');
  const lIn = document.getElementById(partSide ? 'partStockL' : 'stockL') || document.getElementById('partStockL');
  if (!dIn || !lIn) return;
  const pd = parseEntry(dIn.value);
  const pl = parseEntry(lIn.value);
  part.settings.barD = pd.ok && pd.n > 0 ? pd.n : null;
  part.settings.barL = pl.ok && pl.n > 0 ? pl.n : null;
  if (!part.tech || part.tech.auto) rebuildTech(part);
  last = solve(part);
  save();
  paintTech();
  fillStockBox();
  render();
}

function loadExampleShaft() {
  if (part.steps.length && !confirm('Набрать вал с чертежа 130 мм? Текущая деталь пропадёт.')) return;
  part = exampleShaft130();
  rebuildTech(part);
  undo = [];
  typed = false;
  entry = {
    kind: 'step',
    index: 0,
    field: 'd',
    side: 'left',
    buf: '',
    replace: true,
    mirror: false,
    turn: null,
  };
  last = solve(part);
  save();
  render();
}

function paintTech() {
  const root = document.getElementById('techRoot');
  if (!root) return;
  const tech = ensureTech(part);
  const ops = tech.ops;
  const busy = document.activeElement && root.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
  if (busy) return;
  fillStockBox();
  const plan = analyzeTech(part);
  const sum = root.querySelector('#techSum');
  if (sum) {
    const warp = plan.warp && plan.warp.level;
    sum.className = 'cutread' + (warp === 'high' ? ' bad' : warp === 'mid' ? ' hint' : '');
    const bar = plan.bar;
    const barTxt =
      bar && bar.d
        ? ' · пруток Ø' + smartFmt(bar.d) + (bar.len ? '×' + smartFmt(bar.len) : '')
        : '';
    sum.textContent =
      techSummary(plan) +
      barTxt +
      ' · ' +
      ops.length +
      ' опер. · 005…' +
      (ops.length ? fmtOpNo(ops.length - 1) : '005');
  }
  const list = root.querySelector('#techList');
  if (!list) return;
  let html = '';
  const kinds = OP_KINDS.map(
    (k) => '<button type="button" data-tech="addkind" data-kind="' + k.id + '">' + k.name + '</button>'
  ).join('');
  const gap = (at) => {
    const open = techUi.insertAt === at;
    return (
      '<div class="opgap">' +
      '<button type="button" data-tech="gap" data-i="' +
      at +
      '">+ операция</button>' +
      '<button type="button" class="heatbtn" data-tech="heat" data-i="' +
      at +
      '">+ термичка</button>' +
      '</div>' +
      (open ? '<div class="opkinds" data-at="' + at + '">' + kinds + '</div>' : '')
    );
  };
  html += gap(0);
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const open = techUi.openId === op.id;
    html +=
      '<div class="opcard' +
      (open ? ' open' : '') +
      (op.kind === 'heat' ? ' heat' : '') +
      '" data-i="' +
      i +
      '" data-id="' +
      op.id +
      '">' +
      '<div class="oph">' +
      '<button type="button" class="ophead" data-tech="open" data-id="' +
      op.id +
      '"><span class="opno">' +
      fmtOpNo(i) +
      '</span><span class="optitle">' +
      escHtml(op.title || '') +
      '</span></button>' +
      '<span class="opshop">' +
      escHtml(op.shop || '') +
      '</span>' +
      '</div>';
    if (!open) {
      html += '<div class="opprev">' + escHtml(op.text || '') + '</div>';
    } else {
      html +=
        '<div class="tools opedit">' +
        '<label>Название <input data-f="title" value="' +
        escHtml(op.title || '') +
        '"></label>' +
        '<label>Цех <input data-f="shop" value="' +
        escHtml(op.shop || '') +
        '"></label>' +
        '</div>';
      if (op.kind === 'heat') {
        html +=
          '<div class="opkinds heatkinds">' +
          HEAT_KINDS.map(
            (h) =>
              '<button type="button" data-tech="heathow" data-i="' +
              i +
              '" data-heat="' +
              h.id +
              '"' +
              (op.heat === h.id ? ' class="on"' : '') +
              '>' +
              h.name +
              '</button>'
          ).join('') +
          '</div>';
      }
      html += '<textarea data-f="text" rows="4">' + escHtml(op.text || '') + '</textarea>';
    }
    html +=
      whyHtml(opWhy(ops, i, plan), 'операция ' + fmtOpNo(i)) +
      '<div class="opbtns">' +
      '<button type="button" data-tech="up" data-i="' +
      i +
      '">↑</button>' +
      '<button type="button" data-tech="down" data-i="' +
      i +
      '">↓</button>' +
      '<button type="button" class="danger" data-tech="del" data-i="' +
      i +
      '">убрать</button>' +
      '</div></div>';
    html += gap(i + 1);
  }
  list.innerHTML = html;
}

function insertTechAt(index, kind) {
  touchTech();
  const metal = techMetal();
  const op = kind === 'heat' ? makeHeatOp(part, metal, defaultHeatKind(metal) || 'improve') : newOp(part, kind);
  if (kind === 'turn') {
    op.title = 'Токарная';
    op.text = 'Точить.';
  }
  part.tech.ops = insertOp(part.tech.ops, index, op);
  techUi.insertAt = null;
  techUi.openId = op.id;
  paintTech();
  save();
}

function mountTech(parent) {
  if (!part.tech || part.tech.auto || !part.tech.ops || !part.tech.ops.length) rebuildTech(part);
  else ensureTech(part);
  techUi.insertAt = null;
  const wrap = document.createElement('div');
  wrap.id = 'techRoot';
  wrap.innerHTML =
    '<div class="techbar">' +
    '<button type="button" class="go" data-tech="shop">Точить</button>' +
    '<button type="button" data-tech="build">Собрать по детали</button>' +
    '<button type="button" data-tech="example">Пример вала</button>' +
    '<button type="button" data-act="gost">Чертёж ГОСТ</button>' +
    '</div>' +
    '<div class="stockbox">' +
    '<div class="stocklab">Заготовка, пруток</div>' +
    '<div class="stockrow">' +
    '<label>Ø, мм<input id="stockD" inputmode="decimal" autocomplete="off"></label>' +
    '<label>L, мм<input id="stockL" inputmode="decimal" autocomplete="off"></label>' +
    '<button type="button" data-tech="stockauto">Авто</button>' +
    '</div>' +
    '<div class="stockhint" id="stockHint"></div>' +
    '</div>' +
    '<div class="cutread" id="techSum"></div>' +
    '<div id="techList"></div>';
  parent.appendChild(wrap);
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tech]');
    if (!b) return;
    const act = b.dataset.tech;
    const i = Number(b.dataset.i);
    if (act === 'shop') {
      shopUi.i = 0;
      setTab('run');
      return;
    }
    if (act === 'example') {
      loadExampleShaft();
      return;
    }
    if (act === 'stockauto') {
      part.settings.barD = null;
      part.settings.barL = null;
      if (!part.tech || part.tech.auto) rebuildTech(part);
      last = solve(part);
      save();
      paintTech();
      return;
    }
    if (act === 'build') {
      if (part.tech && part.tech.ops.length && !part.tech.auto && !confirm('Собрать маршрут заново? Правки пропадут.')) return;
      rebuildTech(part);
      techUi.openId = null;
      techUi.insertAt = null;
      paintTech();
      save();
      return;
    }
    if (act === 'gap') {
      techUi.insertAt = techUi.insertAt === i ? null : i;
      paintTech();
      return;
    }
    if (act === 'heat') {
      insertTechAt(i, 'heat');
      return;
    }
    if (act === 'addkind') {
      const at = techUi.insertAt == null ? part.tech.ops.length : techUi.insertAt;
      insertTechAt(at, b.dataset.kind);
      return;
    }
    if (act === 'open') {
      techUi.openId = techUi.openId === b.dataset.id ? null : b.dataset.id;
      paintTech();
      return;
    }
    if (act === 'up') {
      touchTech();
      part.tech.ops = moveOp(part.tech.ops, i, -1);
      paintTech();
      return;
    }
    if (act === 'down') {
      touchTech();
      part.tech.ops = moveOp(part.tech.ops, i, 1);
      paintTech();
      return;
    }
    if (act === 'del') {
      touchTech();
      part.tech.ops = removeOp(part.tech.ops, i);
      techUi.openId = null;
      paintTech();
      return;
    }
    if (act === 'heathow') {
      touchTech();
      const op = part.tech.ops[i];
      if (op) applyHeatKind(op, techMetal(), b.dataset.heat, part);
      paintTech();
      return;
    }
  });
  wrap.querySelector('#stockD').addEventListener('change', applyStockFromInputs);
  wrap.querySelector('#stockL').addEventListener('change', applyStockFromInputs);
  wrap.querySelector('#stockD').addEventListener('blur', applyStockFromInputs);
  wrap.querySelector('#stockL').addEventListener('blur', applyStockFromInputs);
  wrap.addEventListener('input', (e) => {
    const field = e.target.dataset && e.target.dataset.f;
    if (!field) return;
    const card = e.target.closest('.opcard');
    if (!card) return;
    const op = part.tech.ops[Number(card.dataset.i)];
    if (!op) return;
    touchTech();
    if (field === 'text') {
      op.text = e.target.value;
      op.textAuto = false;
    } else {
      op[field] = e.target.value;
    }
  });
  paintTech();
}

function loadShopRole() {
  try {
    const r = localStorage.getItem(SHOP_ROLE_KEY);
    if (r && SHOP_ROLES.some((x) => x.id === r)) return r;
  } catch (e) {
    /* ignore */
  }
  return 'all';
}

function saveShopRole(id) {
  shopUi.role = id;
  try {
    localStorage.setItem(SHOP_ROLE_KEY, id);
  } catch (e) {
    /* ignore */
  }
}

function shopModeHtml(card) {
  const cells = [];
  if (card.n > 0) {
    cells.push({
      k: 'n, об/мин',
      v: smartFmt(card.n),
      sub: card.maxed ? (card.n >= 2000 ? 'предел станка' : 'предел изношенного станка') : '',
    });
  }
  if (card.kind === 'thread') cells.push({ k: 'шаг, мм', v: smartFmt(card.pitch), sub: 'ходовой винт' });
  else if (card.s > 0) {
    const feeds = [];
    for (const cut of card.cuts || []) if (cut.s > 0 && !feeds.includes(cut.s)) feeds.push(cut.s);
    const mixed = feeds.length > 1;
    cells.push({
      k: 'S, мм/об',
      v: mixed ? feeds.map((s) => smartFmt(s)).join(' / ') : smartFmt(card.s),
      sub: card.manual ? 'вручную' : card.axis === 'x' ? 'поперечная' : mixed ? 'получистовой / чистовой' : 'продольная',
    });
  }
  if (card.t > 0) {
    const face = card.kind === 'face' || card.kind === 'length';
    const tShow = card.phase === 'rough' && card.cuts.length ? card.cuts[0].t : card.t;
    const mixedFinish = card.phase === 'finish' && card.cuts.length > 1;
    const tSub = face ? 'с торца' : mixedFinish ? 'по таблице проходов' : 'на сторону';
    cells.push({ k: 't, мм', v: smartFmt(tShow), sub: tSub });
  }
  if (card.passes > 0 && card.t + card.pitch > 0) cells.push({ k: 'i', v: String(card.passes), sub: 'проходов' });
  if (!cells.length) return '';
  return (
    '<div class="shopbox" style="grid-template-columns:repeat(' +
    cells.length +
    ',1fr)">' +
    cells
      .map((c) => '<div><span>' + escHtml(c.k) + '</span><b>' + escHtml(c.v) + '</b><i>' + escHtml(c.sub || '') + '</i></div>')
      .join('') +
    '</div>'
  );
}

function shopCutsHtml(card) {
  if (!card.cuts.length) return '';
  return (
    '<table class="shopcuts"><thead><tr><th>Проход</th><th>Ø до</th><th>Ø после</th><th>t, мм</th><th>S, мм/об</th></tr></thead><tbody>' +
    card.cuts
      .map((c, i) => '<tr><td>' + [i + 1, smartFmt(c.from), smartFmt(c.to), smartFmt(c.t), smartFmt(c.s)].map((x) => escHtml(String(x))).join('</td><td>') + '</td></tr>')
      .join('') +
    '</tbody></table>'
  );
}

// <details> сам открывается и доступен с клавиатуры; содержимое не зависит от перерисовки.
function whyHtml(list, about) {
  if (!list || !list.length) return '';
  return (
    '<details class="why"><summary aria-label="Почему так: ' +
    escHtml(about) +
    '">Почему так?</summary><div>' +
    list.map((t) => '<p>' + escHtml(t) + '</p>').join('') +
    '</div></details>'
  );
}

function shopCardHtml(card, num, total) {
  const why = card.why || {};
  const row = (k, v, w) => (v ? '<dt>' + k + '</dt><dd>' + escHtml(v.replace(/-(?=[IV\d])/g, '\u2011')) + whyHtml(w, k) + '</dd>' : '');
  return (
    '<article class="shopstep" id="' +
    card.id +
    '">' +
    '<div class="shopop"><span>Оп. ' +
    escHtml(card.op) +
    ' ' +
    escHtml(card.opTitle) +
    '</span><span>Переход ' +
    num +
    ' из ' +
    total +
    '</span></div>' +
    '<h2 class="shoptitle">' +
    escHtml(card.title) +
    '</h2>' +
    (card.size ? '<div class="shopsize">' + escHtml(card.size) + '</div>' : '') +
    (card.warn ? '<div class="shopwarn">' + escHtml(card.warn) + '</div>' : '') +
    '<div class="shopline">' +
    escHtml(card.line) +
    '</div>' +
    whyHtml(why.do, 'переход') +
    shopModeHtml(card) +
    shopCutsHtml(card) +
    whyHtml(why.mode, 'режим') +
    '<dl class="shopdata">' +
    row('Оснастка', card.tool, why.tool) +
    row('Контроль', card.check, why.check) +
    row('Указание', card.note) +
    (card.role === 'turner' ? row('Время', fmtShopTime(card.min), why.time) : '') +
    '</dl></article>'
  );
}

function paintShop() {
  const root = document.getElementById('shopRoot');
  if (!root) return;
  const job = shopJob(part, shopUi.role);
  const mine = job.mine;
  if (!job.cards.length) {
    root.innerHTML = '<div class="shopempty">Нет размеров детали. Ввести диаметры и длины ступеней.</div>';
    return;
  }
  shopUi.i = Math.max(0, Math.min(shopUi.i, mine.length - 1));
  const card = mine[shopUi.i];
  const bar = job.bar;
  const t = job.time;
  const last = shopUi.i >= mine.length - 1;
  const head = [
    job.drawing.code || job.drawing.name || 'Вал',
    job.metal && job.metal.name ? job.metal.name : '',
    bar.d > 0 ? 'пруток Ø' + smartFmt(bar.d) + (bar.len > 0 ? '×' + smartFmt(bar.len) : '') : '',
    job.machine,
  ].filter(Boolean);
  root.innerHTML =
    '<div class="shophead">' +
    '<div class="shopkicker">' +
    escHtml(head.join(' · ')) +
    '</div>' +
    '<div class="shoprow"><label>Профессия <select id="shopRole">' +
    SHOP_ROLES.map((r) => '<option value="' + r.id + '"' + (r.id === shopUi.role ? ' selected' : '') + '>' + escHtml(r.name) + '</option>').join('') +
    '</select></label>' +
    (shopUi.role === 'turner' || shopUi.role === 'all'
      ? '<div class="shopclock"><b>' +
        escHtml(fmtShopTime(t.lathe)) +
        '</b><span>токарная норма<br>осн. ' +
        escHtml(fmtShopTime(t.cut)) +
        ' · всп. ' +
        escHtml(fmtShopTime(t.aux)) +
        '<br>термичка и правка отдельно' +
        '</span></div>'
      : '') +
    '</div>' +
    (shopUi.role === 'turner' || shopUi.role === 'all'
      ? '<div class="shopbudget">Режимы для изношенного 1И611П: рабочие обороты ниже паспорта 2000.</div>'
      : '') +
    (job.bar && job.bar.budget > 0
      ? '<div class="shopbudget">Баланс длины: ' +
        escHtml(smartFmt(job.bar.len)) +
        ' = ' +
        escHtml(smartFmt(job.bar.faceT)) +
        ' торец + ' +
        escHtml(smartFmt(job.bar.stub)) +
        ' зажим + ' +
        (job.bar.centerFace > 0.05 ? escHtml(smartFmt(job.bar.centerFace)) + ' бурт + ' : '') +
        escHtml(smartFmt(job.bar.partL)) +
        ' деталь</div>'
      : '') +
    '<div class="shoproute">' +
    escHtml(
      (job.cards || [])
        .filter((c, i, arr) => arr.findIndex((x) => x.op === c.op) === i)
        .map((c) => c.op + ' ' + (c.opTitle || ''))
        .join(' → ')
    ) +
    '</div></div>' +
    (card
      ? shopCardHtml(card, shopUi.i + 1, mine.length)
      : '<div class="shopempty">В маршруте этой детали нет операций для выбранной профессии.</div>') +
    '<div class="shopnav">' +
    (card && card.next ? '<div class="shopnext">Следующий: ' + escHtml(card.next) + '</div>' : '') +
    '<button type="button" data-shop="back"' +
    (shopUi.i <= 0 ? ' disabled' : '') +
    '>Назад</button>' +
    '<button type="button" class="shopgo" data-shop="next">' +
    (last ? 'Завершить' : 'Далее') +
    '</button>' +
    '<button type="button" data-shop="auto"' +
    (shopUi.auto ? ' class="on"' : '') +
    (last ? ' disabled' : '') +
    '>' +
    (shopUi.auto ? 'Стоп' : 'Авто') +
    '</button>' +
    '</div>';
  if (shopUi.auto) armShopAuto(card);
}

function goShop(i) {
  shopUi.i = i;
  paintShop();
  document.getElementById('sheetBody').scrollTop = 0;
}

function mountShop(parent) {
  shopUi.role = loadShopRole();
  shopUi.i = 0;
  haltShopAuto();
  const wrap = document.createElement('div');
  wrap.id = 'shopRoot';
  parent.appendChild(wrap);
  wrap.addEventListener('change', (e) => {
    if (e.target.id !== 'shopRole') return;
    saveShopRole(e.target.value);
    haltShopAuto();
    goShop(0);
  });
  wrap.addEventListener(
    'toggle',
    (e) => {
      const el = e.target;
      if (!el.open) return;
      const room = document.getElementById('sheetBody').clientHeight - wrap.querySelector('.shopnav').offsetHeight;
      el.scrollIntoView({ block: el.offsetHeight > room ? 'start' : 'nearest', behavior: 'smooth' });
    },
    true
  );
  wrap.addEventListener('click', (e) => {
    if (shopUi.auto && e.target.closest('.why')) {
      haltShopAuto();
      const auto = wrap.querySelector('[data-shop="auto"]');
      auto.textContent = 'Авто';
      auto.classList.remove('on');
    }
    const b = e.target.closest('button[data-shop]');
    if (!b) return;
    const act = b.dataset.shop;
    if (act === 'auto') {
      const on = !shopUi.auto;
      haltShopAuto();
      shopUi.auto = on;
      paintShop();
      return;
    }
    haltShopAuto();
    if (act === 'back') goShop(shopUi.i - 1);
    else if (shopUi.i >= shopJob(part, shopUi.role).mine.length - 1) closeSheet();
    else goShop(shopUi.i + 1);
  });
  paintShop();
}

function rebuildGost() {
  if (!part.drawing) part.drawing = { name: 'Вал', code: '', format: 'A4' };
  if (gostUi.format) part.drawing.format = gostUi.format;
  else gostUi.format = part.drawing.format || 'A4';
  gostSet = buildGostSet(part, { format: gostUi.format });
  if (gostUi.page >= gostSet.pages.length) gostUi.page = Math.max(0, gostSet.pages.length - 1);
}

function paintGost() {
  const canvas = document.getElementById('gostView');
  if (!canvas || !gostSet) return;
  const wrap = canvas.parentElement;
  const cssW = Math.max(280, (wrap && wrap.clientWidth) || document.getElementById('sheetBody').clientWidth || 320);
  const dpr = window.devicePixelRatio || 1;
  drawGostPage(canvas, gostSet, gostUi.page, { preview: true, dpr, cssW });
}

function paintGostChrome() {
  if (!gostSet) return;
  const pipe = document.getElementById('gostPipe');
  if (pipe) {
    pipe.innerHTML = gostSet.pipeline
      .map((s) => '<span class="gop"><b>' + escHtml(s.title) + '</b>' + escHtml(s.done) + '</span>')
      .join('');
  }
  const pages = document.getElementById('gostPages');
  if (pages) {
    pages.innerHTML = gostSet.pages
      .map((pg, i) => {
        return (
          '<button type="button" data-act="gostpage" data-page="' +
          i +
          '"' +
          (i === gostUi.page ? ' class="on"' : '') +
          '>' +
          escHtml(pg.chip) +
          '</button>'
        );
      })
      .join('');
  }
  const cap = document.getElementById('gostCap');
  const pg = gostSet.pages[gostUi.page];
  if (cap && pg) {
    cap.textContent =
      (pg.subtitle || '') +
      (pg.title && pg.kind === 'op' ? ' · ' + pg.title : '') +
      ' · ' +
      gostSet.material +
      ' · М ' +
      fmtScale(gostSet.scale) +
      ' · ' +
      (gostSet.paper.format === 'A3' ? 'А3' : 'А4');
  }
  document.querySelectorAll('[data-act="gostfmt"]').forEach((b) => {
    b.classList.toggle('on', b.dataset.format === gostUi.format);
  });
  const notes = document.getElementById('gostNotes');
  if (notes && pg) {
    notes.innerHTML = (pg.notes || [])
      .map((n, i) => '<div class="gostn">' + (i + 1) + '. ' + escHtml(n) + '</div>')
      .join('');
  }
}

function mountGost(parent) {
  rebuildGost();
  const hint = document.createElement('div');
  hint.className = 'gosthint';
  hint.textContent =
    'Как в Компас — от формата до эскизов операций. Виды, размеры и картинки собраны сами. PNG — лист А4. Итоговый чертёж на бумаге рисуете вы.';
  parent.appendChild(hint);
  const pipe = document.createElement('div');
  pipe.className = 'gostpipe';
  pipe.id = 'gostPipe';
  parent.appendChild(pipe);
  const meta = document.createElement('div');
  meta.className = 'tools gostmeta';
  meta.innerHTML =
    '<label>Наименование <input id="gostName"></label>' +
    '<label>Обозначение <input id="gostCode"></label>';
  parent.appendChild(meta);
  const fmt = document.createElement('div');
  fmt.className = 'cutbar';
  fmt.innerHTML =
    '<button type="button" data-act="gostfmt" data-format="A4">А4</button>' +
    '<button type="button" data-act="gostfmt" data-format="A3">А3</button>';
  parent.appendChild(fmt);
  const pages = document.createElement('div');
  pages.className = 'gostpages';
  pages.id = 'gostPages';
  parent.appendChild(pages);
  const box = document.createElement('div');
  box.id = 'gostBox';
  const canvas = document.createElement('canvas');
  canvas.id = 'gostView';
  box.appendChild(canvas);
  parent.appendChild(box);
  const cap = document.createElement('div');
  cap.className = 'gostcap';
  cap.id = 'gostCap';
  parent.appendChild(cap);
  const notes = document.createElement('div');
  notes.className = 'gostnotes';
  notes.id = 'gostNotes';
  parent.appendChild(notes);
  const nameIn = meta.querySelector('#gostName');
  const codeIn = meta.querySelector('#gostCode');
  nameIn.value = (part.drawing && part.drawing.name) || 'Вал';
  codeIn.value = (part.drawing && part.drawing.code) || '';
  const bind = (input, key) => {
    input.addEventListener('input', () => {
      if (!part.drawing) part.drawing = { name: 'Вал', code: '', format: 'A4' };
      part.drawing[key] = input.value;
      rebuildGost();
      paintGostChrome();
      paintGost();
      save();
    });
  };
  bind(nameIn, 'name');
  bind(codeIn, 'code');
  paintGostChrome();
  requestAnimationFrame(() => paintGost());
}

async function saveGostPng() {
  if (!gostSet) rebuildGost();
  if (!gostSet || !gostSet.pages.length) return;
  const page = gostSet.pages[gostUi.page];
  const off = document.createElement('canvas');
  drawGostPage(off, gostSet, gostUi.page, { pxmm: 8, dpr: 1, cssW: gostSet.paper.w * 8 });
  const blob = await new Promise((res) => off.toBlob(res, 'image/png'));
  if (!blob) return;
  const name = gostFileName(gostSet, page);
  const btn = document.getElementById('sheetAction');
  try {
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      if (btn) btn.textContent = 'Отправлено';
      setTimeout(() => {
        if (sheet === 'gost') btn.textContent = 'PNG';
      }, 1200);
      return;
    }
  } catch (err) {}
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  if (btn) {
    btn.textContent = 'Скачан';
    setTimeout(() => {
      if (sheet === 'gost') btn.textContent = 'PNG';
    }, 1200);
  }
}

function showSheet() {
  if (!sheet) return;
  const partView = document.getElementById('partView');
  if (partView) partView.hidden = true;
  const el = document.getElementById('sheet');
  el.hidden = false;
  paintTabs();
  document.getElementById('sheetTitle').textContent =
    sheet === 'route'
      ? 'Маршрут'
      : sheet === 'gost'
        ? 'Чертёж ГОСТ'
        : sheet === 'shop'
          ? 'Переходы'
          : sheet === 'run'
            ? 'Точить'
            : 'УП';
  const action = document.getElementById('sheetAction');
  const canCopy = sheet === 'gcode' || sheet === 'route';
  const canPng = sheet === 'gost';
  action.textContent = canPng ? 'PNG' : canCopy ? 'Копировать' : '';
  action.hidden = !(canCopy || canPng);
  if (sheetBuilt === sheet) {
    if (sheet === 'route') paintTech();
    else if (sheet === 'shop') paintShop();
    else if (sheet === 'run') paintRun();
    else if (sheet === 'gost') {
      rebuildGost();
      paintGostChrome();
      paintGost();
    } else fillGcode();
    return;
  }
  sheetBuilt = sheet;
  const body = document.getElementById('sheetBody');
  body.innerHTML = '';
  if (sheet === 'route') {
    mountTech(body);
    return;
  }
  if (sheet === 'shop') {
    mountShop(body);
    return;
  }
  if (sheet === 'run') {
    mountRun(body);
    return;
  }
  if (sheet === 'gost') {
    mountGost(body);
    return;
  }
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
    const bind = (input, key, asManual) => {
      input.addEventListener('input', () => {
        const p = parseEntry(input.value);
        if (p.ok && p.n > 0) {
          part.settings[key] = p.n;
          if (asManual) part.settings.cutMode = 'manual';
          last = solve(part);
          fillNotes();
          renderChrome(last);
          document.getElementById('sketch')._hits = drawPart(document.getElementById('sketch'), part, last, entry, spanUi.on ? spanUi : null);
          save();
        }
      });
    };
    bind(nose, 'noseR', false);
    bind(doc, 'doc', true);
    doc.value = String(resolveCut(part).doc).replace('.', ',');
    fillNotes();
  } else {
    const note = document.createElement('div');
    note.id = 'gcodeNote';
    note.className = 'note warn';
    note.hidden = true;
    body.appendChild(note);
    const pre = document.createElement('pre');
    pre.id = 'gcodePre';
    body.appendChild(pre);
    const box = document.createElement('div');
    box.id = 'simBox';
    const canvas = document.createElement('canvas');
    canvas.id = 'simView';
    box.appendChild(canvas);
    body.appendChild(box);
    const bar = document.createElement('div');
    bar.id = 'simBar';
    bar.innerHTML = '<button type="button" class="go" id="simGo" data-act="simstart">Запуск</button><button type="button" data-act="simreset">Сначала</button><span id="simStatus"></span>';
    body.appendChild(bar);
    mountCutPanel(body);
    fillGcode();
    resetSim();
  }
}

function openSheet(name) {
  if (name === 'notes') {
    setSub('notes');
    return;
  }
  sheet = name;
  sheetBuilt = null;
  tab = name === 'route' || name === 'shop' || name === 'run' || name === 'gcode' || name === 'gost' ? name : tab;
  last = solve(part);
  const body = document.getElementById('subpane');
  if (body) {
    body.innerHTML = '';
    subBuilt = null;
  }
  showSheet();
}

async function copyCode() {
  let text = '';
  try {
    text = sheet === 'route' ? routeListText(ensureTech(part).ops) : buildGcode(part).text;
  } catch (err) {
    text = String(err && err.message ? err.message : err);
  }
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
    if (sheet === 'gcode' || sheet === 'route') btn.textContent = 'Копировать';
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
    window.__tokarLastLabels = (labels || []).map((l) => ({
      t: String(l.text || ''),
      s: Math.round((l.score || 0) * 1000) / 1000,
      x: Math.round(l.x || 0),
      y: Math.round(l.y || 0),
    }));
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
    next.hole = built.hole || null;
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
      render();
      return;
    }
    if (btn.id === 'sheetAction') {
      if (sheet === 'gost') saveGostPng();
      else copyCode();
      return;
    }
    if (btn.dataset.tab) {
      setTab(btn.dataset.tab);
      return;
    }
    if (btn.dataset.sub) {
      setSub(btn.dataset.sub);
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
        if (spanUi.on) {
          if (h.kind === 'face') pickSpanFace(h.index);
          else if (h.kind === 'step' || h.kind === 'span') pickSpanStep(h.index);
          else if (h.kind === 'overall' && part.steps.length) {
            spanUi.i0 = 0;
            spanUi.i1 = part.steps.length - 1;
            spanUi.second = true;
            spanUi.face = null;
          }
          render();
          return;
        }
        if (h.kind === 'face' || h.kind === 'span') continue;
        focus(h.kind, h.index, h.field, h.side);
        return;
      }
    }
  });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'Escape') {
      closeSheet();
      render();
      return;
    }
    if (sheet) return;
    if (tab !== 'part' || (sub !== 'step' && sub !== 'common')) return;
    if (/^[0-9]$/.test(e.key)) onPad(e.key);
    else if (e.key === ',' || e.key === '.') onPad(',');
    else if (e.key === 'Backspace') onPad('bs');
    else if (e.key === 'Enter') onPad('ok');
    else if (e.key === '+' || e.key === '-') onPad('sign');
  });
  const refitPart = () => {
    if (!last) return;
    if (tab === 'part' && (sub === 'step' || sub === 'common')) fitPartPaper();
    const canvas = document.getElementById('sketch');
    if (canvas && tab === 'part' && (sub === 'step' || sub === 'common')) {
      canvas._hits = drawPart(canvas, part, last, entry, spanUi.on ? spanUi : null);
    }
    if (sheet === 'gcode' || sheet === 'run') paintSim();
    if (sheet === 'gost') paintGost();
  };
  window.addEventListener('resize', refitPart);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', refitPart);
  render();
}

init();
