// AUTOMATION: a drawn (or recorded) curve over 1-16 bars, sent out as CV.
// The curve is stored as 16 values per bar (`points`, 0..1). At compile time it is
// simplified into straight segments and printed as plain Strudel:
//   timeCat([16, saw.range(0, 1)], [48, steady(1)]).slow(4)
// so the patch stays Strudel compatible. Only while REC is armed does the CV come from
// the live HAND knob instead (ref() reading bfAuto, Bonfire's page), which is what makes
// recording audible without recompiling on every knob move.
import { fn, ident, num, printExpr, raw } from '../core/expr.js';
import { miniExpr, timed } from './helpers.js';

export const AUTO_STEPS = 16; // curve points per bar
export const AUTO_LENGTHS = [1, 2, 4, 8, 16];

// Live HAND values of lanes being recorded, keyed by module id. A global so the evaluated
// Strudel code can read it (ref(() => bfAuto.auto1)) without a recompile.
export const autoLive = (globalThis.bfAuto ??= {});

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const r2 = (v) => Math.round(clamp01(v) * 100) / 100;

// The stored points resampled to `length` bars (changing LENGTH stretches the shape).
export function autoCurve(p) {
  const n = AUTO_STEPS * (p.length || 4);
  const src = Array.isArray(p.points) && p.points.length ? p.points : [0.5];
  if (src.length === n) return src.map(clamp01);
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = src.length === 1 ? 0 : (i / Math.max(1, n - 1)) * (src.length - 1);
    const a = Math.floor(x);
    const b = Math.min(src.length - 1, a + 1);
    out.push(clamp01(src[a] + (src[b] - src[a]) * (x - a)));
  }
  return out;
}

// Ready-made shapes, n points each.
export const AUTO_SHAPES = {
  rise: (t) => t,
  fall: (t) => 1 - t,
  swell: (t) => (t < 0.5 ? t * 2 : 2 - t * 2),
  dip: (t) => (t < 0.5 ? 1 - t * 2 : t * 2 - 1),
};
export function autoShape(name, length) {
  const n = AUTO_STEPS * length;
  const f = AUTO_SHAPES[name] ?? AUTO_SHAPES.rise;
  return Array.from({ length: n }, (_, i) => r2(f(i / (n - 1))));
}

// Value of the curve at a fraction 0..1 of the lap (what the CV is doing there).
export function autoValueAt(p, frac) {
  const pts = autoCurve(p);
  const n = pts.length;
  const x = (((frac % 1) + 1) % 1) * n;
  const i = Math.min(n - 1, Math.floor(x));
  if (!p.smooth) return pts[i];
  const segs = autoSegments(pts, true);
  const s = segs.find((g) => x >= g.a && x < g.b) ?? segs[segs.length - 1];
  return s.va + (s.vb - s.va) * ((x - s.a) / (s.b - s.a));
}

// Ramer-Douglas-Peucker over (step, value): the fewest straight segments that stay within
// TOL of the drawn line. Stepped mode: runs of equal values instead.
const TOL = 0.02;
export function autoSegments(pts, smooth) {
  const n = pts.length;
  const v = pts.map(r2);
  if (!smooth) {
    const segs = [];
    let a = 0;
    for (let i = 1; i <= n; i++) {
      if (i === n || v[i] !== v[a]) {
        segs.push({ a, b: i, va: v[a], vb: v[a] });
        a = i;
      }
    }
    return segs;
  }
  // points at step starts, plus the end of the lap holding the last value
  const P = v.map((y, i) => [i, y]);
  P.push([n, v[n - 1]]);
  const keep = new Set([0, P.length - 1]);
  (function rdp(i, j) {
    if (j <= i + 1) return;
    const [x1, y1] = P[i];
    const [x2, y2] = P[j];
    let far = -1;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const y = y1 + ((y2 - y1) * (P[k][0] - x1)) / (x2 - x1);
      const d = Math.abs(P[k][1] - y);
      if (d > far) [far, at] = [d, k];
    }
    if (far > TOL) {
      keep.add(at);
      rdp(i, at);
      rdp(at, j);
    }
  })(0, P.length - 1);
  const idx = [...keep].sort((x, y) => x - y);
  const segs = [];
  for (let k = 0; k < idx.length - 1; k++) {
    const [a, va] = P[idx[k]];
    const [b, vb] = P[idx[k + 1]];
    segs.push({ a, b, va, vb });
  }
  return segs;
}

function segExpr({ va, vb }) {
  return Math.abs(va - vb) < 0.005 ? fn('steady', num(va, 2)) : ident('saw').call('range', num(va, 2), num(vb, 2));
}

export const automation = {
  type: 'auto',
  name: 'AUTOMATION',
  title: 'Automation Lane',
  category: 'Modulate',
  hp: 14,
  description: 'Moves a knob for you over a whole section, not round and round like an LFO: a filter that opens over 8 bars, a pan that drifts, a delay that swells into the chorus. Patch CV into any CV jack. DRAW the curve on the screen with the mouse, or start from RISE, FALL, SWELL or DIP. LENGTH is how many bars the curve lasts before it starts over (changing it stretches the shape). SMOOTH glides between the points; off, it jumps in steps. RECORD a move by hand: press REC, press PLAY, then turn HAND (or drag on the screen, or a MIDI knob you learned onto HAND). Recording starts the moment you move it and runs for exactly one LENGTH; you hear the move as you make it. Press REC again to stop early and keep what you have. Undo brings the old curve back.',
  params: {
    points: { kind: 'data', default: autoShape('rise', 4) },
    length: { kind: 'rotary', label: 'LENGTH', options: AUTO_LENGTHS.map((v) => ({ v, l: `${v} BAR` })), default: 4, structural: true },
    smooth: { kind: 'toggle', label: 'SMOOTH', default: true, structural: true },
    // live: moving it does not recompile (it only matters while REC is armed, read through bfAuto)
    hand: { kind: 'knob', label: 'HAND', min: 0, max: 1, default: 0.5, live: true },
  },
  inputs: {},
  outputs: { cv: { type: 'cv', label: 'CV' } },
  actions: {
    rise: { label: 'RISE' }, fall: { label: 'FALL' }, swell: { label: 'SWELL' }, dip: { label: 'DIP' },
    rec: { label: 'REC', led: true },
  },
  layout: [['widget:autoLane'], ['rise', 'fall', 'swell', 'dip'], ['length', 'smooth', 'hand', 'rec'], ['out:cv']],
  compile(ctx) {
    const p = ctx.p;
    const length = p.length || 4;
    const live = ctx.id in autoLive;
    ctx.meta({ dur: length, steps: AUTO_STEPS * length, live });
    if (live) return { cv: fn('ref', raw(`() => bfAuto.${ctx.id} ?? 0`)) };
    const segs = autoSegments(autoCurve(p), !!p.smooth);
    let e;
    if (segs.length === 1) {
      e = segExpr(segs[0]);
    } else if (!p.smooth) {
      // steps: "0 0.25@2 0.5" (a weight only where a value holds for more than one step)
      e = miniExpr(segs.map((s) => `${num(s.va, 2).text}${s.b - s.a > 1 ? `@${s.b - s.a}` : ''}`).join(' '));
    } else {
      e = fn('timeCat', ...segs.map((s) => raw(`[${s.b - s.a}, ${printExpr(segExpr(s))}]`)));
    }
    return { cv: timed(e, length) };
  },
};
