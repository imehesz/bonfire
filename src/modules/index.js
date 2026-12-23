// Module registry. Every module follows the ModuleDefinition shape:
// { type, name, title, category, hp, description, params, inputs, outputs,
//   layout, compile(ctx) -> { [outputId]: value } }
// See README.md "Writing a module" for the full contract.
import { arp, beats, chain, chords, clock, euclid, harmony, melody, octave, seq, turing } from './sources.js';
import { chopper, drone, sampler, theremin, voice } from './voices.js';
import { acid, comp, drum, fm4, fold, fridge, grain, growl, halo, hoover, mirage, modal, reso, scorch, string, stutter, vector } from './forge.js';
import { duck, fenv, filter, fx, khaoz, lfo, mixer, output, pageout, tape, vandal, vintage } from './processors.js';
import { drift, tide } from './time.js';
import { terrain } from './terrain.js';
import { fork } from './fork.js';
import { logic } from './logic.js';
import { breathe } from './breathe.js';
import { gears } from './gears.js';
import { talk } from './talk.js';
import { swirl } from './swirl.js';
import { automation } from './automation.js';
import { cvtools } from './cvtools.js';
import { midiout } from './midiout.js';

export const MODULES = Object.fromEntries(
  [clock, gears, chain, tide, drift, seq, beats, terrain, euclid, fork, logic, melody, arp, chords, turing, octave, harmony, voice, drone, breathe, theremin, sampler, chopper, vandal, filter, fenv, fx, vintage, talk, swirl, tape, fridge, halo, stutter, mirage, scorch, reso, comp, lfo, khaoz, automation, cvtools, duck, mixer, output, pageout, midiout, string, growl, fold, acid, modal, hoover, drum, grain, fm4, vector].map((m) => [m.type, m]),
);

export const CATEGORY_ORDER = ['Time', 'Rhythm', 'Pitch', 'Sound', 'Mangle', 'Shape', 'Modulate', 'Mix', 'Bonfire Only'];

// Modules with `strudel: false` make sounds strudel.cc doesn't have (Bonfire's own DSP).
export const isStrudel = (type) => MODULES[type]?.strudel !== false;

export function defaultParams(type) {
  const def = MODULES[type];
  const out = {};
  for (const [k, p] of Object.entries(def.params)) out[k] = structuredClone(p.default);
  return out;
}

// An output can feed an input of the same type; note patterns also play as sound.
export function compatible(outType, inType) {
  return outType === inType || (outType === 'pitch' && inType === 'pattern');
}
