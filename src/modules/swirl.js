// SWIRL: Strudel's own phaser and tremolo, both locked to the tempo. The tremolo rides the bar
// (its phase follows the cycle across notes); the phaser sweep starts over on every note, so
// it shines on long ones. Its rate is in bars, turned into Hz from the CLOCK tempo.
import { mini } from '../core/expr.js';
import { num, setIf } from './helpers.js';

export const SWIRL_BARS = [
  { v: 0.25, l: '1/4' }, { v: 0.5, l: '1/2' }, { v: 1, l: '1' }, { v: 2, l: '2' }, { v: 4, l: '4' }, { v: 8, l: '8' },
];
export const SWIRL_PULSES = [1, 2, 3, 4, 6, 8, 12, 16].map((v) => ({ v, l: String(v) }));
export const SWIRL_SHAPES = [
  { v: 'sine', l: 'SINE' }, { v: 'tri', l: 'TRI' }, { v: 'square', l: 'SQUARE' }, { v: 'saw', l: 'SAW' }, { v: 'ramp', l: 'RAMP' },
];
const ONOFF = [{ v: 0, l: 'OFF' }, { v: 1, l: 'ON' }];

export const swirl = {
  type: 'swirl',
  name: 'SWIRL',
  title: 'Phaser & Tremolo',
  category: 'Shape',
  hp: 12,
  description: 'Two classic movement effects, both locked to the tempo. PHASER: the whooshing, swirling sweep of 70s keys, funk guitar and Daft Punk pads. RATE = how many bars one sweep takes; DEPTH = how strong the swirl is; WIDTH = how far it sweeps; TONE = where it sits (low = dark rumble, high = airy hiss). The sweep starts over on every note, so the phaser shines on long notes: pads, drones, held chords. TREMOLO: the volume pulses on the beat, from a gentle surf-guitar wobble to a hard trance chop. PULSES = how many per bar (4 = on every beat, 16 = sixteenths, 3 and 6 = triplets), DEPTH = how far the volume dips (1 = all the way to silence), SHAPE = SINE and TRI swell smoothly, SQUARE chops on and off, SAW and RAMP fade one way. The tremolo stays on the beat even across short notes. Switch either half on or off.',
  params: {
    ph: { kind: 'switch', label: 'PHASER', options: ONOFF, default: 1 },
    phBars: { kind: 'rotary', label: 'RATE', options: SWIRL_BARS, default: 1, size: 'sm' },
    phDepth: { kind: 'knob', label: 'DEPTH', min: 0, max: 1, default: 0.75, size: 'sm' },
    phWidth: { kind: 'knob', label: 'WIDTH', min: 0, max: 1, default: 0.5, size: 'sm' },
    phTone: { kind: 'knob', label: 'TONE', min: 200, max: 5000, default: 1000, curve: 'log', unit: 'Hz', size: 'sm' },
    tr: { kind: 'switch', label: 'TREMOLO', options: ONOFF, default: 0 },
    trPulses: { kind: 'rotary', label: 'PULSES', options: SWIRL_PULSES, default: 4, size: 'sm' },
    trDepth: { kind: 'knob', label: 'DEPTH', min: 0, max: 1, default: 0.8, size: 'sm' },
    trShape: { kind: 'rotary', label: 'SHAPE', options: SWIRL_SHAPES, default: 'sine', size: 'sm' },
  },
  inputs: { in: { type: 'pattern', label: 'IN' } },
  outputs: { out: { type: 'pattern', label: 'OUT' } },
  layout: [['ph', 'phBars'], ['phDepth', 'phWidth', 'phTone'], ['tr', 'trPulses'], ['trDepth', 'trShape'], ['in:in', 'out:out']],
  compile(ctx) {
    let e = ctx.in('in');
    if (!e) return { out: null };
    const p = ctx.p;
    if (p.ph && p.phDepth > 0.005) {
      // one sweep every phBars bars, in Hz at this tempo (a bar = one cycle = 240 / BPM seconds)
      const hz = ctx.global.bpm / 240 / p.phBars;
      e = e.call('phaser', num(hz, 4));
      e = setIf(e, 'phaserdepth', p.phDepth, 0.75, 2);
      e = setIf(e, 'phasersweep', Math.round(200 + p.phWidth * 3600), 2000, 0); // WIDTH .5 = Strudel's own 2000
      e = setIf(e, 'phasercenter', Math.round(p.phTone), 1000, 0);
    }
    if (p.tr && p.trDepth > 0.005) {
      e = e.call('tremolosync', num(p.trPulses));
      e = setIf(e, 'tremolodepth', p.trDepth, 1, 2);
      e = e.call('tremoloshape', mini(p.trShape));
    }
    return { out: e };
  },
};
