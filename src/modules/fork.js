// FORK: a coin-flip splitter in the spirit of the Mutable Instruments Branches. Every event that
// comes in leaves by A or by B, never both, never neither: one seeded random coin decides
// (`keepif.in` samples it at each event's start, so note lengths stay untouched).
// LOOP freezes the coin into a repeating pattern of flips (ribbon), without looping the input.
import { ident } from '../core/expr.js';
import { num } from './helpers.js';

export const FORK_LOOPS = [{ v: 0, l: 'OFF' }, { v: 1, l: '1' }, { v: 2, l: '2' }, { v: 4, l: '4' }];

// Each FORK in a patch gets its own coin: the seed knob value plus a step per instance number.
export function forkSeed(id, p) {
  const n = Number(String(id).match(/(\d+)$/)?.[1] ?? 1);
  return Math.round(p.seed ?? 1) + (n - 1) * 1000;
}

// Where a LOOP starts so the bar playing right now keeps its flips: the n-bar block it sits in.
export const forkKeepAt = (cycle, loop) => loop * Math.floor(Math.max(0, cycle) / loop);

export const fork = {
  type: 'fork',
  name: 'FORK',
  title: 'Coin Toss',
  category: 'Rhythm',
  hp: 12,
  description: 'A coin-flip splitter, in the spirit of the Mutable Instruments Branches. Every note or hit that comes IN leaves by A or by B: never both, never lost. BIAS sets the odds: all the way left everything goes to A, in the middle it is a fair coin, all the way right everything goes to B. The lights show this bar\'s flips (top row A, bottom row B). Ideas: a hi-hat line into a closed hat on A and an open hat on B; a MELODY into two VOICEs (piano and bells) so the notes jump between them; a kick on A and a tom on B for a drummer who sometimes fills; or only the B notes into a TAPE or HALO. LOOP keeps the flips you are hearing and repeats them every 1, 2 or 4 bars, so the random split becomes a riff (the input keeps playing as it is). DICE rolls new flips. Patch an LFO into CV to sweep the odds: CV then moves BIAS between all-A and where the knob sits.',
  params: {
    bias: { kind: 'knob', label: 'BIAS', min: 0, max: 1, default: 0.5, size: 'lg' },
    loop: { kind: 'switch', label: 'LOOP', options: FORK_LOOPS, default: 0 },
    seed: { kind: 'data', default: 1 },
    keepAt: { kind: 'data', default: 0 },
  },
  actions: { dice: { kind: 'button', label: 'DICE' } },
  inputs: { in: { type: 'pattern', label: 'IN' }, cv: { type: 'cv', label: 'CV' } },
  // pitch-typed outputs: notes forked off a MELODY can still go into a VOICE's PITCH, and
  // pitch also plugs into any sound input (effects, MIXER, OUTPUT)
  outputs: { a: { type: 'pitch', label: 'A' }, b: { type: 'pitch', label: 'B' } },
  layout: [['widget:forkLights'], ['bias'], ['loop', 'dice'], ['in:in', 'in:cv', 'out:a', 'out:b']],
  compile(ctx) {
    const e = ctx.in('in');
    if (!e) return { a: null, b: null };
    const p = ctx.p;
    const cv = ctx.in('cv');
    if (!cv && p.bias <= 0.005) return { a: e, b: null };
    if (!cv && p.bias >= 0.995) return { a: null, b: e };
    let coin = ident('rand').call('seed', num(forkSeed(ctx.id, p), 0));
    if (p.loop > 0) coin = coin.call('ribbon', num(p.keepAt ?? 0, 0), num(p.loop));
    const bias = cv ? cv.call('range', num(0), num(p.bias || 1, 2)) : num(p.bias, 2);
    return {
      a: e.call('keepif.in', coin.call('gte', bias)),
      b: e.call('keepif.in', coin.call('lt', bias)),
    };
  },
};
