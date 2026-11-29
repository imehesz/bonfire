// GEARS: a clock hub in the spirit of ALM's Pamela's Workout. Four channels, each turning the
// beat (or whatever clock comes IN) by a ratio, including the odd ones the CLOCK doesn't have:
// x3 = triplets, x5 / x6 = quintuplets / sextuplets, /3 = every three beats. CLK outs feed
// sequencers; RHY outs are plain ticks at that rate (with PROB and SHIFT) for a VOICE's GATE.
import { miniExpr, num, timed, exact } from './helpers.js';

export const GEAR_CHANNELS = 4;
// v = how many ticks per beat (beat = the incoming step, a quarter note without a cable)
export const GEAR_RATIOS = [
  { v: 1 / 8, l: '/8' }, { v: 1 / 4, l: '/4' }, { v: 1 / 3, l: '/3' }, { v: 1 / 2, l: '/2' },
  { v: 1, l: 'x1' }, { v: 2, l: 'x2' }, { v: 3, l: 'x3' }, { v: 4, l: 'x4' },
  { v: 5, l: 'x5' }, { v: 6, l: 'x6' }, { v: 8, l: 'x8' },
];
const DEFAULTS = [4, 3, 1, 1 / 3];

// Step length (in cycles) of channel i, and where its RHY ticks sit: { step, shift (cycles), prob }.
export function gearChannel(p, i, base = 1 / 4) {
  const ratio = Number(p[`ratio${i}`]) || 1;
  return { step: base / ratio, shift: (p[`shift${i}`] ?? 0) / 16, prob: p[`prob${i}`] ?? 1 };
}

export const gears = {
  type: 'gears',
  name: 'GEARS',
  title: 'Clock Ratios',
  category: 'Time',
  hp: 14,
  description: 'Four clocks in one, in the spirit of ALM\'s Pamela\'s Workout. Each channel turns the beat by a RATIO: x2 = eighth notes, x4 = sixteenths, and the odd ones the CLOCK does not have: x3 = triplets, x5 and x6 for rolling quintuplets and sextuplets, /3 = once every three beats. Patch a CLK out into any sequencer (MELODY, ARP, BEATS, TERRAIN...) to run it at that speed: a MELODY on x3 against drums on x4 is an instant polyrhythm, and a /3 chord change drifts against the 4-beat bar and lines up again every three bars. The RHY outs are plain ticks at the same speed, ready for a VOICE\'s GATE: PROB skips some of them (1 = every tick plays), SHIFT pushes them later by sixteenths. The dots show where each channel ticks in the bar. Without a cable, a beat is a quarter note; patch a CLOCK jack into CLK IN to turn a different speed instead (CLOCK /2 in = everything half as fast).',
  params: {
    ...Object.fromEntries(Array.from({ length: GEAR_CHANNELS }, (_, i) => [
      [`ratio${i}`, { kind: 'rotary', label: `${i + 1}`, options: GEAR_RATIOS, default: DEFAULTS[i], size: 'sm' }],
      [`prob${i}`, { kind: 'knob', label: 'PROB', min: 0, max: 1, default: 1, size: 'xs' }],
      [`shift${i}`, { kind: 'knob', label: 'SHIFT', min: 0, max: 15, default: 0, step: 1, size: 'xs' }],
    ]).flat()),
  },
  inputs: { clk: { type: 'clock', label: 'CLK IN' } },
  outputs: Object.fromEntries(Array.from({ length: GEAR_CHANNELS }, (_, i) => [
    [`c${i}`, { type: 'clock', label: `CLK${i + 1}` }],
    [`r${i}`, { type: 'rhythm', label: `RHY${i + 1}` }],
  ]).flat()),
  layout: [
    ['widget:gearsDots'],
    ['ratio0', 'ratio1', 'ratio2', 'ratio3'],
    ['prob0', 'prob1', 'prob2', 'prob3'],
    ['shift0', 'shift1', 'shift2', 'shift3'],
    ['out:c0', 'out:c1', 'out:c2', 'out:c3', 'in:clk'],
    ['out:r0', 'out:r1', 'out:r2', 'out:r3'],
  ],
  compile(ctx) {
    const p = ctx.p;
    const base = ctx.in('clk') ?? 1 / 4;
    const out = {};
    for (let i = 0; i < GEAR_CHANNELS; i++) {
      const { step, shift, prob } = gearChannel(p, i, base);
      out[`c${i}`] = step;
      if (prob <= 0.005) {
        out[`r${i}`] = null;
        continue;
      }
      let r = timed(miniExpr('x'), step);
      // each channel drops its own ticks (seed), so two channels on one beat don't skip together
      if (prob < 0.995) r = r.call('degradeBy', num(1 - prob, 2)).call('seed', num(i + 1));
      if (shift > 1e-9) r = r.call('late', exact(shift));
      out[`r${i}`] = r;
    }
    ctx.meta({ base });
    return out;
  },
};
