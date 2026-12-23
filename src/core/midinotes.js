// MIDI notes OUT: plays the notes that reach a MIDI OUT module on a hardware (or virtual) synth.
// The module tags its notes (modules/midiout.js); the engine hands tagged notes to us instead of
// to the audio engine. Which device gets them lives in localStorage, not in the patch: it is this
// computer's wiring. Every note that is on is remembered until its note-off went out, because a
// lost note-off leaves the synth droning.
import { noteToMidi } from '@strudel/core';
import * as engine from './engine.js';
import { clockPrefs, toPerf } from './midiclock.js';
import { midiOutput, midiState, onMidiState } from './midi.js';
import { midiToNote } from './music.js';
import { getPatch, subscribe } from './store.js';
import { getAudioContext } from '@strudel/webaudio';

const KEY = 'bonfire.midi.notes';
const AHEAD = 120; // ms: note-offs are handed over this early, with their exact time on them
const POLL = 20; // ms

// port = what every MIDI OUT uses unless it has its own in `own` { moduleId: port }
let prefs = { port: null, own: {} };
try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* ignore */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* ignore */ } };

export const notesPort = () => prefs.port;
export const ownPort = (id) => prefs.own[id] ?? null;
export const defaultPort = () => prefs.port ?? clockPrefs().port; // nothing picked: where the clock goes
const portOf = (id) => ownPort(id) ?? defaultPort();

export function setNotesPort(port) {
  release();
  prefs.port = port || null;
  save();
}
export function setOwnPort(id, port) {
  release((n) => n.id === id);
  if (port) prefs.own[id] = port;
  else delete prefs.own[id];
  save();
}

let active = []; // { id, out, ch, note, on, off (performance.now() times), sent: note-off handed over }
const heard = new Map(); // module id -> its latest notes / chords [{ on, notes }], for the display

// A port that was just unplugged throws: nothing left to tell it.
function send(out, bytes, at) {
  try { out.send(bytes, at); } catch { /* gone */ }
}
function sendOff(n, at) {
  n.sent = true;
  n.off = at;
  send(n.out, [0x80 | n.ch, n.note, 0], at);
}

// Let go of every held note (that matches), now.
function release(match = () => true) {
  const now = performance.now();
  // a note handed over a moment ago may not have started yet: its off must come after its on
  for (const n of active) if (!n.sent && match(n)) sendOff(n, Math.max(now, n.on + 1));
}

const midiNote = (v) => (typeof v === 'string' ? noteToMidi(v) : Number(v));

function play(value, seconds, t) {
  const v = value;
  if (!engine.isPlaying() || v.note == null || Number(v.gain ?? 1) <= 0 || Number(v.postgain ?? 1) <= 0) return;
  const [id, ...set] = String(v.bfmidi).split('|');
  const [ch, oct, vel, len] = set[0].split(':').map(Number);
  let note;
  try { note = Math.round(midiNote(v.note)) + oct * 12; } catch { return; }
  if (!(note >= 0 && note <= 127)) return;
  const now = performance.now();
  const on = Math.max(now, toPerf(getAudioContext(), t));
  const list = heard.get(id) ?? [];
  const prev = list[list.length - 1];
  if (prev && Math.abs(prev.on - on) < 5) prev.notes.add(note);
  else heard.set(id, [...list.slice(-15), { on, notes: new Set([note]) }]); // some are still in the future
  const out = midiOutput(portOf(id));
  if (!out) return;
  // the same key again while it is still down: lift it first
  for (const n of active) if (!n.sent && n.out === out && n.ch === ch - 1 && n.note === note) sendOff(n, Math.max(now, on - 1));
  const velocity = Math.min(127, Math.max(1, Math.round(vel * Number(v.velocity ?? 1))));
  send(out, [0x90 | (ch - 1), note, velocity], on);
  active.push({ id, out, ch: ch - 1, note, on, off: on + Math.max(10, seconds * 1000 * len), sent: false });
}
engine.setNoteSink(play);

setInterval(() => {
  if (!active.length) return;
  const now = performance.now();
  for (const n of active) if (!n.sent && n.off <= now + AHEAD) sendOff(n, Math.max(now, n.off));
  active = active.filter((n) => !n.sent || n.off > now);
}, POLL);

// ---- everything that can strand a note ----
engine.onEngine((s) => !s.playing && release());
onMidiState((s) => !s.enabled && release()); // the ports still work for this last message
addEventListener('pagehide', () => active.length && panic());
subscribe((kind, info) => {
  if (!active.length) return;
  if (kind === 'reset' && info?.load) return release();
  const { modules, cables } = getPatch();
  const alive = new Set(modules.filter((m) => m.type === 'midiout' && !m.params.mute && cables.some((c) => c.to.m === m.id)).map((m) => m.id));
  release((n) => !alive.has(n.id));
});

// PANIC: all notes and all sound off, on every channel of every port notes may go to.
export function panic() {
  release();
  const ports = new Set([defaultPort(), ...Object.values(prefs.own)].map(midiOutput).filter(Boolean));
  for (const n of active) ports.add(n.out);
  const at = performance.now() + 1;
  for (const out of ports) for (let ch = 0; ch < 16; ch++) for (const cc of [123, 120]) send(out, [0xb0 | ch, cc, 0], at);
  return ports.size;
}

// What the module's screen shows.
export function midiOutInfo(id) {
  const s = midiState();
  const port = portOf(id);
  const now = performance.now();
  const cur = heard.get(id)?.filter((x) => x.on <= now).pop(); // the one sounding, not the ones queued
  const names = cur ? [...cur.notes].sort((a, b) => a - b).map((n) => midiToNote(n).toUpperCase()) : null;
  return {
    status: !s.supported || !s.secure ? 'NO MIDI HERE' : !s.enabled ? 'MIDI OFF' : !port ? 'PICK DEVICE' : !midiOutput(port) ? 'NOT PLUGGED IN' : null,
    port,
    notes: engine.isPlaying() && names ? names.join(' ') : '',
    on: active.some((n) => n.id === id && n.on <= now && n.off > now),
  };
}
