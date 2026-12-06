// Random patch generator: DEMOS -> Random Patch. A genre recipe rolls the dice
// inside musical rails (tempo range, scale, chord progression, drum groove, sounds),
// then the builder wires a small rack (max 10 modules) that is always in key:
//   CLOCK, drums, bass MELODY -> VOICE, top line -> VOICE, [pad, FX, FILTER/LFO], MIXER, OUTPUT.
// Every module used is Strudel-compatible, so a roll can be exported to strudel.cc.
import { MODULES } from '../modules/index.js';
import { ROOTS } from './music.js';
import { randomName } from './names.js';

const MAX_MODULES = 10;
const ROW_HP = 96;
const CABLE_COLORS = ['#2ec4d6', '#e8483b', '#f2c230', '#5bc864', '#f28c28', '#b06ce0'];

// ---------------------------------------------------------------- dice
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rnd = Math.random;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (p) => rnd() < p;
const between = (a, b, digits = 2) => Number((a + rnd() * (b - a)).toFixed(digits));
const intBetween = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const Z = (...on) => Array.from({ length: 16 }, (_, i) => (on.includes(i) ? 1 : 0));
const FOUR = [0, 4, 8, 12];
const OFF8 = [2, 6, 10, 14];
const EIGHTHS = [0, 2, 4, 6, 8, 10, 12, 14];
const ODD16 = [1, 3, 5, 7, 9, 11, 13, 15];
const ALL16 = [...Array(16).keys()];

// ---------------------------------------------------------------- harmony
// Progressions per scale as 0-based scale degrees; each list skips the scale's
// diminished / augmented chords so every chord sounds settled.
const PROGRESSIONS = {
  minor: {
    4: [[0, 5, 2, 6], [0, 5, 3, 4], [0, 3, 6, 2], [0, 6, 5, 6], [0, 5, 6, 0], [0, 3, 4, 3], [0, 2, 6, 5]],
    2: [[0, 5], [0, 3], [0, 6], [0, 2]],
  },
  dorian: { 4: [[0, 3, 0, 3], [0, 6, 3, 0], [0, 3, 6, 3], [0, 4, 3, 0], [0, 1, 3, 0]], 2: [[0, 3], [0, 6], [0, 1]] },
  phrygian: { 4: [[0, 1, 0, 6], [0, 1, 5, 1], [0, 5, 6, 1], [0, 6, 1, 0]], 2: [[0, 1], [0, 6]] },
  'harmonic minor': { 4: [[0, 3, 4, 0], [0, 5, 3, 4], [0, 5, 4, 4], [0, 3, 5, 4]], 2: [[0, 4], [0, 3]] },
  major: { 4: [[0, 4, 5, 3], [0, 5, 3, 4], [0, 3, 4, 3], [5, 3, 0, 4], [0, 3, 0, 4]], 2: [[0, 3], [0, 4], [0, 5]] },
  mixolydian: { 4: [[0, 6, 3, 0], [0, 6, 0, 3], [0, 3, 6, 0], [0, 4, 6, 3]], 2: [[0, 6], [0, 3]] },
  lydian: { 4: [[0, 1, 0, 1], [0, 1, 5, 4], [0, 1, 4, 0]], 2: [[0, 1]] },
};
const SCALE_NAME = { minor: 'minor', dorian: 'dorian', phrygian: 'phrygian', 'harmonic minor': 'harmonic minor', major: 'major', mixolydian: 'mixolydian', lydian: 'lydian' };
const MAJORISH = new Set(['major', 'mixolydian', 'lydian']);

// Clock jack for a step length (in bars).
const CLOCK_JACK = { 0.0625: 'x4', 0.125: 'x2', 0.25: 'd1', 0.5: 'd2', 1: 'd4', 2: 'd8' };

// ---------------------------------------------------------------- drums
// Lanes: [sound, steps, level]. cp/rim only on kits that are known to have them.
const GROOVES = {
  house: { lanes: [['bd', FOUR], ['cp', [4, 12]], ['oh', OFF8, 0.55], ['hh', ODD16, 0.45]], ghosts: [3, 11, 14] },
  techno: { lanes: [['bd', FOUR], ['rim', [3, 6, 11, 14], 0.6], ['hh', ALL16, 0.45], ['oh', OFF8, 0.5]], ghosts: [7, 15] },
  disco: { lanes: [['bd', FOUR], ['sd', [4, 12]], ['oh', OFF8, 0.55], ['hh', ODD16, 0.4]], ghosts: [] },
  backbeat: { lanes: [['bd', [0, 8, 10]], ['sd', [4, 12]], ['hh', EIGHTHS, 0.5], ['oh', [14], 0.5]], ghosts: [3, 7, 15] },
  eighties: { lanes: [['bd', [0, 8]], ['sd', [4, 12]], ['hh', ALL16, 0.4], ['oh', [6], 0.45]], ghosts: [10, 11, 14] },
  darkwave: { lanes: [['bd', FOUR], ['sd', [4, 12]], ['hh', ALL16, 0.4], ['oh', [14], 0.5]], ghosts: [] },
  boombap: { lanes: [['bd', [0, 7, 10]], ['sd', [4, 12]], ['hh', EIGHTHS, 0.5], ['oh', [15], 0.35]], ghosts: [3, 9, 13] },
  halftime: { lanes: [['bd', [0, 3, 10]], ['sd', [8]], ['hh', EIGHTHS, 0.45]], ghosts: [6, 13] },
  dnb: { lanes: [['bd', [0, 10]], ['sd', [4, 12]], ['hh', EIGHTHS, 0.5], ['oh', [14], 0.4]], ghosts: [7, 13] },
  breaks: { lanes: [['bd', [0, 2, 10]], ['sd', [4, 12]], ['hh', EIGHTHS, 0.5], ['oh', [7], 0.4]], ghosts: [6, 9, 15] },
  ambient: { lanes: [['rim', [6, 14], 0.5], ['hh', [2, 10], 0.3]], ghosts: [11] },
};
// TERRAIN's 5 columns: 4otf / disco / backbeat / broken / halftime.
const TERRAIN_X = { house: 0, techno: 0, disco: 0.25, backbeat: 0.5, eighties: 0.5, darkwave: 0, boombap: 0.75, halftime: 1, dnb: 0.75, breaks: 0.75 };
const CP_RIM_BANKS = new Set(['RolandTR909', 'RolandTR808', 'RolandTR707']);

function drumGrid(name, bank) {
  const g = GROOVES[name];
  const lanes = g.lanes.map(([s, steps, lvl]) => {
    // kits without a clap/rim get a snare / closed hat in that lane
    if (!CP_RIM_BANKS.has(bank) && (s === 'cp' || s === 'rim')) s = s === 'cp' ? 'sd' : 'hh';
    return { s, steps: [...steps], lvl: lvl ?? 1 };
  });
  // a little variation: maybe one ghost kick, maybe drop or add a hat
  if (g.ghosts.length && chance(0.6)) lanes[0].steps.push(pick(g.ghosts));
  const hat = lanes.find((l) => l.s === 'hh');
  if (hat && chance(0.3)) hat.steps = hat.steps.filter((x) => x !== pick(hat.steps));
  while (lanes.length < 4) lanes.push({ s: null, steps: [], lvl: 1 }); // empty lane keeps its default sound
  const p = { grid: lanes.map((l) => Z(...l.steps)), bank };
  lanes.forEach((l, i) => {
    if (l.s) p[`lane${i}`] = l.s;
    if (l.lvl !== 1) p[`level${i}`] = l.lvl;
  });
  return p;
}

// ---------------------------------------------------------------- bass
// One token per step inside a chord: r = root, o = octave up, f = fifth, - = rest.
// Keyed by steps-per-chord (4 / 8 / 16).
const BASS_LINES = {
  sustain: { 4: ['r---', 'r--r'], 8: ['r-------', 'r-----r-'], 16: ['r-------r-------'] },
  walk: { 4: ['r-f-', 'r-rf', 'rrrf'], 8: ['r-r-f-o-', 'r--rr-f-'], 16: ['r-r-f-o-r-r-f-r-'] },
  straight: { 4: ['rrrr'], 8: ['rrrrrrrr', 'rrrrrrro'], 16: ['rrrrrrrrrrrrrrrr'] },
  offbeat: { 4: ['-r-r'], 8: ['-r-r-r-r', '-r-r-rro'], 16: ['-r-r-r-r-r-r-r-r'] },
  octave: { 4: ['roro'], 8: ['rorororo', 'r-ororo-'], 16: ['rorororororororo'] },
  rolling: { 4: ['-rrr'], 8: ['-rrr-rrr'], 16: ['-rrr-rrr-rrr-rrr', 'r-rr-rr-r-rr-rro'] },
  syncopated: { 4: ['r--r'], 8: ['r--r--r-', 'r--r-r-o'], 16: ['r--r--r---r--rf-', 'r--r--r-r--r--o-'] },
};
const OFFSET = { r: 0, o: 7, f: 4 };

function bassMelody(prog, k, style) {
  const line = pick(BASS_LINES[style][k] ?? BASS_LINES.sustain[k]);
  const degrees = [];
  const gates = [];
  for (let i = 0; i < 16; i++) {
    const t = line[i % k];
    degrees.push(t === '-' ? 0 : prog[Math.floor(i / k)] + OFFSET[t]);
    gates.push(t === '-' ? 0 : 1);
  }
  return { degrees, gates };
}

// Acid: one chord, 16 sixteenths of root / octave / neighbour notes with slides of rests.
function acidMelody() {
  const degrees = [];
  const gates = [];
  for (let i = 0; i < 16; i++) {
    const on = i % 4 === 0 || chance(0.65);
    degrees.push(on ? pick([0, 0, 0, 7, 7, 2, 3, 4, 6, 9]) : 0);
    gates.push(on ? 1 : 0);
  }
  return { degrees, gates };
}

// ---------------------------------------------------------------- lead
// 16 steps over the whole progression: chord tones on the strong steps, stepwise
// passing notes between them, a chord tone to land on.
function leadMelody(prog, k, density) {
  const strongEvery = Math.max(2, k / 2);
  const degrees = [];
  const gates = [];
  let prev = prog[0] + pick([0, 2, 4]) + 2;
  for (let i = 0; i < 16; i++) {
    const root = prog[Math.floor(i / k)];
    const strong = i % strongEvery === 0;
    let on = strong ? chance(0.9) : chance(density);
    if (i === 0) on = true;
    let d;
    if (strong) {
      // nearest chord tone (in either octave) to where the line already is
      const tones = [0, 2, 4, 7, 9, 11].map((x) => root + x).filter((x) => x <= 14);
      d = tones.reduce((a, b) => (Math.abs(b - prev) < Math.abs(a - prev) ? b : a));
      if (chance(0.25)) d = pick(tones);
    } else {
      d = prev + pick([-1, 1, -1, 1, -2, 2, 0]);
    }
    d = Math.max(0, Math.min(14, d));
    degrees.push(on ? d : 0);
    gates.push(on ? 1 : 0);
    if (on) prev = d;
  }
  // last note before the loop comes round: a chord tone of the last chord
  const last = gates.lastIndexOf(1);
  const lastRoot = prog[prog.length - 1];
  if (last > 0) degrees[last] = Math.min(14, lastRoot + pick([0, 2, 4]) + (degrees[last] > 7 ? 7 : 0));
  return { degrees, gates };
}

// ---------------------------------------------------------------- sounds
const S = (sound, extra = {}) => ({ mode: 'sample', sound, release: 0.5, ...extra });
const W = (wave, extra = {}) => ({ mode: 'synth', wave, ...extra });
const BASS_V = {
  saw: W('sawtooth', { decay: 0.2, sustain: 0.4, release: 0.1, level: 0.75 }),
  pluck: W('sawtooth', { decay: 0.12, sustain: 0, release: 0.05, level: 0.85 }),
  square: W('square', { decay: 0.2, sustain: 0.5, release: 0.1, level: 0.6 }),
  sub: W('sine', { sustain: 1, release: 0.2, level: 1 }),
  tri: W('triangle', { sustain: 0.9, release: 0.2, level: 1 }),
  super: W('supersaw', { decay: 0.15, sustain: 0.3, release: 0.1, level: 0.5 }),
  finger: S('gm_electric_bass_finger', { release: 0.2, level: 1 }),
  upright: S('gm_acoustic_bass', { release: 0.3, level: 1 }),
  synthbass: S('gm_synth_bass_1', { release: 0.2, level: 0.9 }),
};
const LEAD_V = {
  square: W('square', { decay: 0.2, sustain: 0.5, release: 0.2, level: 0.45 }),
  saw: W('sawtooth', { decay: 0.25, sustain: 0.5, release: 0.25, level: 0.45 }),
  supersaw: W('supersaw', { decay: 0.2, sustain: 0.5, release: 0.3, level: 0.35 }),
  pluck: W('sawtooth', { decay: 0.15, sustain: 0, release: 0.1, level: 0.55 }),
  pulse: W('pulse', { decay: 0.2, sustain: 0.4, release: 0.2, level: 0.45 }),
  tri: W('triangle', { decay: 0.3, sustain: 0.6, release: 0.3, level: 0.7 }),
  vibes: S('vibraphone', { release: 0.8, level: 0.8 }),
  marimba: S('marimba', { release: 0.4, level: 0.9 }),
  kalimba: S('kalimba', { release: 0.5, level: 0.9 }),
  epiano: S('gm_epiano1', { release: 0.6, level: 0.7 }),
  piano: S('piano', { release: 0.8, level: 0.7 }),
  musicbox: S('gm_music_box', { release: 0.8, level: 0.7 }),
  celesta: S('gm_celesta', { release: 0.8, level: 0.7 }),
  glock: S('glockenspiel', { release: 0.6, level: 0.6 }),
  steel: S('gm_steel_drums', { release: 0.5, level: 0.7 }),
  flute: S('gm_flute', { release: 0.4, level: 0.7 }),
  sax: S('gm_alto_sax', { release: 0.3, level: 0.6 }),
  brass: S('gm_synth_brass_1', { release: 0.3, level: 0.6 }),
  guitar: S('gm_electric_guitar_clean', { release: 0.5, level: 0.7 }),
};
const PAD_V = {
  superpad: W('supersaw', { attack: 0.4, sustain: 0.8, release: 1.5, level: 0.3 }),
  tripad: W('triangle', { attack: 0.5, sustain: 0.9, release: 2, level: 0.45 }),
  strings: S('gm_string_ensemble_1', { attack: 0.3, release: 1.2, level: 0.5 }),
  synthstrings: S('gm_synth_strings_1', { attack: 0.2, release: 1, level: 0.5 }),
  warm: S('gm_pad_warm', { release: 1.5, level: 0.5 }),
  halo: S('gm_pad_halo', { release: 1.5, level: 0.5 }),
  choir: S('gm_choir_aahs', { attack: 0.2, release: 1.2, level: 0.5 }),
  epiano: S('gm_epiano1', { release: 0.8, level: 0.45 }),
  organ: S('gm_drawbar_organ', { release: 0.3, level: 0.35 }),
};

// ---------------------------------------------------------------- genres
// harmony: [chords, bars per chord] combos (the bass + lead loop = chords x bars).
// lead: weighted kinds -> melody / arp / turing. extras: what fills modules 9-10.
const GENRES = {
  house: {
    label: 'House', bpm: [120, 126], scales: ['minor', 'dorian'], banks: ['RolandTR909'],
    harmony: [[2, 1], [4, 0.5]], grooves: ['house'], terrain: 0.25, swing: [0, 0.12],
    bass: ['offbeat', 'syncopated', 'octave'], bassV: ['saw', 'pluck', 'synthbass', 'super'], bassOct: 2,
    lead: ['arp', 'melody', 'arp'], leadV: ['epiano', 'pluck', 'supersaw', 'piano', 'square'], leadOct: [4, 5], density: 0.45,
    pad: 0.5, padV: ['epiano', 'organ', 'superpad', 'strings'], size: ['sev', 'nine'],
    fx: { room: [0.2, 0.45], delay: [0.2, 0.4], time: [3 / 16, 3 / 8] }, filter: 0.3,
  },
  techno: {
    label: 'Techno', bpm: [126, 134], scales: ['minor', 'phrygian'], banks: ['RolandTR909', 'RolandTR808'],
    harmony: [[1, 1], [2, 1]], grooves: ['techno'], terrain: 0.4, swing: [0, 0.08],
    bass: ['rolling', 'offbeat'], bassV: ['saw', 'square', 'pluck'], bassOct: 1,
    lead: ['turing', 'turing', 'arp'], leadV: ['pluck', 'square', 'saw', 'pulse'], leadOct: [3, 4], density: 0.5,
    pad: 0.15, padV: ['superpad', 'tripad'], size: ['triad'],
    fx: { room: [0.15, 0.3], delay: [0.25, 0.45], time: [3 / 16, 1 / 8] }, filter: 0.8,
  },
  acid: {
    label: 'Acid', bpm: [124, 136], scales: ['minor', 'phrygian', 'dorian'], banks: ['RolandTR909', 'RolandTR808'],
    harmony: [[1, 1]], grooves: ['house', 'techno'], terrain: 0.3, swing: [0, 0.1],
    bass: ['acid'], bassV: ['saw', 'square'], bassOct: 2,
    lead: ['turing', 'melody'], leadV: ['pluck', 'square', 'glock'], leadOct: [4, 5], density: 0.3,
    pad: 0, padV: [], size: ['triad'],
    fx: { room: [0.1, 0.3], delay: [0.25, 0.4], time: [3 / 16] }, filter: 1, acid: true,
  },
  disco: {
    label: 'Nu Disco', bpm: [112, 122], scales: ['minor', 'dorian', 'major'], banks: ['RolandTR808', 'LinnLM1', 'RolandTR707'],
    harmony: [[2, 1], [4, 0.5]], grooves: ['disco'], terrain: 0.2, swing: [0, 0.1],
    bass: ['octave'], bassV: ['finger', 'saw', 'synthbass', 'pluck'], bassOct: 2,
    lead: ['arp', 'melody'], leadV: ['brass', 'pluck', 'guitar', 'square', 'epiano'], leadOct: [4, 5], density: 0.5,
    pad: 0.6, padV: ['strings', 'synthstrings', 'epiano'], size: ['sev', 'triad'],
    fx: { room: [0.2, 0.4], delay: [0.15, 0.3], time: [3 / 16, 1 / 4] }, filter: 0.15,
  },
  synthwave: {
    label: 'Synthwave', bpm: [84, 110], scales: ['minor', 'dorian'], banks: ['LinnLM1', 'LinnLM2', 'OberheimDMX', 'RolandTR707'],
    harmony: [[4, 1], [2, 1]], grooves: ['backbeat', 'eighties'], terrain: 0.2, swing: [0, 0],
    bass: ['straight', 'octave'], bassV: ['saw', 'square', 'super', 'pluck'], bassOct: 2,
    lead: ['arp', 'arp', 'melody'], leadV: ['saw', 'supersaw', 'square', 'pulse', 'brass'], leadOct: [4, 5], density: 0.5,
    pad: 0.65, padV: ['superpad', 'synthstrings', 'warm'], size: ['triad', 'sev'],
    fx: { room: [0.3, 0.55], delay: [0.25, 0.4], time: [3 / 16, 3 / 8] }, filter: 0.25,
  },
  synthpop: {
    label: 'Synth Pop', bpm: [104, 122], scales: ['major', 'minor', 'mixolydian'], banks: ['RolandTR707', 'LinnLM2', 'LinnLM1', 'YamahaRX5'],
    harmony: [[4, 1], [2, 1]], grooves: ['eighties', 'backbeat'], terrain: 0.15, swing: [0, 0],
    bass: ['straight', 'octave', 'syncopated'], bassV: ['synthbass', 'saw', 'pluck', 'square'], bassOct: 2,
    lead: ['melody', 'melody', 'arp'], leadV: ['square', 'steel', 'brass', 'marimba', 'pluck', 'glock'], leadOct: [4, 5], density: 0.55,
    pad: 0.55, padV: ['synthstrings', 'choir', 'superpad', 'strings'], size: ['triad'],
    fx: { room: [0.25, 0.45], delay: [0.15, 0.35], time: [3 / 16, 1 / 4] }, filter: 0.1,
  },
  darkwave: {
    label: 'Darkwave', bpm: [116, 132], scales: ['minor'], banks: ['OberheimDMX', 'LinnLM1', 'RolandTR707'],
    harmony: [[4, 1], [4, 2], [2, 1]], grooves: ['darkwave', 'backbeat'], terrain: 0.1, swing: [0, 0],
    bass: ['straight', 'offbeat'], bassV: ['saw', 'pluck', 'square'], bassOct: 2,
    lead: ['melody'], leadV: ['saw', 'tri', 'square', 'choirlead'], leadOct: [4, 5], density: 0.2,
    pad: 0.35, padV: ['synthstrings', 'choir', 'tripad'], size: ['triad'],
    fx: { room: [0.4, 0.6], delay: [0.3, 0.5], time: [3 / 8, 3 / 16] }, filter: 0.5,
  },
  triphop: {
    label: 'Trip Hop', bpm: [76, 92], scales: ['minor', 'dorian', 'harmonic minor'], banks: ['AkaiMPC60', 'LinnLM1', 'EmuSP12'],
    harmony: [[4, 1], [2, 2], [4, 2]], grooves: ['boombap', 'halftime'], terrain: 0.25, swing: [0.15, 0.3],
    bass: ['sustain', 'walk', 'syncopated'], bassV: ['sub', 'tri', 'upright'], bassOct: 2,
    lead: ['melody', 'melody', 'turing'], leadV: ['vibes', 'epiano', 'piano', 'flute', 'celesta'], leadOct: [4, 5], density: 0.3,
    pad: 0.65, padV: ['strings', 'epiano', 'warm', 'choir'], size: ['sev', 'nine'],
    fx: { room: [0.35, 0.6], delay: [0.25, 0.45], time: [3 / 8, 3 / 16] }, filter: 0.2,
  },
  lofi: {
    label: 'Lo-Fi Hip Hop', bpm: [70, 88], scales: ['dorian', 'minor', 'major'], banks: ['AkaiMPC60', 'EmuSP12', 'RolandTR808'],
    harmony: [[4, 1], [2, 1], [2, 2]], grooves: ['boombap'], terrain: 0.2, swing: [0.2, 0.33],
    bass: ['walk', 'sustain', 'syncopated'], bassV: ['upright', 'sub', 'tri', 'finger'], bassOct: 2,
    lead: ['melody', 'melody', 'arp'], leadV: ['kalimba', 'vibes', 'musicbox', 'piano', 'guitar', 'flute'], leadOct: [4, 5], density: 0.35,
    pad: 0.75, padV: ['epiano', 'warm', 'strings'], size: ['sev', 'nine'],
    fx: { room: [0.3, 0.5], delay: [0.15, 0.3], time: [3 / 16, 3 / 8] }, filter: 0.3,
  },
  dnb: {
    label: 'Drum & Bass', bpm: [168, 176], scales: ['minor', 'dorian'], banks: ['RolandTR909', 'AkaiMPC60', 'RolandTR808'],
    harmony: [[2, 2], [4, 1], [4, 2]], grooves: ['dnb', 'breaks'], terrain: 0.35, swing: [0, 0.05],
    bass: ['sustain', 'syncopated'], bassV: ['sub', 'saw', 'super'], bassOct: 1,
    lead: ['melody', 'turing', 'arp'], leadV: ['tri', 'piano', 'pluck', 'vibes', 'saw'], leadOct: [4, 5], density: 0.3,
    pad: 0.7, padV: ['superpad', 'strings', 'warm', 'halo'], size: ['sev', 'nine'],
    fx: { room: [0.3, 0.5], delay: [0.2, 0.4], time: [3 / 16, 3 / 8] }, filter: 0.35,
  },
  breakbeat: {
    label: 'Breakbeat', bpm: [128, 140], scales: ['minor', 'phrygian', 'dorian'], banks: ['RolandTR909', 'AkaiMPC60', 'RolandTR808'],
    harmony: [[2, 1], [1, 1]], grooves: ['breaks'], terrain: 0.5, swing: [0, 0.1],
    bass: ['syncopated', 'rolling'], bassV: ['saw', 'square', 'super', 'pluck'], bassOct: 1,
    lead: ['turing', 'arp', 'melody'], leadV: ['pluck', 'square', 'saw', 'steel', 'brass'], leadOct: [4, 5], density: 0.45,
    pad: 0.2, padV: ['superpad', 'synthstrings'], size: ['triad'],
    fx: { room: [0.15, 0.35], delay: [0.25, 0.4], time: [3 / 16, 1 / 8] }, filter: 0.6,
  },
  ambient: {
    label: 'Ambient', bpm: [60, 80], scales: ['major', 'lydian', 'dorian', 'minor'], banks: ['RolandTR808'],
    harmony: [[4, 2], [2, 2]], grooves: ['ambient'], terrain: 0, swing: [0, 0], drums: 0.4,
    bass: ['sustain'], bassV: ['sub', 'tri'], bassOct: 2,
    lead: ['turing', 'melody', 'arp'], leadV: ['celesta', 'musicbox', 'glock', 'vibes', 'piano', 'tri'], leadOct: [4, 5], density: 0.2,
    pad: 1, padV: ['superpad', 'strings', 'halo', 'warm', 'choir', 'tripad'], size: ['sev', 'nine'],
    fx: { room: [0.55, 0.85], delay: [0.3, 0.5], time: [3 / 8, 1 / 2] }, filter: 0, slowArp: true,
  },
};
LEAD_V.choirlead = S('gm_choir_aahs', { release: 0.8, level: 0.6 });

export const RANDOM_GENRES = [
  { id: 'random', label: 'Totally random' },
  ...Object.entries(GENRES).map(([id, g]) => ({ id, label: g.label })),
];

// "Totally random": any tempo, scale, groove and sound, still in key.
function chaosGenre() {
  const all = Object.values(GENRES);
  const g = {
    label: 'Totally random',
    bpm: [64, 172],
    scales: Object.keys(PROGRESSIONS),
    banks: [...new Set(all.flatMap((x) => x.banks))],
    harmony: [[1, 1], [2, 1], [4, 1], [4, 0.5], [2, 2], [4, 2]],
    grooves: Object.keys(GROOVES).filter((x) => x !== 'ambient'),
    terrain: 0.4, swing: [0, 0.3], drums: 0.9,
    bass: Object.keys(BASS_LINES).concat('acid'), bassV: Object.keys(BASS_V), bassOct: pick([1, 2]),
    lead: ['melody', 'arp', 'turing'], leadV: Object.keys(LEAD_V), leadOct: [3, 4, 5], density: between(0.15, 0.7),
    pad: 0.5, padV: Object.keys(PAD_V), size: ['triad', 'sev', 'nine'],
    fx: { room: [0, 0.7], delay: [0, 0.5], time: [1 / 8, 3 / 16, 1 / 4, 3 / 8] }, filter: 0.4,
  };
  g.acid = false;
  return g;
}

// ---------------------------------------------------------------- builder
class Rack {
  constructor() {
    this.modules = [];
    this.cables = [];
    this.row = 0;
    this.x = 0;
    this.count = {};
  }

  br() {
    if (this.x) {
      this.row += 1;
      this.x = 0;
    }
  }

  m(type, params = {}) {
    const hp = MODULES[type].hp;
    if (this.x + hp > ROW_HP) this.br();
    this.count[type] = (this.count[type] ?? 0) + 1;
    const id = `${type}${this.count[type]}`;
    this.modules.push({ id, type, row: this.row, x: this.x, params });
    this.x += hp;
    return id;
  }

  c(from, fj, to, tj) {
    this.cables.push({ id: `c${this.cables.length + 1}`, from: { m: from, j: fj }, to: { m: to, j: tj }, color: CABLE_COLORS[this.cables.length % CABLE_COLORS.length] });
  }
}

const shuffle = (a) => a.map((x) => [rnd(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

/**
 * Roll a patch. genreId: 'random' or a key of GENRES. seed: optional number for a repeatable roll.
 * Returns { patch, summary }.
 */
export function randomPatch(genreId = 'random', seed = Math.floor(Math.random() * 2 ** 31)) {
  rnd = mulberry32(seed);
  try {
    return build(genreId, seed);
  } finally {
    rnd = Math.random;
  }
}

function build(genreId, seed) {
  const g = genreId === 'random' || !GENRES[genreId] ? chaosGenre() : GENRES[genreId];
  const bpm = intBetween(g.bpm[0], g.bpm[1]);
  const root = pick(ROOTS);
  const scale = pick(g.scales);
  const bassStyle = pick(g.bass);
  const acid = g.acid || bassStyle === 'acid';
  // acid = one chord, so the 16th line and the top line agree
  const [n, rate] = acid ? [1, 1] : pick(g.harmony);
  const prog = n === 1 ? [0] : pick(PROGRESSIONS[scale][n]);
  const loopBars = n * rate; // bass + lead melodies span the whole progression
  const step = loopBars / 16;
  const k = 16 / n; // steps per chord
  const jack = CLOCK_JACK[step];
  const hasDrums = chance(g.drums ?? 1);

  const r = new Rack();
  const clock = r.m('clock', { bpm });

  // drums
  let drums = null;
  if (hasDrums) {
    const bank = pick(g.banks);
    const groove = pick(g.grooves);
    const swing = between(g.swing[0], g.swing[1]);
    if (groove !== 'ambient' && chance(g.terrain)) {
      const x = Math.max(0, Math.min(1, (TERRAIN_X[groove] ?? 0.5) + between(-0.1, 0.1)));
      drums = r.m('terrain', {
        x, y: between(0.2, 0.9), fill0: between(0.4, 0.7), fill1: between(0.4, 0.7), fill2: between(0.4, 0.8),
        chaos: chance(0.5) ? between(0, 0.25) : 0, accent: between(0.3, 0.7), swing, bank,
      });
    } else {
      drums = r.m('beats', { ...drumGrid(groove, bank), swing });
    }
    r.c(clock, 'x4', drums, 'clk');
  }

  // budget: clock + drums + bass(2) + lead(2) + mixer + output = 8 (7 without drums)
  let spare = MAX_MODULES - (hasDrums ? 8 : 7);
  const leadKind = pick(g.lead);
  const wantPad = chance(g.pad);
  const wantFilter = acid || chance(g.filter);
  const wantFx = chance(0.85);
  // decide extras in priority order, LFO only when a FILTER fits too
  const extras = [];
  const order = acid ? ['filter', 'lfo', 'fx', 'pad'] : ['pad', ...shuffle(['fx', 'filter'])];
  for (const e of order) {
    if (e === 'pad' && (!wantPad || spare < 2)) continue;
    if (e === 'fx' && (!wantFx || spare < 1)) continue;
    if (e === 'filter' && (!wantFilter || spare < 1)) continue;
    if (e === 'lfo' && spare < 1) continue;
    extras.push(e);
    spare -= e === 'pad' ? 2 : 1;
  }
  if (!acid && extras.includes('filter') && spare >= 1 && chance(0.6)) {
    extras.push('lfo');
    spare -= 1;
  }

  // bass lane
  r.br();
  const bassNotes = acid ? acidMelody() : bassMelody(prog, k, bassStyle);
  const bassClk = acid ? 'x4' : jack;
  const bassMel = r.m('melody', { ...bassNotes, root, scale: SCALE_NAME[scale], octave: g.bassOct, length: 16 });
  r.c(clock, bassClk, bassMel, 'clk');
  const bassKey = acid ? pick(['saw', 'square']) : pick(g.bassV);
  const bassV = r.m('voice', { ...(acid ? { ...BASS_V[bassKey], decay: 0.15, sustain: 0.2 } : BASS_V[bassKey]) });
  r.c(bassMel, 'pitch', bassV, 'pitch');
  let bassOut = bassV;
  if (extras.includes('filter')) {
    const f = acid
      ? r.m('filter', { type: 'lp', cutoff: intBetween(250, 600), res: between(10, 16, 1), amt: between(0.5, 0.8) })
      : r.m('filter', { type: 'lp', cutoff: intBetween(400, 1400), res: between(2, 8, 1), amt: between(0.3, 0.6) });
    r.c(bassV, 'out', f, 'in');
    bassOut = f;
    if (extras.includes('lfo')) {
      const l = r.m('lfo', { shape: pick(['sine', 'tri', 'perlin', 'saw']), rate: pick([0.5, 0.25, 0.125]) });
      r.c(l, 'cv', f, 'cv');
    }
  }

  // lead lane
  r.br();
  const minorish = !MAJORISH.has(scale);
  const leadOct = pick(g.leadOct);
  let leadSrc;
  if (leadKind === 'arp') {
    leadSrc = r.m('arp', {
      degrees: [...prog, ...Array(4 - prog.length).fill(0)].slice(0, 4), chords: prog.length, rate,
      root, scale: SCALE_NAME[scale], shape: pick(g.size.includes('nine') ? ['sev', 'nine', 'triad'] : ['triad', 'sev', 'sus2', 'fifth']),
      mode: pick(['up', 'down', 'updn', 'conv', 'rand']), octave: Math.min(leadOct, 5), range: pick([1, 2]),
      gate: between(0.3, 0.8), swing: between(g.swing[0], g.swing[1]),
    });
    r.c(clock, g.slowArp || rate >= 2 ? pick(['x2', 'd1']) : pick(['x4', 'x4', 'x2']), leadSrc, 'clk');
  } else if (leadKind === 'turing') {
    leadSrc = r.m('turing', {
      bits: Array.from({ length: 16 }, () => (chance(0.5) ? 1 : 0)), seed: intBetween(1, 99999),
      lock: between(0.82, 0.98), length: pick([8, 16, 16]), range: intBetween(5, 9),
      root, scale: minorish ? 'minor:pentatonic' : 'major:pentatonic', octave: Math.min(leadOct, 5),
      evolve: pick([8, 16, 32]), rests: true,
    });
    r.c(clock, g.slowArp ? 'x2' : pick(['x4', 'x2']), leadSrc, 'clk');
  } else {
    leadSrc = r.m('melody', { ...leadMelody(prog, k, g.density), root, scale: SCALE_NAME[scale], octave: leadOct, length: 16 });
    r.c(clock, jack, leadSrc, 'clk');
  }
  const leadV = r.m('voice', { ...LEAD_V[pick(g.leadV)] });
  r.c(leadSrc, 'pitch', leadV, 'pitch');
  let leadOut = leadV;
  if (extras.includes('fx')) {
    const fx = r.m('fx', {
      room: between(g.fx.room[0], g.fx.room[1]), size: between(1.5, 5, 1),
      delay: between(g.fx.delay[0], g.fx.delay[1]), time: pick(g.fx.time), feedback: between(0.3, 0.55),
    });
    r.c(leadV, 'out', fx, 'in');
    leadOut = fx;
  }

  // pad lane
  let padOut = null;
  if (extras.includes('pad')) {
    r.br();
    const ch = r.m('chords', {
      face: 'advanced', degrees: [...prog, ...Array(8 - prog.length).fill(0)], quals: Array(8).fill('auto'),
      root, scale: SCALE_NAME[scale], size: pick(g.size), voicing: pick(['close', 'open', 'spread']),
      rate, octave: pick([3, 4]), length: prog.length, lead: true,
    });
    padOut = r.m('voice', { ...PAD_V[pick(g.padV)] });
    r.c(ch, 'chord', padOut, 'pitch');
  }

  // mix
  r.br();
  const mixParams = { level0: 0.9, level1: 1, level2: 0.85, level3: 0.7, locut2: 200, locut3: 180, hicut3: between(3000, 8000, 0) };
  if (g.label === 'Ambient' || !hasDrums) mixParams.level0 = 0.6;
  const mixer = r.m('mixer', mixParams);
  [drums, bassOut, leadOut, padOut].forEach((src, i) => src && r.c(src, 'out', mixer, `in${i}`));
  const out = r.m('output');
  r.c(mixer, 'out', out, 'r');

  const keyName = `${root} ${scale}`;
  const name = randomName();
  const summary = `${g.label} · ${bpm} BPM · ${keyName}`;
  return {
    summary,
    patch: {
      format: 'bonfire-stack',
      version: 1,
      name,
      description: `Random roll (${summary}, seed ${seed}).`,
      modules: r.modules,
      cables: r.cables,
      samplePacks: [],
      localSounds: [],
    },
  };
}
