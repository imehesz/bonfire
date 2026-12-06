// LOGIC: two rhythms in, a third one out (after MODURAND's LOGIC / the classic Eurorack logic
// module). Time is cut into steps (CLK, 16ths by default); a step counts as a hit for A or B
// when one of its events STARTS inside it. The mode is a 4-entry truth table over
// [neither, A only, B only, both]. The work happens in a tiny prelude helper, so the
// printed code still runs on strudel.cc (Pattern / Hap / TimeSpan are all in its scope).
import { fn, ident, mini } from '../core/expr.js';
import { exact, num } from './helpers.js';

// bit 0 = neither hits, bit 1 = A only, bit 2 = B only, bit 3 = both
export const LOGIC_MODES = [
  { v: 'and', l: 'AND', t: [0, 0, 0, 1], says: 'BOTH' },
  { v: 'or', l: 'OR', t: [0, 1, 1, 1], says: 'EITHER' },
  { v: 'xor', l: 'XOR', t: [0, 1, 1, 0], says: 'ONE, NOT BOTH' },
  { v: 'anotb', l: 'A-B', t: [0, 1, 0, 0], says: 'A WITHOUT B' },
  { v: 'nand', l: 'NAND', t: [1, 1, 1, 0], says: 'NOT BOTH' },
  { v: 'nor', l: 'NOR', t: [1, 0, 0, 0], says: 'NEITHER' },
  { v: 'xnor', l: 'XNOR', t: [1, 0, 0, 1], says: 'SAME' },
];
export const logicMode = (v) => LOGIC_MODES.find((m) => m.v === v) ?? LOGIC_MODES[0];
const tableBits = (t) => t.reduce((acc, on, i) => acc | (on << i), 0);

// Single quotes only: any double-quoted string in prelude code turns into mini-notation.
const LOGIC_HELPER = `// LOGIC: two rhythms in, one out, judged step by step (a hit = an event starting inside the step)
const logicGate = (pa, pb, table, step) => new Pattern((st) => {
  const out = []
  const len = Fraction(step)
  const hit = (p, t0, t1) => p.queryArc(t0, t1).some((h) => h.whole && h.hasOnset())
  const end = st.span.end.valueOf()
  for (let i = Math.floor(st.span.begin.valueOf() / step + 1e-9); i * step < end - 1e-9; i++) {
    const t0 = len.mul(i)
    const t1 = t0.add(len)
    const k = (hit(pa, t0, t1) ? 1 : 0) + (hit(pb, t0, t1) ? 2 : 0)
    if (!((table >> k) & 1)) continue
    const whole = new TimeSpan(t0, t1)
    const part = whole.intersection_e(st.span)
    if (part) out.push(new Hap(whole, part, 'x', {}))
  }
  return out
}).splitQueries()`;

export const logic = {
  type: 'logic',
  name: 'LOGIC',
  title: 'Rhythm Logic',
  category: 'Rhythm',
  hp: 10,
  description: 'Mixes two rhythms into a third one. Patch two rhythms into A and B (SEQ-16 or EUCLID RHY, TURING GATE, GEARS RHY, KHAOZ TRIG), pick a MODE, and OUT plays a hit on every step where the rule is true. The picture shows which hits get through: AND = only where both hit, OR = wherever either hits, XOR = where exactly one hits (a busy rhythm with holes), A-B = A\'s hits except where B also hits (hats that step out of the kick\'s way), NAND / NOR / XNOR flip AND / OR / XOR around, so they fill the empty steps too (NOR = only where NEITHER hits: an instant off-beat). With only A patched, B counts as silent. Steps are 16ths unless a clock goes into CLK. RHY is the rhythm on its own (for a VOICE GATE, a CHORDS GATE or another LOGIC); PAT plays it with SOUND.',
  params: {
    mode: { kind: 'rotary', label: 'MODE', options: LOGIC_MODES.map(({ v, l }) => ({ v, l })), default: 'xor', structural: true },
    sound: { kind: 'sound', label: 'SOUND', default: 'hh', structural: true },
  },
  inputs: { a: { type: 'rhythm', label: 'A' }, b: { type: 'rhythm', label: 'B' }, clk: { type: 'clock', label: 'CLK' } },
  outputs: { rhy: { type: 'rhythm', label: 'RHY' }, pat: { type: 'pattern', label: 'PAT' } },
  layout: [['widget:logicVenn'], ['mode'], ['sound'], ['in:a', 'in:b', 'in:clk'], ['out:rhy', 'out:pat']],
  compile(ctx) {
    const a = ctx.in('a');
    const b = ctx.in('b');
    if (!a && !b) return { rhy: null, pat: null };
    const step = ctx.in('clk') ?? 1 / 16;
    ctx.meta({ steps: Math.max(1, Math.round(1 / step)), dur: 1 });
    ctx.prelude('logicGate', LOGIC_HELPER);
    const rhy = fn('logicGate', a ?? ident('silence'), b ?? ident('silence'), num(tableBits(logicMode(ctx.p.mode).t), 0), exact(step));
    return { rhy, pat: fn('s', mini(ctx.p.sound)).call('struct', rhy) };
  },
};
