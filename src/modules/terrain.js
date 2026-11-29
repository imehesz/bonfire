// TERRAIN: a drum map in the spirit of Mutable Grids. A puck on a 5 x 5 map of grooves blends the
// four nearest ones; each lane's FILL decides how many of the blended hits play. All of it is
// baked at compile time into plain mini-notation, so the code still runs on strudel.cc.
import { fn, mini } from '../core/expr.js';
import { BANKS, DRUM_SOUNDS, bankLabel } from '../core/music.js';
import { num, timed } from './helpers.js';
import { TERRAIN_MAP } from './terrain-map.js';

export const TERRAIN_LANES = ['k', 's', 'h'];
const STEPS = 16;
const N = TERRAIN_MAP.length; // 5 x 5

const weights = (str) => str.replace(/\s/g, '').split('').map((d) => Number(d) / 9);
const NODES = TERRAIN_MAP.map((row) => row.map((g) => ({ name: g.name, ...Object.fromEntries(TERRAIN_LANES.map((l) => [l, weights(g[l])])) })));

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));

// The groove nearest the puck (what the screen shows).
export function terrainName(x, y) {
  const i = Math.round(clamp01(x) * (N - 1));
  const j = Math.round(clamp01(y) * (N - 1));
  return NODES[j][i].name;
}
// The exact spot of the nearest groove, for the double-click snap.
export function terrainSnap(x, y) {
  return [Math.round(clamp01(x) * (N - 1)) / (N - 1), Math.round(clamp01(y) * (N - 1)) / (N - 1)];
}

// Blended weights (0-1) of one lane at the puck: bilinear between the four nearest grooves.
function blend(lane, x, y) {
  const gx = clamp01(x) * (N - 1);
  const gy = clamp01(y) * (N - 1);
  const i = Math.min(N - 2, Math.floor(gx));
  const j = Math.min(N - 2, Math.floor(gy));
  const fx = gx - i;
  const fy = gy - j;
  const a = NODES[j][i][lane];
  const b = NODES[j][i + 1][lane];
  const c = NODES[j + 1][i][lane];
  const d = NODES[j + 1][i + 1][lane];
  return a.map((_, s) => (a[s] * (1 - fx) + b[s] * fx) * (1 - fy) + (c[s] * (1 - fx) + d[s] * fx) * fy);
}

// Chance (0-1) that each step plays. FILL draws the line; CHAOS blurs it, so hits near the line
// come and go from bar to bar. A step that weighs nothing never plays.
function chances(w, fill, chaos) {
  const line = 1 - clamp01(fill);
  const band = clamp01(chaos) * 0.5;
  return w.map((v) => {
    if (v < 0.02) return 0;
    if (band < 0.0025) return v > line ? 1 : 0;
    return clamp01((v - line) / band * 0.5 + 0.5);
  });
}

// For the screen and for compile: per lane, the blended weights and the chance of each step.
export function terrainSteps(p) {
  return TERRAIN_LANES.map((lane, i) => {
    const w = blend(lane, p.x, p.y);
    return { lane, w, chance: chances(w, p[`fill${i}`], p.chaos) };
  });
}

const short = (v, digits = 2) => {
  const s = String(Number(v.toFixed(digits)));
  return s.replace(/^0\./, '.');
};

export const terrain = {
  type: 'terrain',
  name: 'TERRAIN',
  title: 'Drum Map',
  category: 'Rhythm',
  hp: 24,
  description: 'A drum machine you steer instead of program, in the spirit of the Mutable Instruments Grids. The square is a map of 25 grooves: four-on-the-floor on the left (DUB TECHNO, HOUSE, TECHNO...), disco and shuffle, backbeat (BOOM BAP, ROCK, FUNK), broken beats (BREAKBEAT, DRUM & BASS) and half-time on the right (DUB, TRAP, FOOTWORK). Laid back at the bottom, driving at the top. Drag the puck: between two grooves you get a blend of both, so the beat morphs as you move. The screen names the nearest groove; double-click the map to land exactly on it. Every hit in a groove has a weight: the backbone is heavy, ghost notes are light. The three FILL knobs (KICK, SNARE, HATS) decide how many of them play: low = only the backbone, high = every ghost note and fill. The lights show what plays (dim = sometimes). CHAOS makes the hits near the FILL line come and go from bar to bar, so it never quite repeats. ACCENT plays the light hits quieter, like a real drummer. Pick the three sounds and the drum machine (BANK); SWING shuffles. OUT plays all three lanes; K, S and H give each lane on its own, for its own effects or MIXER channel.',
  params: {
    x: { kind: 'data', default: 0.25 },
    y: { kind: 'data', default: 0.5 },
    fill0: { kind: 'knob', label: 'KICK', min: 0, max: 1, default: 0.5, size: 'sm' },
    fill1: { kind: 'knob', label: 'SNARE', min: 0, max: 1, default: 0.5, size: 'sm' },
    fill2: { kind: 'knob', label: 'HATS', min: 0, max: 1, default: 0.5, size: 'sm' },
    chaos: { kind: 'knob', label: 'CHAOS', min: 0, max: 1, default: 0, size: 'sm' },
    accent: { kind: 'knob', label: 'ACCENT', min: 0, max: 1, default: 0.5, size: 'sm' },
    swing: { kind: 'knob', label: 'SWING', min: 0, max: 0.6, default: 0, size: 'sm' },
    lane0: { kind: 'select', label: 'K', options: DRUM_SOUNDS, default: 'bd', structural: true },
    lane1: { kind: 'select', label: 'S', options: DRUM_SOUNDS, default: 'sd', structural: true },
    lane2: { kind: 'select', label: 'H', options: DRUM_SOUNDS, default: 'hh', structural: true },
    bank: { kind: 'select', label: 'BANK', options: BANKS.map((b) => ({ v: b, l: bankLabel(b) })), default: 'RolandTR909', structural: true },
  },
  inputs: { clk: { type: 'clock', label: 'CLK' } },
  outputs: {
    k: { type: 'pattern', label: 'K' },
    s: { type: 'pattern', label: 'S' },
    h: { type: 'pattern', label: 'H' },
    out: { type: 'pattern', label: 'OUT' },
  },
  layout: [['widget:terrainPad'], ['fill0', 'fill1', 'fill2', 'chaos', 'accent', 'swing'], ['lane0', 'lane1', 'lane2', 'bank'],
    ['in:clk', 'out:k', 'out:s', 'out:h', 'out:out']],
  compile(ctx) {
    const p = ctx.p;
    const step = ctx.in('clk') ?? 1 / STEPS;
    const dur = step * STEPS;
    ctx.meta({ steps: STEPS, dur });
    const finish = (e) => {
      let out = p.bank ? e.call('bank', mini(p.bank)) : e;
      out = timed(out, dur);
      // swing shuffles every second step, so it needs pairs of steps in a cycle (as in BEATS)
      const per = 1 / step;
      const k = Math.round(per);
      if (p.swing > 0.005 && Math.abs(per - k) < 1e-9 && k >= 2 && k % 2 === 0) out = out.call('swingBy', num(p.swing, 2), num(k / 2));
      return out;
    };
    const lanes = terrainSteps(p).map(({ w, chance }, i) => {
      const plays = (c) => c > 0.1;
      if (!chance.some(plays)) return null;
      const word = p[`lane${i}`];
      const tokens = chance.map((c) => (c >= 0.9 ? word : !plays(c) ? '~' : `${word}?${Number((1 - c).toFixed(2))}`));
      let e = fn('s', mini(tokens.join(' ')));
      // ACCENT: light hits play quieter. Every step gets a number so the lists line up.
      const vel = w.map((v, s) => (plays(chance[s]) ? 1 - clamp01(p.accent) * 0.7 * (1 - v) : 1));
      if (vel.some((v) => v < 0.95)) e = e.call('velocity', mini(vel.map((v) => short(v)).join(' ')));
      return e;
    });
    const live = lanes.filter(Boolean);
    const out = !live.length ? null : finish(live.length === 1 ? live[0] : fn('stack', ...live));
    const [k, s, h] = lanes.map((e) => e && finish(e));
    return { out, k, s, h };
  },
};
