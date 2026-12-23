// Audio engine: Strudel REPL, the strudel.cc sample prebake, transport, and the
// hardware-side output stage (master volume / mute / analysers for the scope).
import {
  aliasBank, getAudioContext, getSuperdoughAudioController, initAudio, registerZZFXSounds, samples, soundMap, superdough,
  webaudioOutput,
} from '@strudel/webaudio';
import { initStrudel } from './strudel.js';
import { busFxEvents, compReduction, fridgeReset, fridgeState, fridgeToggle, installDoors, loadForge, pruneComps, routeComp, routeTape, stutterOff, stutterOn, stutterState } from './forge-audio.js';

export { compReduction, fridgeReset, fridgeState, fridgeToggle, stutterState };
import { noteOut, resetMeter, startMeter } from './perfmeter.js';
import { registerSoundfonts } from '@strudel/soundfonts';
import dirtSubset from './dirt-subset.json';

const CDN = 'https://strudel.b-cdn.net';

let repl = null;
let audioInit = null;
let ready = null;
let playing = false;
let lastCode = '';
let evaluatedCode = ''; // the code the scheduler is actually playing (setCode is debounced)
let pending = null;
let timer = null;
const listeners = new Set();
const state = { error: null, loading: true };

function emit() {
  for (const fn of listeners) fn({ playing, ...state });
}
export const onEngine = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const isPlaying = () => playing;

// Same sample universe as strudel.cc, so every name in generated code exists there too.
async function prebake() {
  await Promise.all([
    registerZZFXSounds(),
    registerSoundfonts(),
    samples(`${CDN}/piano.json`, `${CDN}/piano/`, { prebake: true }),
    samples(`${CDN}/vcsl.json`, `${CDN}/VCSL/`, { prebake: true }),
    samples(`${CDN}/tidal-drum-machines.json`, `${CDN}/tidal-drum-machines/machines/`, { prebake: true, tag: 'drum-machines' }),
    samples(`${CDN}/uzu-drumkit.json`, `${CDN}/uzu-drumkit/`, { prebake: true, tag: 'drum-machines' }),
    samples(`${CDN}/uzu-wavetables.json`, `${CDN}/uzu-wavetables/`, { prebake: true }),
    samples(`${CDN}/mridangam.json`, `${CDN}/mrid/`, { prebake: true, tag: 'drum-machines' }),
    samples(dirtSubset, `${CDN}/Dirt-Samples/`, { prebake: true }),
  ]);
  await aliasBank(`${CDN}/tidal-drum-machines-alias.json`);
}

// MIDI OUT's notes go here instead of to the audio engine. A hook, so that players without MIDI
// (the Tracks site) don't load any of it: they just skip those notes.
let noteSink = null;
export const setNoteSink = (fn) => (noteSink = fn);

export function boot() {
  if (ready) return ready;
  ready = initStrudel({
    prebake,
    // every event passes here on its way to superdough: TAPE's tape loops get wired up from it
    // (again once superdough has made the note's orbit, the very first time an orbit is used)
    defaultOutput: (hap, ...rest) => {
      if (hap.value?.bfmidi != null) return noteSink?.(hap.value, rest[1], rest[3]);
      const send = (h) => {
        const tape = h.value?.bus != null;
        routeComp(h.value); // COMP: puts this note's orbit through its compressor
        if (tape) routeTape(h.value);
        noteOut(rest[3], rest[1], h.value); // load meter: voices + late notes (rest = deadline, duration, cps, t)
        const done = webaudioOutput(h, ...rest);
        if (tape) Promise.resolve(done).then(() => routeTape(h.value), () => {});
        return done;
      };
      // FRIDGE / HALO: notes going through one are also sent into its worklet (sometimes as a silent copy)
      const frozen = busFxEvents(hap.value, rest[3]);
      return frozen ? Promise.all(frozen.map((v) => send(hap.withValue(() => v)))) : send(hap);
    },
    onEvalError: (e) => {
      state.error = e?.message ?? String(e);
      emit();
    },
    afterEval: ({ code }) => {
      evaluatedCode = code;
      pruneComps(code);
      if (state.error) {
        state.error = null;
        emit();
      }
    },
  }).then((r) => {
    repl = r;
    state.loading = false;
    emit();
    return r;
  });
  return ready;
}

// Must be called from inside a user gesture (the splash buttons / PLAY).
export async function unlockAudio() {
  const ctx = getAudioContext();
  if (ctx.state !== 'running') await ctx.resume();
  await (audioInit ??= initAudio()); // loads the AudioWorklets (supersaw, crush, ...)
  await loadForge(); // Bonfire-only sounds (STRING, ...)
  await boot();
  installDoors(); // before the first note makes an orbit
  attachOutputStage();
  startMeter();
}

async function evaluateNow(code) {
  if (!repl) return;
  try {
    await repl.evaluate(code, true);
  } catch (e) {
    state.error = e.message;
    emit();
  }
}

// Debounced so a knob drag re-evaluates ~12x a second, not on every pixel.
export function setCode(code, { immediate = false } = {}) {
  lastCode = code;
  if (!playing) return;
  pending = code;
  if (immediate) {
    clearTimeout(timer);
    timer = null;
    evaluateNow(pending);
    return;
  }
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    evaluateNow(pending);
  }, 80);
}

export async function play() {
  await unlockAudio();
  playing = true;
  resetMeter();
  emit();
  await evaluateNow(lastCode);
}

export function stop() {
  playing = false;
  repl?.stop();
  emit();
}

export const togglePlay = () => (playing ? stop() : play());

// Current position in cycles (fractional), or null when stopped.
export function now() {
  if (!playing || !repl) return null;
  try {
    return repl.scheduler.now();
  } catch {
    return null;
  }
}

// Source ranges [start, end] (character offsets into `code`) of the mini-notation
// steps sounding right now, for highlighting the code view. Empty unless `code` is
// what's playing, since the offsets point into the evaluated string.
export function activeRanges(code) {
  const t = now();
  const pat = repl?.scheduler.pattern;
  if (t == null || !pat || code !== evaluatedCode) return [];
  const out = [];
  try {
    for (const hap of pat.queryArc(t, t + 1e-4)) {
      if (!hap.whole || hap.whole.begin > t || hap.whole.end <= t) continue;
      for (const loc of hap.context?.locations ?? []) out.push([loc.start, loc.end]);
    }
  } catch {
    return [];
  }
  return out;
}

// AudioContext time at which the next bar (cycle) starts sounding, mirroring the
// scheduler's own targetTime maths. Waits for the scheduler's first tick after PLAY.
export async function nextBarTime() {
  const sch = repl?.scheduler;
  if (!playing || !sch) return null;
  for (let i = 0; i < 100 && !sch.num_ticks_since_cps_change; i++) await new Promise((r) => setTimeout(r, 20));
  const at = (c) => (c - sch.num_cycles_at_cps_change) / sch.cps + sch.seconds_at_cps_change + sch.latency;
  const t = getAudioContext().currentTime + 0.05;
  let c = Math.max(0, Math.floor(sch.now()));
  while (at(c) < t) c++;
  return at(c);
}

// The scheduler's cycle -> AudioContext-time map (same maths as nextBarTime), or
// null while stopped or before its first tick. For MIDI clock out.
export function cycleClock() {
  const sch = repl?.scheduler;
  if (!playing || !sch?.started || !sch.num_ticks_since_cps_change) return null;
  const base = sch.num_cycles_at_cps_change, sec = sch.seconds_at_cps_change + sch.latency, cps = sch.cps;
  return { at: (c) => (c - base) / cps + sec, cycleAt: (t) => (t - sec) * cps + base, cps };
}

// Audition a single sound from the library.
export async function audition(value) {
  await unlockAudio();
  const ctx = getAudioContext();
  superdough({ n: 0, gain: 0.9, ...value }, ctx.currentTime + 0.05, 0.5);
}

export const listSounds = () => soundMap.get();

// ---- output stage (outside the pattern = outside the generated code) ----
const stage = { node: null, splitter: null, mono: null, left: null, right: null, gainDb: 0, muted: false };

function attachOutputStage() {
  const ctrl = getSuperdoughAudioController();
  const node = ctrl.output.destinationGain;
  if (!node || node === stage.node) return;
  const ctx = getAudioContext();
  stage.node = node;
  stage.mono = ctx.createAnalyser();
  stage.mono.fftSize = 2048;
  stage.mono.minDecibels = -90; // spectrum scope range; a full mix sits well inside it
  stage.mono.maxDecibels = -6;
  stage.left = ctx.createAnalyser();
  stage.right = ctx.createAnalyser();
  stage.left.fftSize = stage.right.fftSize = 1024;
  stage.splitter = ctx.createChannelSplitter(2);
  node.connect(stage.mono);
  node.connect(stage.splitter);
  stage.splitter.connect(stage.left, 0);
  stage.splitter.connect(stage.right, 1);
  applyGain();
}

function applyGain() {
  if (!stage.node) return;
  const g = stage.muted ? 0 : 10 ** (stage.gainDb / 20);
  stage.node.gain.setTargetAtTime(g, getAudioContext().currentTime, 0.02);
}

export function setMaster(db, muted) {
  stage.gainDb = db;
  stage.muted = muted;
  applyGain();
}

// superdough can rebuild its output on reset; re-tap when that happens.
export function analysers() {
  if (stage.node && getSuperdoughAudioController().output.destinationGain !== stage.node) attachOutputStage();
  return stage.node ? stage : null;
}

export { lastCode };

// STUTTER's button. Off -> starts on the next RATE grid line (so the repeats sit on the beat) and
// runs for `span` cycles (0 = until pressed again); on -> stops. rate / span are in cycles (bars).
export function stutterPress(id, rate, span) {
  if (stutterState(id) !== 'off') return stutterOff(id);
  const ck = cycleClock();
  if (!ck) return;
  const start = Math.ceil(ck.cycleAt(getAudioContext().currentTime + 0.02) / rate) * rate;
  stutterOn(id, rate / ck.cps, span / ck.cps, ck.at(start));
}
