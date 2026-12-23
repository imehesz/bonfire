// MIDI OUT: an end point like PAGE OUT, but its notes go to a synth outside the browser. It only
// tags the notes; core/midinotes.js sends them, on the device picked on this computer.
import { register } from '@strudel/core';
import { str } from '../core/expr.js';

const plain = (x) => String(x?.firstCycle ? x.firstCycle()[0]?.value : x); // Strudel wraps arguments in patterns

register('bfmidi', (id, set, pat) => {
  // Strudel reads 'a:b:c' as a list, which prints with commas: back to colons
  const tag = `${plain(id)}|${plain(set).replace(/,/g, ':')}`;
  return pat.withValue((v) => (typeof v === 'object' && v !== null ? { ...v, bfmidi: tag } : v));
}, false);

export const midiout = {
  type: 'midiout',
  name: 'MIDI OUT',
  title: 'Notes to a Hardware Synth',
  category: 'Bonfire Only',
  strudel: false,
  hp: 8,
  description: 'Plays a synth outside the computer. Patch notes into IN (MELODY, CHORDS, ARP, TURING, CHAIN…) and any synth or drum machine connected by MIDI plays them in time with Bonfire. Turn MIDI on, then click the screen to pick the device. CHANNEL has to match the channel the synth listens on. OCTAVE shifts the notes, VELOCITY is how hard they are hit, LENGTH how much of each note is held: low = short and plucky, all the way up = connected. MUTE silences it. The screen shows the notes as they go out. The synth makes the sound, so OUTPUT, effects, MIXER levels and REC do not touch it; to hear a Bonfire sound along with it, patch the same notes into a VOICE as well. If the synth is early or late, use Offset in the MIDI panel. Drum sounds (BEATS, SEQ-16) have no notes, so they send nothing. If a note ever hangs, click the screen and pick PANIC.',
  params: {
    channel: { kind: 'knob', label: 'CHANNEL', min: 1, max: 16, step: 1, default: 1 },
    octave: { kind: 'knob', label: 'OCTAVE', min: -4, max: 4, step: 1, default: 0 },
    velocity: { kind: 'knob', label: 'VELOCITY', min: 1, max: 127, step: 1, default: 100 },
    length: { kind: 'knob', label: 'LENGTH', min: 0.05, max: 1, default: 0.9 },
    mute: { kind: 'toggle', label: 'MUTE', default: false },
  },
  inputs: { in: { type: 'pattern', label: 'IN' } },
  outputs: {},
  layout: [['widget:midiOut'], ['channel', 'octave'], ['velocity', 'length'], ['mute'], ['in:in']],
  compile(ctx) {
    const e = ctx.in('in');
    const p = ctx.p;
    if (!e || p.mute) return { main: null };
    return { main: e.call('bfmidi', str(ctx.id), str(`${p.channel}:${p.octave}:${p.velocity}:${Number(p.length.toFixed(2))}`)) };
  },
};
