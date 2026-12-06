// BREATHE: a self-playing chord (after MODURAND's BREATHE). Up to 8 voices, each one long note on
// its own slow loop: it swells in, holds, fades out, rests, and comes back. The loops have different
// lengths (DRIFT), so the chord keeps re-voicing itself and never quite repeats.
// Own chord (ROOT + a mood) or follow a CHORDS / MELODY patched into PITCH: each voice then takes
// its note from whatever chord is playing the moment it swells in. Strudel-compatible (a small
// prelude helper only in follow mode).
import { fn, mini } from '../core/expr.js';
import { ROOTS } from '../core/music.js';
import { exact, miniExpr, num } from './helpers.js';

// Moods instead of chord names (semitones above the root).
export const BREATHE_MOODS = [
  { v: 'dreamy', l: 'DREAMY', t: [0, 4, 7, 11] }, // maj7
  { v: 'bright', l: 'BRIGHT', t: [0, 4, 7] }, // major
  { v: 'hopeful', l: 'HOPEFUL', t: [0, 4, 7, 11, 14] }, // maj9
  { v: 'floaty', l: 'FLOATY', t: [0, 2, 7] }, // sus2
  { v: 'hollow', l: 'HOLLOW', t: [0, 7, 14] }, // open fifths
  { v: 'mellow', l: 'MELLOW', t: [0, 3, 7, 10] }, // min7
  { v: 'sad', l: 'SAD', t: [0, 3, 7] }, // minor
  { v: 'night', l: 'NIGHT', t: [0, 3, 7, 10, 14] }, // min9
];
// SOUND: the synth waves, then soundfont instruments with loop points (they sustain through a
// whole swell), then struck sounds that ring and die away inside each swell. The param keeps its
// old key `wave` so patches from before the list grew load unchanged.
const SOUNDS = [
  { v: 'sine', l: 'SINE' }, { v: 'triangle', l: 'TRIANGLE' }, { v: 'sawtooth', l: 'SAW' }, { v: 'square', l: 'SQUARE' }, { v: 'supersaw', l: 'SUPERSAW' },
  { v: 'gm_string_ensemble_1', l: 'STRINGS' }, { v: 'gm_synth_strings_1', l: 'SYNTH STRINGS' }, { v: 'gm_choir_aahs', l: 'CHOIR' },
  { v: 'gm_voice_oohs', l: 'OOHS' }, { v: 'gm_pad_warm', l: 'WARM PAD' }, { v: 'gm_pad_halo', l: 'HALO PAD' },
  { v: 'gm_pad_new_age', l: 'NEW AGE PAD' }, { v: 'gm_drawbar_organ', l: 'ORGAN' }, { v: 'gm_french_horn', l: 'HORN' },
  { v: 'gm_fx_atmosphere', l: 'ATMOSPHERE' },
  { v: 'gm_epiano1', l: 'E-PIANO (RINGS)' }, { v: 'vibraphone', l: 'VIBES (RINGS)' }, { v: 'gm_celesta', l: 'CELESTA (RINGS)' },
  { v: 'gm_music_box', l: 'MUSIC BOX (RINGS)' }, { v: 'harp', l: 'HARP (RINGS)' },
];
// loop-length ratios per voice: different, but never far from BREATH
const RATIOS = [1, 1.25, 0.75, 1.5, 0.875, 1.375, 0.625, 1.125];
const q = (v) => Math.max(0.25, Math.round(v * 4) / 4); // quarter-bar grid keeps every loop exact

// The plan, shared by compile and the panel lights. All times in bars.
export function breathePlan(p) {
  const n = Math.round(p.voices);
  const mood = BREATHE_MOODS.find((m) => m.v === p.mood) ?? BREATHE_MOODS[0];
  const base = (p.octave + 1) * 12 + ROOTS.indexOf(p.root);
  return Array.from({ length: n }, (_, i) => {
    const period = Math.max(1, q(p.breath * (1 + p.drift * (RATIOS[i] - 1))));
    const hold = Math.min(period - 0.25, q(period * p.fill));
    const offset = q(period * ((i * 0.618034) % 1));
    const fade = Math.max(0.25, hold * 0.45);
    const cents = p.detune * (i % 2 ? 1 : -1) * (0.5 + ((i * 0.37) % 0.5));
    const k = mood.t.length;
    return {
      period, hold, offset, fade, cents,
      midi: base + mood.t[i % k] + 12 * Math.floor(i / k),
      pan: n === 1 ? 0.5 : 0.5 + (p.width / 2) * ((i / (n - 1)) * 2 - 1) * (i % 2 ? -1 : 1),
    };
  });
}

// How loud voice v is at `cycle` (0..1): the panel lights.
export function breatheLevel(v, cycle) {
  const ph = (((cycle - v.offset) % v.period) + v.period) % v.period;
  if (ph < v.fade) return ph / v.fade;
  if (ph < v.hold) return 1;
  const tail = (ph - v.hold) / v.fade;
  return tail < 1 ? 1 - tail : 0;
}

// Single quotes only: double-quoted strings in prelude code turn into mini-notation.
const FOLLOW_HELPER = `// BREATHE follow: voice i takes the i-th note of the chord playing when it swells in
const breatheNote = (chord, i, shift, gate) => new Pattern((st) => gate.query(st).flatMap((h) => {
  if (!h.whole) return []
  const t = h.whole.begin.valueOf()
  const ns = [...new Set(chord.queryArc(t, t + 1 / 64)
    .map((x) => (x.value && typeof x.value === 'object' ? x.value.note ?? x.value.n : x.value))
    .filter((v) => v != null)
    .map((v) => (typeof v === 'string' ? noteToMidi(v) : Number(v))))].sort((a, b) => a - b)
  if (!ns.length) return []
  return [h.withValue(() => ({ note: ns[i % ns.length] + 12 * Math.floor(i / ns.length) + shift }))]
}))`;

export const breathe = {
  type: 'breathe',
  name: 'BREATHE',
  title: 'Self-Playing Chord',
  category: 'Sound',
  hp: 18,
  description: 'A chord that plays itself: up to 8 voices, each one a long note that swells in, holds, fades away, rests and comes back on its own slow loop. The loops are all a little different, so the chord keeps changing its shape and never quite repeats (lovely under ambient, trip hop, film score). The lights show how loud each voice is right now. VOICES is how many, BREATH how long one voice\'s loop is (in bars), FILL how much of that loop it is sounding (low = sparse, mostly silence; high = a full, overlapping pad). DRIFT makes the loops different lengths: at 0 they all breathe at the same pace, turned up they slide in and out of step. ROOT and MOOD pick the chord (DREAMY, BRIGHT, HOPEFUL, FLOATY and HOLLOW sound open and warm; MELLOW, SAD and NIGHT are darker), OCT how high it sits; voices past the chord\'s notes go up an octave. Patch a CHORDS (CHORD out) into PITCH to make it follow your progression instead: every voice picks its note from the chord playing at the moment it swells in. SOUND picks what the voices are: a plain synth wave, a sustained instrument (strings, choir, pads, organ, horn: these hold for the whole swell), or a struck one marked RINGS (e-piano, vibes, celesta, music box, harp: each swell becomes a soft note that rings out and dies away). TONE darkens it, DETUNE spreads the voices a few cents apart for a lush chorus, WIDTH spreads them across the stereo field.',
  params: {
    voices: { kind: 'knob', label: 'VOICES', min: 1, max: 8, default: 5, step: 1, structural: true },
    breath: { kind: 'knob', label: 'BREATH', min: 2, max: 32, default: 8, step: 1, unit: 'bars', structural: true },
    fill: { kind: 'knob', label: 'FILL', min: 0.15, max: 0.95, default: 0.55, structural: true },
    drift: { kind: 'knob', label: 'DRIFT', min: 0, max: 1, default: 0.6, size: 'sm', structural: true },
    root: { kind: 'select', label: 'ROOT', options: ROOTS, default: 'C', structural: true },
    mood: { kind: 'rotary', label: 'MOOD', options: BREATHE_MOODS.map(({ v, l }) => ({ v, l })), default: 'dreamy', structural: true },
    octave: { kind: 'knob', label: 'OCT', min: 2, max: 5, default: 3, step: 1, size: 'sm', structural: true },
    wave: { kind: 'select', label: 'SOUND', options: SOUNDS, default: 'triangle', structural: true },
    tone: { kind: 'knob', label: 'TONE', min: 200, max: 8000, default: 1800, curve: 'log', size: 'sm', unit: 'Hz' },
    detune: { kind: 'knob', label: 'DETUNE', min: 0, max: 25, default: 8, size: 'sm', unit: 'ct', structural: true },
    width: { kind: 'knob', label: 'WIDTH', min: 0, max: 1, default: 0.7, size: 'sm', structural: true },
    level: { kind: 'knob', label: 'LEVEL', min: 0, max: 1.5, default: 0.7, size: 'sm' },
  },
  inputs: { pitch: { type: 'pitch', label: 'PITCH' } },
  outputs: { out: { type: 'pattern', label: 'OUT' } },
  layout: [['widget:breatheLights'], ['voices', 'breath', 'fill'], ['root', 'wave'], ['mood', 'drift', 'octave', 'tone'], ['detune', 'width', 'level', 'in:pitch', 'out:out']],
  compile(ctx) {
    const p = ctx.p;
    const plan = breathePlan(p);
    const follow = ctx.in('pitch');
    ctx.meta({ plan, follow: !!follow });
    if (follow) ctx.prelude('breatheNote', FOLLOW_HELPER);
    const secs = 240 / ctx.global.bpm; // one bar in seconds
    const voices = plan.map((v, i) => {
      const steps = `${Math.round(v.hold * 4)} ~@${Math.round((v.period - v.hold) * 4)}`;
      let e;
      if (follow) {
        const gate = miniExpr(`x@${steps}`).call('slow', exact(v.period));
        e = fn('breatheNote', follow, num(i, 0), num((p.octave - 3) * 12 + v.cents / 100, 2), gate.call('late', exact(v.offset)));
      } else {
        e = fn('note', mini(`${Number((v.midi + v.cents / 100).toFixed(2))}@${steps}`)).call('slow', exact(v.period)).call('late', exact(v.offset));
      }
      const fade = num(v.fade * secs, 2);
      return e.call('attack', fade).call('decay', num(0)).call('sustain', num(1)).call('release', fade).call('pan', num(v.pan, 2));
    });
    let out = voices.length === 1 ? voices[0] : fn('stack', ...voices);
    out = out.call('s', mini(p.wave)).call('lpf', num(Math.round(p.tone), 0))
      .call('gain', num((p.level ?? 0.7) / Math.sqrt(Math.max(1, plan.length / 2)), 2));
    return { out };
  },
};
