// CV TOOLS: scale, flip, shift, smooth and combine the 0-1 signals that LFO, KHAOZ and AUTOMATION
// send out. Plain Strudel signal maths, plus one prelude helper for SMOOTH.
import { fn, raw } from '../core/expr.js';
import { num } from './helpers.js';

const OFF = 0.005; // an amount this close to 0 is off

// What each patched input adds: 0..|amount| (a negative amount is the same range, upside down).
// -> { lo, hi } of the output before it is held under 1. `on` = { a, b }: which inputs count.
export function cvToolsRange(p, on) {
  const sizes = [on.a && Math.abs(p.amta), on.b && Math.abs(p.amtb)].filter((x) => x > OFF);
  const swing = !sizes.length ? 0 : p.how === 'mult' ? sizes.reduce((x, y) => x * y) : sizes.reduce((x, y) => x + y);
  return { lo: p.base, hi: p.base + swing };
}

// Single quotes only: any double-quoted string in prelude code turns into mini-notation.
const SMOOTH_HELPER = `// CV TOOLS: rounds a signal off by averaging its last few moments (over that many bars)
const cvSmooth = (cv, bars) => new Pattern((st) => {
  const t = st.span.begin.valueOf()
  let sum = 0
  let n = 0
  for (let i = 0; i < 16; i++) {
    let u = t - (bars * i) / 15
    if (u < 0) u += 64 // before the start: signals only behave from bar 0 on
    const h = cv.queryArc(u, u + 1 / 512)[0]
    if (h) { sum += Number(h.value); n++ }
  }
  return n ? [new Hap(undefined, st.span, sum / n)] : []
})`;

export const cvtools = {
  type: 'cvtools',
  name: 'CV TOOLS',
  title: 'CV Scale / Mix / Smooth',
  category: 'Modulate',
  hp: 8,
  description: 'Shapes the signals that move knobs for you. Put it between an LFO, KHAOZ or AUTOMATION and the CV jack it goes to. AMT A sets how strong that movement is: turn it down for a gentle one, turn it left past the middle and it runs upside down (up becomes down). BASE lifts the whole thing, so it never drops below that point. The bar at the top shows the range that comes out: all the way left is the lowest a CV can go, right is the highest. Patch a second signal into B to combine them. ADD puts them on top of each other (a slow sweep with a quick wobble); MULT lets B open and close A (an AUTOMATION fading an LFO in over 8 bars). SMOOTH rounds off jumps and turns steps into glides; it is how many bars it takes, so it also lags a little. FLIP is the same signal upside down: send CV to one sound and FLIP to another and one rises while the other falls. With nothing patched in, CV simply stays at BASE.',
  params: {
    amta: { kind: 'knob', label: 'AMT A', min: -1, max: 1, default: 1 },
    amtb: { kind: 'knob', label: 'AMT B', min: -1, max: 1, default: 1 },
    how: { kind: 'switch', label: 'A WITH B', options: [{ v: 'add', l: 'ADD' }, { v: 'mult', l: 'MULT' }], default: 'add', structural: true },
    base: { kind: 'knob', label: 'BASE', min: 0, max: 1, default: 0, size: 'sm' },
    smooth: { kind: 'knob', label: 'SMOOTH', min: 0, max: 2, default: 0, curve: 'pow', size: 'sm', unit: 'bar' },
  },
  inputs: { a: { type: 'cv', label: 'A' }, b: { type: 'cv', label: 'B' } },
  outputs: { cv: { type: 'cv', label: 'CV' }, flip: { type: 'cv', label: 'FLIP' } },
  layout: [['widget:cvRange'], ['amta', 'amtb'], ['how'], ['base', 'smooth'], ['in:a', 'in:b'], ['out:cv', 'out:flip']],
  compile(ctx) {
    const p = ctx.p;
    const a = ctx.in('a');
    const b = ctx.in('b');
    const part = (cv, amt) => {
      if (!cv || Math.abs(amt) <= OFF) return null;
      if (amt > 0.995) return cv;
      return amt > 0 ? cv.call('range', num(0), num(amt, 2)) : cv.call('range', num(-amt, 2), num(0));
    };
    const parts = [part(a, p.amta), part(b, p.amtb)].filter(Boolean);
    let e;
    if (!parts.length) {
      e = fn('steady', num(p.base, 2));
    } else {
      e = parts.length === 1 ? parts[0] : parts[0].call(p.how === 'mult' ? 'mul' : 'add', parts[1]);
      if (p.base > OFF) e = e.call('add', num(p.base, 2));
      if (cvToolsRange(p, { a, b }).hi > 1.001) e = e.call('fmap', raw('v => Math.min(1, v)'));
      if (p.smooth > 0.01) {
        ctx.prelude('cvSmooth', SMOOTH_HELPER);
        e = fn('cvSmooth', e, num(p.smooth, 2));
      }
    }
    return { cv: e, flip: e.call('range', num(1), num(0)) };
  },
};
