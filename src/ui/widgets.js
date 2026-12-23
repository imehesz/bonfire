// Custom panel widgets. Each returns { el, update(params), tick(cycle, meta) }.
import { checkpoint, findModule, getPages, getPatch, setParam } from '../core/store.js';
import { bjorklund, rand } from '@strudel/core';
import { analysers, compReduction, fridgeState, fridgeToggle, isPlaying, stutterPress, stutterState } from '../core/engine.js';
import { DRUM_SOUNDS, ROOTS, chordNumeral, midiToNote, scaleSteps } from '../core/music.js';
import { ARP_SLOTS, CHAIN_INPUTS, CHAIN_SLOTS, CHORD_MOODS, CHORD_PRESETS, CHORD_QUALITIES, CHORD_SLOTS, OCT_MAX, TURING_BITS, arpOrder, beats, chordPlan, randomBits, turingStatus } from '../modules/sources.js';
import { FENV_PRESETS, khaozPath } from '../modules/processors.js';
import { CHOP_STEPS } from '../modules/voices.js';
import { driftLoops, driftRepeat } from '../modules/time.js';
import { terrainName, terrainSnap, terrainSteps } from '../modules/terrain.js';
import { forkKeepAt, forkSeed } from '../modules/fork.js';
import { logicMode } from '../modules/logic.js';
import { breatheLevel, breathePlan } from '../modules/breathe.js';
import { GEAR_CHANNELS, gearChannel } from '../modules/gears.js';
import { TALK_SLOTS, VOWELS, talkSlots as talkUsed } from '../modules/talk.js';
import { COMP_PRESETS, FM_ALGOS, FM_PRESETS, VECTOR_MOTIONS, VECTOR_WAVES, fmPresetParams, vectorCurve, vectorMotionParams, vectorPoints } from '../modules/forge.js';
import { closePopover, h, hideTip, menu, popover, s, showTip, toast } from './dom.js';
import { editValue, knob, select } from './controls.js';
import { noteEntry, setCursor } from './midi.js';
import { defaultPort, midiOutInfo, ownPort, panic, setNotesPort, setOwnPort } from '../core/midinotes.js';
import { enableMidi, midiState } from '../core/midi.js';
import { cvToolsRange } from '../modules/cvtools.js';
import { AUTO_SHAPES, autoCurve, autoSegments, autoShape, autoValueAt } from '../modules/automation.js';
import { recHand, recState, recToggle } from './autorec.js';

const stop = (e) => e.stopPropagation();
const cycleState = (v) => (v + 1) % 4;
const SUB = ['', '', '×2', '×4'];

function stepIndex(cycle, meta) {
  if (cycle == null || !meta?.dur) return -1;
  const pos = ((cycle % meta.dur) + meta.dur) % meta.dur;
  return Math.floor((pos / meta.dur) * meta.steps);
}

// SEQ-16: 2 x 8 step buttons
function steps(mod) {
  const btns = [];
  const grid = h('div', { class: 'w-steps' });
  for (let i = 0; i < 16; i++) {
    const b = h('button', { class: 'step', onpointerdown: stop, dataset: { i } }, h('span', { class: 'led' }), h('em'));
    b.addEventListener('click', () => {
      const p = findModule(mod.id).params;
      const next = [...p.steps];
      next[i] = next[i] === p.mode ? 0 : p.mode;
      setParam(mod.id, 'steps', next);
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = [...findModule(mod.id).params.steps];
      next[i] = cycleState(next[i]);
      setParam(mod.id, 'steps', next);
    });
    btns.push(b);
    grid.append(b);
  }
  return {
    el: grid,
    update(p) {
      btns.forEach((b, i) => {
        b.classList.toggle('on', p.steps[i] > 0);
        b.classList.toggle('off-len', i >= p.length);
        b.querySelector('em').textContent = SUB[p.steps[i]] ?? '';
      });
    },
    tick(cycle, meta) {
      const k = stepIndex(cycle, meta);
      btns.forEach((b, i) => b.classList.toggle('play', i === k));
    },
  };
}

// BEATS: 4 lanes x 16
function grid(mod) {
  const cells = [];
  const lanes = [];
  const levels = [];
  const tones = [];
  const el = h('div', { class: 'w-grid' });
  for (let l = 0; l < 4; l++) {
    const sel = select(mod, `lane${l}`, { label: '', options: DRUM_SOUNDS });
    const lvl = knob(mod, `level${l}`, beats.params[`level${l}`]);
    lanes.push(sel);
    const tone = knob(mod, `tone${l}`, beats.params[`tone${l}`]);
    levels.push(lvl);
    tones.push(tone);
    const row = h('div', { class: 'grid-row' }, h('div', { class: 'grid-lane' }, sel.el, lvl.el, tone.el));
    const rowCells = [];
    for (let i = 0; i < 16; i++) {
      const c = h('button', { class: `cell ${i % 4 === 0 ? 'beat' : ''}`, onpointerdown: stop }, h('em'));
      c.addEventListener('click', () => {
        const g = structuredClone(findModule(mod.id).params.grid);
        g[l][i] = g[l][i] ? 0 : 1;
        setParam(mod.id, 'grid', g);
      });
      c.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const g = structuredClone(findModule(mod.id).params.grid);
        g[l][i] = cycleState(g[l][i]);
        setParam(mod.id, 'grid', g);
      });
      rowCells.push(c);
      row.append(c);
    }
    cells.push(rowCells);
    el.append(row);
  }
  return {
    el,
    update(p) {
      lanes.forEach((s, l) => s.update(p[`lane${l}`]));
      levels.forEach((k, l) => k.update(p[`level${l}`]));
      tones.forEach((k, l) => k.update(p[`tone${l}`]));
      cells.forEach((row, l) => row.forEach((c, i) => {
        c.classList.toggle('on', p.grid[l][i] > 0);
        c.classList.toggle('off-len', i >= p.length);
        c.querySelector('em').textContent = SUB[p.grid[l][i]] ?? '';
      }));
    },
    tick(cycle, meta) {
      const k = stepIndex(cycle, meta);
      cells.forEach((row) => row.forEach((c, i) => c.classList.toggle('play', i === k)));
    },
  };
}

// One small knob editing params[key][i]: drag, wheel, or double-click to type.
// `max` may be a function (CHOPPER: it follows SLICES); `word` names the value in the tooltip.
// `onShiftEdit` (optional) takes over a shift + double-click (MELODY: type the whole line).
function degreeKnob(mod, key, i, maxOf, label, word = 'DEGREE', onShiftEdit = null) {
  const lim = () => (typeof maxOf === 'function' ? maxOf() : maxOf);
  const cap = h('div', { class: 'knob-cap' }, h('div', { class: 'knob-img' }), h('div', { class: 'knob-ptr' }));
  const set = (v, opts) => {
    const d = [...findModule(mod.id).params[key]];
    if (d[i] === v) return;
    for (let j = d.length; j < i; j++) d[j] = 0; // short arrays from older patches: no holes
    d[i] = v;
    setParam(mod.id, key, d, opts);
  };
  let startY = 0;
  let start = 0;
  cap.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    cap.setPointerCapture(e.pointerId);
    checkpoint();
    startY = e.clientY;
    start = findModule(mod.id).params[key][i] ?? 0;
  });
  cap.addEventListener('pointermove', (e) => {
    if (!cap.hasPointerCapture(e.pointerId)) return;
    const v = Math.max(0, Math.min(lim(), Math.round(start + (startY - e.clientY) / 10)));
    set(v, { record: false });
    const r = cap.getBoundingClientRect();
    showTip(`${label} · ${word} ${v}`, r.left + r.width / 2, r.top - 6);
  });
  cap.addEventListener('pointerup', (e) => {
    cap.releasePointerCapture(e.pointerId);
    hideTip();
  });
  cap.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    hideTip();
    if (e.shiftKey && onShiftEdit) return onShiftEdit(cap);
    editValue(cap, { label: `${label} ${word}`, min: 0, max: lim(), step: 1, default: 0 }, findModule(mod.id).params[key][i], (v) => set(v));
  });
  cap.addEventListener('wheel', (e) => {
    e.preventDefault();
    const v = findModule(mod.id).params[key][i] ?? 0;
    set(Math.max(0, Math.min(lim(), v + (e.deltaY < 0 ? 1 : -1))));
  }, { passive: false });
  return {
    el: h('div', { class: 'knob knob-sm' }, h('div', { class: 'knob-scale' }, cap)),
    update: (v) => cap.style.setProperty('--rot', `${-135 + (Math.min(v, lim()) / lim()) * 270}deg`),
  };
}

// MELODY: 8 columns of (degree knob, gate)
const MELODY_STEPS = 16; // two rows of 8
const MELODY_MAX = 14;

// Shift + double-click a MELODY knob: one line per step from step 1, a degree (0-14) or - for off.
// Anything else (or past 14) turns that step off; steps after the last line are left alone.
function editMelodyLines(anchor, mod) {
  const p = findModule(mod.id).params;
  const area = h('textarea', { class: 've-input ve-lines', rows: MELODY_STEPS, spellcheck: false });
  area.value = Array.from({ length: MELODY_STEPS }, (_, i) => (p.gates[i] ? p.degrees[i] ?? 0 : '-')).join('\n');
  const apply = () => {
    const lines = area.value.replace(/\s+$/, '').split('\n').slice(0, MELODY_STEPS);
    const m = findModule(mod.id);
    if (!m) return closePopover();
    const d = [...m.params.degrees];
    const g = [...m.params.gates];
    for (let j = d.length; j < lines.length; j++) d[j] = 0;
    for (let j = g.length; j < lines.length; j++) g[j] = 0;
    lines.forEach((line, i) => {
      const s = line.trim();
      const v = /^\d+$/.test(s) ? Number(s) : NaN;
      if (v <= MELODY_MAX) {
        d[i] = v;
        g[i] = 1;
      } else g[i] = 0; // keep the old degree under a rest, like the gate button does
    });
    checkpoint(); // one undo step for the whole line
    setParam(mod.id, 'degrees', d, { record: false });
    setParam(mod.id, 'gates', g, { record: false });
    closePopover();
  };
  const form = h('form', { class: 'value-edit', onsubmit: (e) => { e.preventDefault(); apply(); } },
    h('div', { class: 've-title' }, 'NOTES', h('span', {}, `0 – ${MELODY_MAX}, - = off`)),
    area,
    h('div', { class: 've-actions' }, h('button', { type: 'submit', class: 'btn accent' }, 'SET')));
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePopover();
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply(); }
  });
  popover(anchor, form, { className: 'pop-value' });
  setTimeout(() => {
    area.focus();
    area.select();
  }, 0);
}

function melody(mod) {
  const cols = [];
  const el = h('div', { class: 'w-melody' });
  for (let i = 0; i < MELODY_STEPS; i++) {
    const knob = degreeKnob(mod, 'degrees', i, MELODY_MAX, `STEP ${i + 1}`, 'DEGREE', (cap) => editMelodyLines(cap, mod));
    const num = h('div', { class: 'deg lcd' });
    num.addEventListener('click', () => noteEntry.id === mod.id && setCursor(i)); // NOTE ENTRY: jump here
    const gate = h('button', { class: 'step gate', onpointerdown: stop }, h('span', { class: 'led' }));
    gate.addEventListener('click', () => {
      const g = [...findModule(mod.id).params.gates];
      for (let j = g.length; j < i; j++) g[j] = 0;
      g[i] = g[i] ? 0 : 1;
      setParam(mod.id, 'gates', g);
    });
    const col = h('div', { class: 'mel-col' }, knob.el, num, gate);
    cols.push({ col, knob, num, gate });
    el.append(col);
  }
  const piano = melodyPiano();
  el.append(piano.el);
  let last = null;
  return {
    el,
    update(p) {
      last = p;
      el.classList.toggle('keys-on', !!p.keys);
      if (p.keys) piano.update(p);
      cols.forEach((c, i) => {
        c.knob.update(p.degrees[i] ?? 0);
        c.num.textContent = p.gates[i] ? p.degrees[i] ?? 0 : '–';
        c.gate.classList.toggle('on', !!p.gates[i]);
        c.col.classList.toggle('off-len', i >= p.length);
        // the second row only shows once LENGTH goes past 8, so a fresh MELODY looks like the 8-step one
        c.col.hidden = i >= 8 && p.length <= 8;
      });
    },
    tick(cycle, meta) {
      const k = stepIndex(cycle, meta);
      const rec = noteEntry.id === mod.id ? noteEntry.cursor : -1;
      cols.forEach((c, i) => {
        c.col.classList.toggle('play', i === k);
        c.col.classList.toggle('rec', i === rec);
      });
      if (last?.keys) piano.play(last, k);
    },
  };
}

// MELODY's KEYS view: a little piano over the steps (display only). The keys the
// melody uses glow softly, the one sounding right now glows bright, every C is
// labelled with its octave so the spot is easy to find on a real keyboard.
const BLACK_PCS = new Set([1, 3, 6, 8, 10]);
const melodyMidi = (p, deg) => {
  const st = scaleSteps(p.scale);
  const n = st.length;
  const o = Math.floor(deg / n);
  return (p.octave + 1) * 12 + ROOTS.indexOf(p.root) + o * 12 + st[deg - o * n];
};
function melodyPiano() {
  const el = h('div', { class: 'mel-keys' });
  let keys = new Map();
  let sig = '';
  let lit = null;
  const build = (start, octs) => {
    el.textContent = '';
    keys = new Map();
    const end = start + octs * 12;
    let whites = 0;
    for (let m = start; m <= end; m++) if (!BLACK_PCS.has(m % 12)) whites++;
    const w = 100 / whites;
    let wi = 0;
    for (let m = start; m <= end; m++) {
      const pc = m % 12;
      let k;
      if (BLACK_PCS.has(pc)) {
        k = h('div', { class: 'mk b', style: { left: `${wi * w - w * 0.3}%`, width: `${w * 0.6}%` } });
      } else {
        k = h('div', { class: 'mk w', style: { left: `${wi * w}%`, width: `${w}%` } },
          pc === 0 ? h('span', {}, `C${m / 12 - 1}`) : null);
        wi++;
      }
      keys.set(m, k);
      el.append(k);
    }
  };
  return {
    el,
    update(p) {
      const used = [];
      for (let i = 0; i < p.length; i++) if (p.gates[i]) used.push(melodyMidi(p, p.degrees[i] ?? 0));
      // from the C at or below the root (or the lowest note), at least 3 octaves, more if the notes need it
      const lo = Math.min((p.octave + 1) * 12, ...used);
      const start = lo - (lo % 12);
      const hi = Math.max(start, ...used);
      const octs = Math.max(3, Math.ceil((hi - start + 1) / 12));
      if (`${start}/${octs}` !== sig) {
        sig = `${start}/${octs}`;
        lit = null;
        build(start, octs);
      }
      const set = new Set(used);
      keys.forEach((k, m) => k.classList.toggle('used', set.has(m)));
    },
    play(p, k) {
      const m = k >= 0 && k < p.length && p.gates[k] ? melodyMidi(p, p.degrees[k] ?? 0) : null;
      if (m === lit) return;
      if (lit != null) keys.get(lit)?.classList.remove('hot');
      lit = m;
      if (m != null) keys.get(m)?.classList.add('hot');
    },
  };
}

// CHOPPER: MELODY's two rows of 8, but each knob picks a slice and the button
// is a SEQ-style step: click = play / rest, right-click cycles the ×2 / ×4 rolls.
function chopper(mod) {
  const cols = [];
  const el = h('div', { class: 'w-melody w-chopper' });
  const lastSlice = () => (findModule(mod.id) ?? mod).params.slices - 1; // help preview: not in the rack
  const setGate = (i, fnNext) => {
    const g = [...findModule(mod.id).params.gates];
    for (let j = g.length; j < i; j++) g[j] = 0;
    g[i] = fnNext(g[i] ?? 0);
    setParam(mod.id, 'gates', g);
  };
  for (let i = 0; i < CHOP_STEPS; i++) {
    const knob = degreeKnob(mod, 'picks', i, lastSlice, `STEP ${i + 1}`, 'SLICE');
    const num = h('div', { class: 'deg lcd' });
    const gate = h('button', { class: 'step gate', onpointerdown: stop }, h('span', { class: 'led' }), h('em'));
    gate.addEventListener('click', () => setGate(i, (v) => (v ? 0 : 1)));
    gate.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setGate(i, cycleState);
    });
    const col = h('div', { class: 'mel-col' }, knob.el, num, gate);
    cols.push({ col, knob, num, gate });
    el.append(col);
  }
  return {
    el,
    update(p) {
      cols.forEach((c, i) => {
        const pick = Math.min(p.picks[i] ?? 0, p.slices - 1); // what actually plays
        c.knob.update(pick);
        c.num.textContent = p.gates[i] ? pick : '–';
        c.gate.classList.toggle('on', !!p.gates[i]);
        c.gate.querySelector('em').textContent = SUB[p.gates[i]] ?? '';
        c.col.classList.toggle('off-len', i >= p.length);
        c.col.hidden = i >= 8 && p.length <= 8;
      });
    },
    tick(cycle, meta) {
      const k = stepIndex(cycle, meta);
      cols.forEach((c, i) => c.col.classList.toggle('play', i === k));
    },
  };
}

// ARP: a ladder of the note order (one bar per step, height = pitch) over the
// chord slots. The playhead lights the chord and the step that are sounding.
const LADDER = { w: 240, h: 44 };
function arp(mod) {
  const ladder = s('svg', { viewBox: `0 0 ${LADDER.w} ${LADDER.h}`, class: 'arp-ladder', preserveAspectRatio: 'none' });
  const slots = [];
  const row = h('div', { class: 'arp-slots' });
  for (let i = 0; i < ARP_SLOTS; i++) {
    const knob = degreeKnob(mod, 'degrees', i, 6, `CHORD ${i + 1}`);
    const lcd = h('div', { class: 'deg lcd' });
    const col = h('div', { class: 'mel-col' }, knob.el, lcd);
    slots.push({ col, knob, lcd });
    row.append(col);
  }
  let bars = [];
  return {
    el: h('div', { class: 'w-arp' }, ladder, row),
    update(p) {
      slots.forEach((c, i) => {
        c.knob.update(p.degrees[i]);
        c.lcd.textContent = chordNumeral(p.scale, p.degrees[i]);
        c.col.classList.toggle('off-len', i >= p.chords);
      });
      const order = arpOrder(p.shape, p.range, p.mode, p.scale);
      const top = Math.max(1, ...order);
      const w = LADDER.w / order.length;
      ladder.classList.toggle('rand', p.mode === 'rand');
      bars = order.map((d, i) => {
        const bh = 6 + (d / top) * (LADDER.h - 8);
        return s('rect', { x: i * w + 1, y: LADDER.h - bh, width: Math.max(1, w - 2), height: bh, rx: Math.min(2, w / 4), class: 'arp-bar' });
      });
      ladder.replaceChildren(...bars);
    },
    tick(cycle, meta) {
      const on = cycle != null && meta?.order?.length;
      const mod1 = (v, n) => ((v % n) + n) % n;
      const ci = on ? mod1(Math.floor(cycle / meta.chordDur), meta.roots.length) : -1;
      const t = on && meta.retrig ? mod1(cycle, meta.chordDur) : cycle;
      const si = on && !meta.rand ? mod1(Math.floor(t / meta.step + 1e-6), meta.order.length) : -1;
      slots.forEach((c, i) => c.col.classList.toggle('play', i === ci));
      bars.forEach((b, i) => b.classList.toggle('play', i === si));
    },
  };
}

// CHORDS: 8 slots of (numeral, degree knob, chord name). Click a name to force
// the next chord type, right-click for the previous one.
function chords(mod) {
  const el = h('div', { class: 'w-chords' });
  const slots = [];
  const bump = (i, by) => {
    const q = [...findModule(mod.id).params.quals];
    const n = CHORD_QUALITIES.length;
    q[i] = CHORD_QUALITIES[(CHORD_QUALITIES.findIndex((o) => o.v === q[i]) + by + n) % n].v;
    setParam(mod.id, 'quals', q);
  };
  for (let i = 0; i < CHORD_SLOTS; i++) {
    const num = h('div', { class: 'ch-num' });
    num.addEventListener('click', () => noteEntry.id === mod.id && setCursor(i)); // NOTE ENTRY: jump here
    const knob = degreeKnob(mod, 'degrees', i, 6, `CHORD ${i + 1}`);
    const name = h('button', { class: 'lcd ch-name', onpointerdown: stop }, h('b'), h('i'));
    name.addEventListener('click', () => bump(i, 1));
    name.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      bump(i, -1);
    });
    const col = h('div', { class: 'mel-col' }, num, knob.el, name);
    slots.push({ col, num, knob, name });
    el.append(col);
  }
  return {
    el,
    update(p) {
      // plan every slot so the ones past LENGTH still show their chord
      const plan = chordPlan({ ...p, length: CHORD_SLOTS });
      slots.forEach((c, i) => {
        c.knob.update(p.degrees[i]);
        c.num.textContent = plan[i].numeral;
        c.name.querySelector('b').textContent = plan[i].name;
        const q = CHORD_QUALITIES.find((o) => o.v === p.quals[i]) ?? CHORD_QUALITIES[0];
        c.name.querySelector('i').textContent = q.l;
        c.name.classList.toggle('fixed', q.v !== 'auto');
        c.col.classList.toggle('off-len', i >= p.length);
      });
    },
    tick(cycle, meta) {
      const k = stepIndex(cycle, meta);
      const rec = noteEntry.id === mod.id ? noteEntry.cursor : -1;
      slots.forEach((c, i) => {
        c.col.classList.toggle('play', i === k);
        c.col.classList.toggle('rec', i === rec);
      });
    },
  };
}

// CHORDS: load a progression (preset or mood) as one undo step. ROOT stays.
function loadProgression(mod, pr, extra = {}) {
  const degrees = [...findModule(mod.id).params.degrees];
  const quals = Array(CHORD_SLOTS).fill('auto');
  pr.d.forEach((d, i) => { degrees[i] = d; quals[i] = pr.q?.[i] ?? 'auto'; });
  checkpoint();
  for (const [k, v] of Object.entries({ ...extra, scale: pr.scale, degrees, quals, length: pr.d.length })) {
    setParam(mod.id, k, v, { record: false });
  }
}

// CHORDS ADVANCED: PRESETS loads a famous progression.
function chordPresets(mod) {
  const disp = h('button', { class: 'lcd sel-disp', onpointerdown: stop }, 'LOAD…');
  disp.addEventListener('click', () => {
    const list = h('div', { class: 'pick-list' }, CHORD_PRESETS.map((pr) => h('button', {
      class: 'pick',
      onclick: () => {
        closePopover();
        loadProgression(mod, pr);
      },
    }, pr.l)));
    popover(disp, list, { className: 'pop-select' });
  });
  return {
    el: h('div', { class: 'ctl select ch-presets' }, h('div', { class: 'sel-body' }, disp), h('label', {}, 'PRESETS')),
    update() {},
    tick() {},
  };
}

// CHORDS BASIC: mood buttons + DICE. A mood loads one of its progressions at
// random; DICE rolls a different one from the same mood.
function chordMoods(mod) {
  const roll = (mood) => {
    const m = CHORD_MOODS.find((x) => x.v === mood) ?? CHORD_MOODS[0];
    const p = findModule(mod.id).params;
    const same = (pr) => pr.scale === p.scale && pr.d.length === p.length && pr.d.every((d, i) => d === p.degrees[i]);
    const pool = m.p.filter((pr) => !same(pr));
    const pr = pool[Math.floor(Math.random() * pool.length)] ?? m.p[0];
    loadProgression(mod, pr, { mood: m.v, size: m.size ?? 'triad' });
  };
  const btns = CHORD_MOODS.map((m) => h('button', { class: 'step ch-mood', onpointerdown: stop, onclick: () => roll(m.v) }, h('b', {}, m.l)));
  const dice = h('button', { class: 'step ch-mood ch-dice', onpointerdown: stop, onclick: () => roll(findModule(mod.id).params.mood) }, h('b', {}, '⚄ DICE'));
  return {
    el: h('div', { class: 'w-moods' }, ...btns, dice),
    update(p) {
      btns.forEach((b, i) => b.classList.toggle('on', CHORD_MOODS[i].v === p.mood));
    },
    tick() {},
  };
}

// FILTER ENV: SHAPE picker, styled like a select. Picking (or ‹ ›) loads a shape as one
// undo step; DICE rolls a random one. Shows CUSTOM once the knobs no longer match a shape.
const FENV_KEYS = ['open', 'swell', 'snap', 'hold'];
function fenvPresets(mod) {
  const load = (v, vals) => {
    checkpoint();
    for (const [k, x] of Object.entries({ ...vals, preset: v })) setParam(mod.id, k, x, { record: false });
  };
  const r = (lo, hi) => Number((lo + Math.random() * (hi - lo)).toFixed(2));
  const dice = () => load('', {
    open: r(1.5, 5),
    swell: Math.random() < 0.7 ? r(0, 0.08) : r(0.1, 0.8),
    snap: Number((0.08 * 10 ** Math.random()).toFixed(2)),
    hold: Math.random() < 0.4 ? 0 : r(0.1, 0.6),
  });
  const pick = (pr) => load(pr.v, Object.fromEntries(FENV_KEYS.map((k) => [k, pr[k]])));
  const step = (d) => {
    const i = FENV_PRESETS.findIndex((pr) => pr.v === findModule(mod.id).params.preset);
    pick(FENV_PRESETS[(i + d + FENV_PRESETS.length) % FENV_PRESETS.length]);
  };
  const disp = h('button', { class: 'lcd sel-disp', onpointerdown: stop });
  disp.addEventListener('click', () => {
    const cur = findModule(mod.id).params.preset;
    const item = (l, cls, fn) => h('button', { class: `pick ${cls}`, onclick: () => { closePopover(); fn(); } }, l);
    const list = h('div', { class: 'pick-list' },
      FENV_PRESETS.map((pr) => item(pr.l, pr.v === cur ? 'active' : '', () => pick(pr))),
      item('⚄ DICE', 'fe-dice', dice));
    popover(disp, list, { className: 'pop-select' });
  });
  const arrow = (d, t) => h('button', { class: 'sel-arrow', onpointerdown: stop, onclick: () => step(d) }, t);
  return {
    el: h('div', { class: 'ctl select fe-shape' }, h('div', { class: 'sel-body' }, arrow(-1, '‹'), disp, arrow(1, '›')), h('label', {}, 'SHAPE')),
    update(p) {
      const pr = FENV_PRESETS.find((x) => x.v === p.preset);
      disp.textContent = pr && FENV_KEYS.every((k) => Math.abs(pr[k] - p[k]) < 0.005) ? pr.l : 'CUSTOM';
    },
    tick() {},
  };
}

// FM4 BASIC: PRESET picker (‹ name ›, click for the list + DICE). Loading writes the ADVANCED
// settings; the name turns to CUSTOM once any of them is changed.
const FM_KEYS = Object.keys(fmPresetParams(FM_PRESETS[0])).filter((k) => k !== 'preset');
function fmPresets(mod) {
  const load = (vals) => {
    checkpoint();
    for (const [k, x] of Object.entries(vals)) setParam(mod.id, k, x, { record: false });
  };
  // DICE: a random but playable patch: a sensible wiring, carriers mostly at the note's pitch,
  // modulators on whole-number ratios, all struck (no HOLD) unless the current one holds
  const dice = () => {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const r = (lo, hi) => Number((lo + Math.random() * (hi - lo)).toFixed(2));
    const algo = Math.floor(Math.random() * FM_ALGOS.length);
    const vals = { preset: '', algo, fb: Math.random() < 0.4 ? r(0.1, 0.7) : 0, chorus: Math.random() < 0.4 };
    for (let i = 0; i < 4; i++) {
      const car = FM_ALGOS[algo].car.includes(i);
      vals[`ratio${i}`] = car ? pick([1, 1, 1, 0.5, 2]) : pick([1, 1, 2, 2, 3, 4, 5, 7, 1.41, 3.5, 14]);
      vals[`level${i}`] = car ? (i === 0 ? r(0.7, 0.95) : r(0.3, 0.6)) : r(0.15, 0.7);
      vals[`atk${i}`] = Math.random() < 0.8 ? 0 : r(0.01, 0.3);
      vals[`dec${i}`] = car ? r(0.4, 4) : r(0.05, 2);
    }
    load(vals);
  };
  const pickPreset = (pr) => load(fmPresetParams(pr));
  const step = (d) => {
    const i = FM_PRESETS.findIndex((pr) => pr.v === findModule(mod.id).params.preset);
    pickPreset(FM_PRESETS[(i + d + FM_PRESETS.length) % FM_PRESETS.length]);
  };
  const disp = h('button', { class: 'lcd sel-disp', onpointerdown: stop });
  disp.addEventListener('click', () => {
    const cur = findModule(mod.id).params.preset;
    const item = (l, cls, fn) => h('button', { class: `pick ${cls}`, onclick: () => { closePopover(); fn(); } }, l);
    popover(disp, h('div', { class: 'pick-list' },
      FM_PRESETS.map((pr) => item(pr.l, pr.v === cur ? 'active' : '', () => pickPreset(pr))),
      item('⚄ DICE', 'fe-dice', dice)), { className: 'pop-select' });
  });
  const arrow = (d, t) => h('button', { class: 'sel-arrow', onpointerdown: stop, onclick: () => step(d) }, t);
  const diceBtn = h('button', { class: 'btn fm-dice', title: 'Roll a random new sound', onpointerdown: stop, onclick: dice }, '⚄ DICE');
  return {
    el: h('div', { class: 'ctl select fm-presets' }, h('div', { class: 'sel-body' }, arrow(-1, '‹'), disp, arrow(1, '›'), diceBtn), h('label', {}, 'PRESET')),
    update(p) {
      const pr = FM_PRESETS.find((x) => x.v === p.preset);
      const same = pr && Object.entries(fmPresetParams(pr)).every(([k, v]) => k === 'preset' || (typeof v === 'number' ? Math.abs(v - p[k]) < 0.005 : v === p[k]));
      disp.textContent = same ? pr.l : 'CUSTOM';
    },
    tick() {},
  };
}

// FM4 ADVANCED: the operator wiring, flowing left to right: filled boxes (right column) are the
// carriers you hear, an outlined box feeds whatever its line runs into, the loop is FEEDBACK on 4.
// ‹ › step through the algorithms.
function fmAlgo(mod) {
  const W = 176, H = 54;
  let shown = '';
  let last = 0;
  const c = h('canvas', { class: 'w-fm-algo', width: W * 2, height: H * 2 });
  const g = c.getContext('2d');
  const draw = (algo) => {
    const a = FM_ALGOS[algo] ?? FM_ALGOS[0];
    // column of each op = how many hops it is from a carrier (carriers rightmost)
    const depth = [0, 0, 0, 0];
    for (let pass = 0; pass < 4; pass++) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (a.mods[j].includes(i)) depth[i] = Math.max(depth[i], depth[j] + 1);
    const cols = Math.max(...depth) + 1;
    const top = 14;
    const pos = [];
    for (let d = 0; d < cols; d++) {
      const ids = [0, 1, 2, 3].filter((i) => depth[i] === d);
      ids.forEach((id, k) => { pos[id] = { x: W - 30 - d * ((W - 56) / Math.max(1, cols - 1)), y: top + ((H - top) * (k + 0.5)) / ids.length }; });
    }
    // LCD colours come from the skin; until the faceplate is in the page they can't be read
    const ink = c.isConnected ? getComputedStyle(c).color : '#ffb648';
    const bg = c.isConnected ? getComputedStyle(c.parentElement).backgroundColor : '#111';
    shown = c.isConnected ? `${algo}|${ink}` : '';
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    g.strokeStyle = ink;
    g.fillStyle = ink;
    g.lineWidth = 1.1;
    g.font = 'bold 8px monospace';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillText(`ALGO ${algo + 1} · ${a.l}`, 3, 6);
    const bw = 7, bh = 5; // half box size
    for (let j = 0; j < 4; j++) for (const i of a.mods[j]) {
      g.beginPath();
      g.moveTo(pos[i].x + bw, pos[i].y);
      g.lineTo(pos[j].x - bw, pos[j].y);
      g.stroke();
    }
    // carriers -> out
    const outX = W - 6;
    for (const i of a.car) {
      g.beginPath();
      g.moveTo(pos[i].x + bw, pos[i].y);
      g.lineTo(outX, pos[i].y);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(outX, Math.min(...a.car.map((i) => pos[i].y)));
    g.lineTo(outX, Math.max(...a.car.map((i) => pos[i].y)));
    g.stroke();
    // feedback loop on op 4 (over its box)
    const p4 = pos[3];
    g.beginPath();
    g.arc(p4.x, p4.y - bh - 3, 3, Math.PI * 0.1, Math.PI * 0.9, true);
    g.stroke();
    g.textAlign = 'center';
    for (let i = 0; i < 4; i++) {
      const { x, y } = pos[i];
      const car = a.car.includes(i);
      if (car) g.fillRect(x - bw, y - bh, bw * 2, bh * 2);
      else g.strokeRect(x - bw, y - bh, bw * 2, bh * 2);
      g.fillStyle = car ? bg : ink;
      g.fillText(String(i + 1), x, y + 0.5);
      g.fillStyle = ink;
    }
  };
  const step = (d) => {
    const cur = findModule(mod.id).params.algo ?? 0;
    setParam(mod.id, 'algo', (cur + d + FM_ALGOS.length) % FM_ALGOS.length);
  };
  const arrow = (d, t) => h('button', { class: 'sel-arrow', onpointerdown: stop, onclick: () => step(d) }, t);
  return {
    el: h('div', { class: 'ctl fm-algo' }, h('div', { class: 'sel-body' }, arrow(-1, '‹'), h('div', { class: 'lcd fm-algo-lcd' }, c), arrow(1, '›'))),
    update(p) {
      last = p.algo ?? 0;
      draw(last);
    },
    tick() {
      // first frame on the page, or the skin changed the LCD colours: redraw
      if (c.isConnected && shown !== `${last}|${getComputedStyle(c).color}`) draw(last);
    },
  };
}

// FILTER ENV: draws the envelope one note makes, in octaves above the resting cutoff
// (height = OPEN out of 6), over a fixed 1.6 s window so fast and slow shapes look different.
// The dashed line is a held note ending (0.4 s); after it the filter closes at SNAP speed.
function fenvScope() {
  const c = h('canvas', { class: 'w-fenv-scope', width: 300, height: 104 });
  const g = c.getContext('2d');
  const WIN = 1.6, NOTE = 0.4, PAD = 8;
  let raf = 0;
  const draw = (p) => {
    const col = getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#2ec4d6';
    const W = c.width, H = c.height;
    const X = (t) => (t / WIN) * W;
    const Y = (oct) => H - PAD - (Math.min(oct, 6) / 6) * (H - 2 * PAD);
    // superdough moves the cutoff between rest and rest*2^OPEN; HOLD is a share of that range in Hz
    const sus = Math.log2(1 + (2 ** p.open - 1) * p.hold);
    const atk = Math.max(p.swell, 0.001);
    // a SWELL longer than the note lets go before it reaches the top
    const pts = atk < NOTE ? [[0, 0], [atk, p.open]] : [[0, 0], [NOTE, p.open * (NOTE / atk)]];
    if (atk < NOTE) {
      const dEnd = Math.min(atk + p.snap, NOTE);
      const lv = p.open + (sus - p.open) * ((dEnd - atk) / p.snap);
      pts.push([dEnd, lv], [NOTE, lv]);
    }
    const end = pts[pts.length - 1];
    if (p.hold > 0.01) pts.push([NOTE + p.snap, 0]);
    else pts.push([end[0] + 0.01, 0]);
    pts.push([WIN, 0]);
    g.clearRect(0, 0, W, H);
    g.strokeStyle = col;
    g.globalAlpha = 0.35;
    g.lineWidth = 2;
    g.setLineDash([5, 5]);
    g.beginPath();
    g.moveTo(X(NOTE), 4);
    g.lineTo(X(NOTE), H - 4);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach(([t, v], i) => (i ? g.lineTo(X(t), Y(v)) : g.moveTo(X(t), Y(v))));
    g.stroke();
  };
  return {
    el: c,
    // next frame, so the canvas is on the panel and reads the skin's --scope-line
    update(p) {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => draw(p));
    },
    tick() {},
  };
}

// CHAIN: 4 x 8 song slots; click steps forward through A-H and rest, right-click back
function chain(mod) {
  const n = CHAIN_INPUTS.length + 1; // the letters, then rest
  const btns = [];
  const el = h('div', { class: 'w-chain' });
  const bump = (i, by) => {
    const next = [...findModule(mod.id).params.order];
    const cur = next[i] < 0 ? n - 1 : next[i];
    const v = (cur + by + n) % n;
    next[i] = v === n - 1 ? -1 : v;
    setParam(mod.id, 'order', next);
  };
  for (let i = 0; i < CHAIN_SLOTS; i++) {
    const b = h('button', { class: `step slot ${i % 8 === 4 ? 'bar' : ''}`, onpointerdown: stop }, h('b'));
    b.addEventListener('click', () => bump(i, 1));
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      bump(i, -1);
    });
    btns.push(b);
    el.append(b);
  }
  return {
    el,
    update(p) {
      btns.forEach((b, i) => {
        const v = p.order[i];
        b.classList.toggle('on', v >= 0);
        b.classList.toggle('off-len', i >= p.length);
        b.querySelector('b').textContent = v >= 0 ? CHAIN_INPUTS[v].toUpperCase() : '·';
      });
    },
    tick(cycle, meta) {
      const k = stepIndex(cycle, meta);
      btns.forEach((b, i) => b.classList.toggle('play', i === k));
    },
  };
}

// Same pattern Strudel plays for x(p,s,r): bjorklund, rotated by r.
export function euclidPattern(pulses, steps, rot = 0) {
  const b = bjorklund(pulses, steps).map((v) => (v ? 1 : 0));
  const r = rot % steps;
  return r ? b.slice(-r).concat(b.slice(0, -r)) : b;
}

function euclidRing(mod) {
  const svg = s('svg', { viewBox: '0 0 100 100', class: 'w-euclid' });
  let dots = [];
  return {
    el: svg,
    update(p) {
      const n = p.steps;
      const pat = euclidPattern(Math.min(p.pulses, n), n, p.rotate);
      svg.replaceChildren(s('circle', { cx: 50, cy: 50, r: 38, class: 'eu-ring' }));
      dots = pat.map((v, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        const d = s('circle', { cx: 50 + Math.cos(a) * 38, cy: 50 + Math.sin(a) * 38, r: v ? 6 : 3.2, class: v ? 'eu-hit' : 'eu-rest' });
        svg.append(d);
        return d;
      });
      svg.append(Object.assign(s('text', { x: 50, y: 56, class: 'eu-label' }), { textContent: `${Math.min(p.pulses, n)}/${n}` }));
    },
    tick(cycle, meta) {
      const k = stepIndex(cycle, meta);
      dots.forEach((d, i) => d.classList.toggle('play', i === k));
    },
  };
}

// BREATHE: one light per voice, as tall as that voice is loud right now, with its note under it
// (a dash when it follows a patched chord). Ink colour is read once per update, not per frame.
function breatheLights(mod) {
  const W = 200;
  const H = 46;
  const c = h('canvas', { class: 'w-breathe', width: W * 2, height: H * 2 });
  const g = c.getContext('2d');
  let plan = [];
  let follow = false;
  let ink = '';
  let shown = '';
  const draw = (cycle) => {
    if (!ink && c.isConnected) ink = getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#ffb648';
    const col = ink || '#ffb648';
    const key = cycle == null ? 'idle' : String(Math.round(cycle * 48));
    if (key === shown) return;
    shown = key;
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = col;
    g.font = 'bold 9px monospace';
    g.textAlign = 'center';
    const n = Math.max(1, plan.length);
    const cw = W / 8;
    const x0 = (W - n * cw) / 2;
    const top = 4;
    const bh = H - 18;
    plan.forEach((v, i) => {
      const lvl = cycle == null ? 0 : breatheLevel(v, cycle);
      const x = x0 + i * cw + 4;
      g.globalAlpha = 0.14;
      g.fillRect(x, top, cw - 8, bh);
      g.globalAlpha = 0.35 + 0.65 * lvl;
      const hh = Math.max(2, bh * lvl);
      g.fillRect(x, top + bh - hh, cw - 8, hh);
      g.globalAlpha = 0.8;
      g.fillText(follow ? '–' : midiToNote(v.midi).replace(/\d+$/, ''), x + (cw - 8) / 2, H - 4);
    });
    g.globalAlpha = 1;
  };
  return {
    el: h('div', { class: 'ctl breathe-box' }, c),
    update(p) {
      plan = breathePlan(p);
      follow = getPatch().cables.some((k) => k.to.m === mod.id && k.to.j === 'pitch');
      ink = '';
      shown = '';
      draw(null);
    },
    tick(cycle) {
      draw(isPlaying() ? cycle : null);
    },
  };
}

// LOGIC: a Venn diagram of A and B; the regions whose hits get through are lit, plus the rule in words.
function logicVenn(mod) {
  const id = `lg-${mod.id}`;
  const svg = s('svg', { viewBox: '0 0 120 76', class: 'w-logic' });
  const A = { cx: 46, cy: 32, r: 24 };
  const B = { cx: 74, cy: 32, r: 24 };
  const kids = (el, ...c) => (el.append(...c), el);
  const defs = kids(s('defs'),
    kids(s('mask', { id: `${id}-out` }), s('rect', { x: 0, y: 0, width: 120, height: 76, fill: '#fff' }), s('circle', { ...A, fill: '#000' }), s('circle', { ...B, fill: '#000' })),
    kids(s('mask', { id: `${id}-a` }), s('circle', { ...A, fill: '#fff' }), s('circle', { ...B, fill: '#000' })),
    kids(s('mask', { id: `${id}-b` }), s('circle', { ...B, fill: '#fff' }), s('circle', { ...A, fill: '#000' })),
    kids(s('clipPath', { id: `${id}-ab` }), s('circle', B)));
  // order = truth-table order: neither, A only, B only, both
  const regions = [
    s('rect', { x: 3, y: 3, width: 114, height: 58, rx: 6, mask: `url(#${id}-out)` }),
    s('circle', { ...A, mask: `url(#${id}-a)` }),
    s('circle', { ...B, mask: `url(#${id}-b)` }),
    s('circle', { ...A, 'clip-path': `url(#${id}-ab)` }),
  ];
  const label = (x, t) => Object.assign(s('text', { x, y: 37, class: 'lg-letter' }), { textContent: t });
  const says = s('text', { x: 60, y: 73, class: 'lg-says' });
  svg.append(defs, ...regions,
    s('rect', { x: 3, y: 3, width: 114, height: 58, rx: 6, class: 'lg-edge' }),
    s('circle', { ...A, class: 'lg-edge' }), s('circle', { ...B, class: 'lg-edge' }),
    label(36, 'A'), label(84, 'B'), says);
  return {
    el: svg,
    update(p) {
      const m = logicMode(p.mode);
      regions.forEach((r, i) => r.setAttribute('class', m.t[i] ? 'lg-on' : 'lg-off'));
      says.textContent = m.says;
    },
  };
}

// OCTAVE: big LCD with the shift in octaves ("0 & +1" when DOUBLE keeps the original too).
// The DOWN / UP push buttons arrive as actions; double-click the screen to go back to 0.
function octaveShift(mod) {
  const el = h('div', { class: 'lcd big oct editable', title: 'double-click to reset to 0' });
  const set = (v) => {
    const m = findModule(mod.id);
    if (!m) return;
    const next = Math.max(-OCT_MAX, Math.min(OCT_MAX, v));
    if (next !== (m.params.oct ?? 0)) setParam(mod.id, 'oct', next);
  };
  el.addEventListener('dblclick', (e) => { e.stopPropagation(); set(0); });
  return {
    el,
    update: (p) => {
      const v = p.oct ?? 0;
      const s = v > 0 ? `+${v}` : String(v);
      // DOUBLE: the original (0) plays too
      const dbl = !!p.double && v !== 0;
      el.textContent = dbl ? `0 & ${s}` : s;
      el.classList.toggle('dbl', dbl);
    },
    action: (spec) => set((findModule(mod.id)?.params.oct ?? 0) + (spec === 'up' ? 1 : -1)),
    tick() {},
  };
}

function bpmDisplay(mod, def) {
  const el = h('div', { class: 'lcd big bpm editable', title: 'double-click to type a tempo' });
  el.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    editValue(el, def.params.bpm, findModule(mod.id).params.bpm, (v) => setParam(mod.id, 'bpm', v));
  });
  return { el, update: (p) => (el.textContent = `${Math.round(p.bpm)}`), tick() {} };
}

const SHAPES = {
  sine: (t) => 0.5 + 0.5 * Math.sin(t * Math.PI * 2),
  tri: (t) => (t < 0.5 ? t * 2 : 2 - t * 2),
  saw: (t) => t,
  isaw: (t) => 1 - t,
  square: (t) => (t < 0.5 ? 0 : 1),
  rand: (t) => { const x = Math.sin(Math.floor(t * 8) * 12.9898) * 43758.5453; return x - Math.floor(x); },
  perlin: (t) => 0.5 + 0.35 * Math.sin(t * 6.3) * Math.cos(t * 2.1),
};

function lfoScope() {
  const c = h('canvas', { class: 'w-lfo', width: 140, height: 70 });
  const g = c.getContext('2d');
  let params = null;
  const draw = (cycle) => {
    if (!params) return;
    const f = SHAPES[params.shape] ?? SHAPES.sine;
    const col = getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#2ec4d6';
    g.clearRect(0, 0, c.width, c.height);
    g.strokeStyle = col;
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x <= c.width; x += 2) {
      let t = (x / c.width) % 1;
      if (params.step) t = Math.floor(t * 16) / 16;
      const y = 8 + (1 - f(t)) * (c.height - 16);
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    if (cycle != null) {
      const t = ((cycle * params.rate) % 1 + 1) % 1;
      const tt = params.step ? Math.floor(t * 16) / 16 : t;
      g.fillStyle = col;
      g.beginPath();
      g.arc(t * c.width, 8 + (1 - f(tt)) * (c.height - 16), 6, 0, Math.PI * 2);
      g.fill();
    }
  };
  return {
    el: c,
    update(p) {
      params = p;
      draw(null);
    },
    tick: (cycle) => cycle != null && draw(cycle),
  };
}

// KHAOZ: the butterfly (x against z) with a dot riding the current step; COLOR tints it.
// DICE (a panel action) rolls a new seed.
function khaozScope(mod) {
  const c = h('canvas', { class: 'w-khaoz', width: 260, height: 150 });
  const g = c.getContext('2d');
  let path = null;
  let col = '#2ec4d6';
  const draw = (k) => {
    if (!path) return;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of path.trail) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const sx = (x) => 10 + ((x - x0) / (x1 - x0 || 1)) * (c.width - 20);
    const sz = (z) => c.height - 10 - ((z - z0) / (z1 - z0 || 1)) * (c.height - 20);
    g.clearRect(0, 0, c.width, c.height);
    g.strokeStyle = col;
    g.globalAlpha = 0.75;
    g.lineWidth = 1.5;
    g.beginPath();
    path.trail.forEach(([x, z], i) => (i ? g.lineTo(sx(x), sz(z)) : g.moveTo(sx(x), sz(z))));
    g.stroke();
    g.globalAlpha = 1;
    if (k >= 0) {
      const [x, z] = path.trail[Math.min(path.trail.length - 1, Math.round(((k + 1) * path.trail.length) / path.steps) - 1)];
      g.fillStyle = col;
      g.shadowColor = col;
      g.shadowBlur = 10;
      g.beginPath();
      g.arc(sx(x), sz(z), 5, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
    }
  };
  return {
    el: c,
    update(p) {
      path = khaozPath(p);
      col = p.color || getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#2ec4d6';
      draw(-1);
    },
    tick(cycle, meta) {
      if (cycle != null) draw(stepIndex(cycle, meta));
    },
    action(id) {
      if (id !== 'dice') return;
      checkpoint();
      setParam(mod.id, 'seed', 1 + Math.floor(Math.random() * 1e6));
    },
  };
}

// VECTOR: the square. Corner knobs A B (top) and C D (bottom) pick the waves; the pad shows the
// puck (big ring) and the path the point travels (points 0-4, the curve between them).
// BASIC: drag anywhere = move the puck (the whole path moves with it); double-click = centre.
// ADVANCED: drag the nearest path point (or the puck, if that's nearer).
const VEC_PAD = 132;
function vectorPad(mod, def) {
  const S = VEC_PAD;
  const c = h('canvas', { class: 'w-vector-pad', width: S * 2, height: S * 2 });
  const g = c.getContext('2d');
  const knobs = [0, 1, 2, 3].map((i) => knob(mod, `wave${i}`, def.params[`wave${i}`]));
  knobs.forEach((k, i) => k.el.classList.add(`vec-k${i}`));
  let last = null;
  let shown = '';
  const geom = (p) => {
    const size = p.size ?? 0;
    const pts = vectorPoints(p.x, p.y, p.path ?? [], size);
    return { pts, curve: vectorCurve(pts, p.loop) };
  };
  const draw = (p) => {
    if (!p) return;
    const ink = c.isConnected ? getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#ffb648' : '#ffb648';
    shown = c.isConnected ? ink : '';
    const adv = p.face === 'advanced';
    const X = (u) => 8 + u * (S - 16);
    const Y = (v) => 8 + (1 - v) * (S - 16);
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, S, S);
    g.strokeStyle = ink;
    g.fillStyle = ink;
    // frame + crosshair
    g.globalAlpha = 0.25;
    g.lineWidth = 1;
    g.strokeRect(X(0), Y(1), S - 16, S - 16);
    g.beginPath();
    g.moveTo(X(0.5), Y(0)); g.lineTo(X(0.5), Y(1));
    g.moveTo(X(0), Y(0.5)); g.lineTo(X(1), Y(0.5));
    g.stroke();
    // corner names
    g.globalAlpha = 0.6;
    g.font = 'bold 8px monospace';
    const names = [0, 1, 2, 3].map((i) => VECTOR_WAVES[p[`wave${i}`]]?.l ?? '');
    g.textBaseline = 'top';
    g.textAlign = 'left'; g.fillText(`A ${names[0]}`, X(0) + 3, Y(1) + 3);
    g.textAlign = 'right'; g.fillText(`${names[1]} B`, X(1) - 3, Y(1) + 3);
    g.textBaseline = 'bottom';
    g.textAlign = 'left'; g.fillText(`C ${names[2]}`, X(0) + 3, Y(0) - 3);
    g.textAlign = 'right'; g.fillText(`${names[3]} D`, X(1) - 3, Y(0) - 3);
    // path
    const { pts, curve } = geom(p);
    g.globalAlpha = 0.85;
    g.lineWidth = 1.4;
    g.beginPath();
    curve.forEach((sg) => sg.forEach(([u, v], i) => (i ? g.lineTo(X(u), Y(v)) : g.moveTo(X(u), Y(v)))));
    g.stroke();
    // points: 0 = start (filled), 1-4 small (numbered on ADVANCED)
    g.globalAlpha = 1;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    pts.forEach(([u, v], i) => {
      g.beginPath();
      g.arc(X(u), Y(v), adv ? 5.5 : i ? 2 : 3.5, 0, Math.PI * 2);
      if (i === 0 || !adv) g.fill();
      else {
        g.fillStyle = getComputedStyle(c).backgroundColor || '#000';
        g.fill();
        g.fillStyle = ink;
        g.stroke();
      }
      if (adv) {
        g.fillStyle = i === 0 ? '#000' : ink;
        g.font = 'bold 7px monospace';
        g.fillText(String(i), X(u), Y(v) + 0.5);
        g.fillStyle = ink;
      }
    });
    // the puck
    g.lineWidth = 2;
    g.beginPath();
    g.arc(X(p.x), Y(p.y), 8, 0, Math.PI * 2);
    g.stroke();
  };
  // pointer -> 0..1 square position
  const at = (e) => {
    const r = c.getBoundingClientRect();
    const k = (S - 16) / S;
    const u = ((e.clientX - r.left) / r.width - 8 / S) / k;
    const v = 1 - ((e.clientY - r.top) / r.height - 8 / S) / k;
    return [Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))];
  };
  let grab = null; // 'puck' or a path point index
  const tip = (u, v) => {
    const r = c.getBoundingClientRect();
    const what = grab === 'puck' ? 'PUCK' : `POINT ${grab}`;
    showTip(`${what} · X ${u.toFixed(2)} · Y ${v.toFixed(2)}`, r.left + r.width / 2, r.top - 6);
  };
  const moveTo = (u, v) => {
    const p = findModule(mod.id).params;
    if (grab === 'puck') {
      setParam(mod.id, 'x', Number(u.toFixed(3)), { record: false });
      setParam(mod.id, 'y', Number(v.toFixed(3)), { record: false });
    } else {
      const k = Math.max(0.05, p.size) * 0.5;
      const cl = (n) => Number(Math.min(2, Math.max(-2, n)).toFixed(3));
      const path = (p.path ?? []).map((q) => [...q]);
      while (path.length < 5) path.push([0, 0]);
      path[grab] = [cl((u - p.x) / k), cl((v - p.y) / k)];
      setParam(mod.id, 'path', path, { record: false });
      if (p.motion) setParam(mod.id, 'motion', '', { record: false });
    }
    tip(u, v);
  };
  c.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    c.setPointerCapture(e.pointerId);
    checkpoint();
    const p = findModule(mod.id).params;
    const [u, v] = at(e);
    grab = 'puck';
    if (p.face === 'advanced' && p.size >= 0.05) {
      const pts = vectorPoints(p.x, p.y, p.path ?? [], p.size);
      let best = Math.hypot(u - p.x, v - p.y) * 1.3; // a point sitting on the puck wins
      pts.forEach(([a, b], i) => {
        const d = Math.hypot(u - a, v - b);
        if (d < best) { best = d; grab = i; }
      });
    }
    moveTo(u, v);
  });
  c.addEventListener('pointermove', (e) => {
    if (!c.hasPointerCapture(e.pointerId)) return;
    moveTo(...at(e));
  });
  const end = (e) => {
    if (!c.hasPointerCapture?.(e.pointerId)) return;
    c.releasePointerCapture(e.pointerId);
    hideTip();
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
  c.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    hideTip();
    if (findModule(mod.id).params.face === 'advanced') return;
    checkpoint();
    setParam(mod.id, 'x', 0.5, { record: false });
    setParam(mod.id, 'y', 0.5, { record: false });
  });
  return {
    el: h('div', { class: 'ctl vec-pad' }, knobs[0].el, knobs[1].el, h('div', { class: 'vec-screen' }, c), knobs[2].el, knobs[3].el),
    update(p) {
      last = p;
      knobs.forEach((k, i) => k.update(p[`wave${i}`]));
      draw(p);
    },
    tick() {
      if (c.isConnected && last && shown !== (getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#ffb648')) draw(last);
    },
  };
}

// TERRAIN: the map (5 x 5 grooves as dots, the puck as a ring) + a screen naming the nearest
// groove + three rows of lights showing what each lane plays (dim = sometimes, CHAOS).
// Drag = move the puck; double-click = land exactly on the nearest groove.
const TER_PAD = 132;
function terrainPad(mod) {
  const S = TER_PAD;
  const LW = 188;
  const LH = 66;
  const pad = h('canvas', { class: 'w-vector-pad w-terrain-pad', width: S * 2, height: S * 2 });
  const lights = h('canvas', { class: 'w-terrain-lights', width: LW * 2, height: LH * 2 });
  const name = h('div', { class: 'lcd ter-lcd' }, '');
  const g = pad.getContext('2d');
  const gl = lights.getContext('2d');
  let last = null;
  let lanes = null;
  let shown = '';
  let head = -1;
  const inkOf = (el) => (el.isConnected ? getComputedStyle(el).getPropertyValue('--scope-line').trim() || '#ffb648' : '#ffb648');
  const X = (u) => 8 + u * (S - 16);
  const Y = (v) => 8 + (1 - v) * (S - 16);
  const drawPad = (p) => {
    const ink = inkOf(pad);
    shown = pad.isConnected ? ink : '';
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, S, S);
    g.strokeStyle = ink;
    g.fillStyle = ink;
    g.globalAlpha = 0.25;
    g.lineWidth = 1;
    g.strokeRect(X(0), Y(1), S - 16, S - 16);
    const [sx, sy] = terrainSnap(p.x, p.y);
    for (let j = 0; j < 5; j++) {
      for (let i = 0; i < 5; i++) {
        const u = i / 4;
        const v = j / 4;
        const near = Math.abs(u - sx) < 1e-6 && Math.abs(v - sy) < 1e-6;
        g.globalAlpha = near ? 0.9 : 0.4;
        g.beginPath();
        g.arc(X(u), Y(v), near ? 3 : 2, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(X(p.x), Y(p.y), 8, 0, Math.PI * 2);
    g.stroke();
  };
  const drawLights = () => {
    if (!lanes) return;
    const ink = inkOf(lights);
    gl.setTransform(2, 0, 0, 2, 0, 0);
    gl.clearRect(0, 0, LW, LH);
    gl.fillStyle = ink;
    gl.font = 'bold 9px monospace';
    gl.textBaseline = 'middle';
    gl.textAlign = 'center';
    const cw = (LW - 14) / 16;
    const rh = LH / 3;
    lanes.forEach(({ chance }, r) => {
      const cy = r * rh + rh / 2;
      gl.globalAlpha = 0.7;
      gl.fillText(['K', 'S', 'H'][r], 5, cy + 0.5);
      chance.forEach((c, i) => {
        const x = 14 + i * cw;
        gl.globalAlpha = c > 0.1 ? 0.3 + 0.7 * c : i % 4 === 0 ? 0.2 : 0.1;
        gl.fillRect(x + 1, cy - rh / 2 + 3, cw - 2, rh - 6);
      });
    });
    if (head >= 0) {
      gl.globalAlpha = 0.9;
      gl.lineWidth = 1.5;
      gl.strokeStyle = ink;
      gl.strokeRect(14 + head * cw + 0.5, 1, cw - 1, LH - 2);
    }
    gl.globalAlpha = 1;
  };
  const at = (e) => {
    const r = pad.getBoundingClientRect();
    const k = (S - 16) / S;
    const u = ((e.clientX - r.left) / r.width - 8 / S) / k;
    const v = 1 - ((e.clientY - r.top) / r.height - 8 / S) / k;
    return [Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))];
  };
  const moveTo = (u, v) => {
    setParam(mod.id, 'x', Number(u.toFixed(3)), { record: false });
    setParam(mod.id, 'y', Number(v.toFixed(3)), { record: false });
    const r = pad.getBoundingClientRect();
    showTip(terrainName(u, v), r.left + r.width / 2, r.top - 6);
  };
  pad.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    pad.setPointerCapture(e.pointerId);
    checkpoint();
    moveTo(...at(e));
  });
  pad.addEventListener('pointermove', (e) => {
    if (!pad.hasPointerCapture(e.pointerId)) return;
    moveTo(...at(e));
  });
  const end = (e) => {
    if (!pad.hasPointerCapture?.(e.pointerId)) return;
    pad.releasePointerCapture(e.pointerId);
    hideTip();
  };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);
  pad.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    hideTip();
    const p = findModule(mod.id).params;
    const [x, y] = terrainSnap(p.x, p.y);
    checkpoint();
    setParam(mod.id, 'x', x, { record: false });
    setParam(mod.id, 'y', y, { record: false });
  });
  return {
    el: h('div', { class: 'ctl ter-pad' }, h('div', { class: 'vec-screen' }, pad), h('div', { class: 'ter-side' }, name, lights)),
    update(p) {
      last = p;
      lanes = terrainSteps(p);
      name.textContent = terrainName(p.x, p.y);
      drawPad(p);
      drawLights();
    },
    tick(cycle, meta) {
      const k = isPlaying() ? stepIndex(cycle, meta) : -1;
      const recolor = pad.isConnected && last && shown !== inkOf(pad);
      if (recolor) drawPad(last);
      if (k !== head || recolor) {
        head = k;
        drawLights();
      }
    },
  };
}

// FORK: this bar's coin flips as two rows of lights (top = A, bottom = B), read from the same
// seeded Strudel coin the code uses, one light per 16th. The screen shows the odds.
// Turning LOOP on keeps the flips of the bar playing now (keepAt = the loop block it sits in).
function forkLights(mod) {
  const W = 150;
  const H = 40;
  const c = h('canvas', { class: 'w-fork-lights', width: W * 2, height: H * 2 });
  const lcd = h('div', { class: 'lcd fork-lcd' }, '');
  const g = c.getContext('2d');
  let last = null;
  let bar = 0;
  let slot = -1;
  let flips = null;
  let key = '';
  let prevLoop;
  let lastCycle = null;
  let shown = '';
  let cvShown = false;
  const cvPatched = () => getPatch().cables.some((k) => k.to.m === mod.id && k.to.j === 'cv');
  const coins = (p) => {
    const k = `${forkSeed(mod.id, p)}|${p.loop}|${p.keepAt}|${bar}`;
    if (k === key) return flips;
    key = k;
    let pat = rand.seed(forkSeed(mod.id, p));
    if (p.loop > 0) pat = pat.ribbon(p.keepAt ?? 0, p.loop);
    flips = Array.from({ length: 16 }, (_, i) => pat.queryArc(bar + i / 16, bar + i / 16 + 1 / 64)[0]?.value ?? 0);
    return flips;
  };
  const draw = () => {
    const p = last;
    if (!p) return;
    const ink = c.isConnected ? getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#ffb648' : '#ffb648';
    shown = c.isConnected ? ink : '';
    const cv = cvPatched();
    const v = coins(p);
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = ink;
    g.strokeStyle = ink;
    g.font = 'bold 9px monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const cw = (W - 14) / 16;
    const rh = H / 2;
    ['A', 'B'].forEach((name, r) => {
      const cy = r * rh + rh / 2;
      g.globalAlpha = 0.7;
      g.fillText(name, 5, cy + 0.5);
      v.forEach((coin, i) => {
        const mine = r === 0 ? coin >= p.bias : coin < p.bias;
        g.globalAlpha = cv ? 0.18 : mine ? 1 : i % 4 === 0 ? 0.2 : 0.1;
        g.fillRect(14 + i * cw + 1, cy - rh / 2 + 3, cw - 2, rh - 6);
      });
    });
    if (slot >= 0) {
      g.globalAlpha = 0.9;
      g.lineWidth = 1.5;
      g.strokeRect(14 + slot * cw + 0.5, 1, cw - 1, H - 2);
    }
    g.globalAlpha = 1;
  };
  return {
    el: h('div', { class: 'ctl fork-box' }, lcd, c),
    update(p) {
      // LOOP switched on (or to another length) while playing: keep the flips of this bar
      if (prevLoop !== undefined && p.loop !== prevLoop && p.loop > 0 && lastCycle != null) {
        const k = forkKeepAt(lastCycle, p.loop);
        if (k !== p.keepAt) setParam(mod.id, 'keepAt', k, { record: false });
      }
      prevLoop = p.loop;
      last = p;
      const b = Math.round(p.bias * 100);
      cvShown = cvPatched();
      lcd.textContent = cvShown ? 'CV SWEEP' : `A ${100 - b} · ${b} B`;
      draw();
    },
    action(spec) {
      if (spec !== 'dice') return;
      checkpoint();
      setParam(mod.id, 'seed', 1 + Math.floor(Math.random() * 999), { record: false });
    },
    tick(cycle) {
      const playing = isPlaying() && cycle != null;
      lastCycle = playing ? cycle : null;
      const b = playing ? Math.floor(cycle) : bar;
      const s = playing ? Math.floor((cycle - Math.floor(cycle)) * 16) : -1;
      const recolor = c.isConnected && last && shown !== (getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#ffb648');
      const cv = last ? cvPatched() : false;
      if (last && cv !== cvShown) this.update(last);
      if (b !== bar || s !== slot || recolor) {
        bar = b;
        slot = s;
        draw();
      }
    },
  };
}

// GEARS: one row of dots per channel across one bar: a dot where the channel ticks (its RHY,
// SHIFT included; dimmer when PROB skips some), the playhead sweeping, dots it just passed glow.
function gearsDots(mod) {
  const W = 190;
  const H = 64;
  const c = h('canvas', { class: 'w-gears-dots', width: W * 2, height: H * 2 });
  const g = c.getContext('2d');
  let last = null;
  let base = 1 / 4;
  let pos = -1;
  let shown = '';
  const draw = () => {
    const p = last;
    if (!p) return;
    const ink = c.isConnected ? getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#ffb648' : '#ffb648';
    shown = c.isConnected ? ink : '';
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = ink;
    g.strokeStyle = ink;
    g.font = 'bold 9px monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const x0 = 16;
    const span = W - x0 - 6;
    const X = (t) => x0 + t * span;
    const rh = H / GEAR_CHANNELS;
    // beat lines
    g.globalAlpha = 0.18;
    for (let b = 1; b < 4; b++) g.fillRect(Math.round(X(b / 4)), 3, 1, H - 6);
    const bar = pos >= 0 ? Math.floor(pos) : 0;
    const now = pos >= 0 ? pos - bar : -1;
    for (let i = 0; i < GEAR_CHANNELS; i++) {
      const cy = i * rh + rh / 2;
      const { step, shift, prob } = gearChannel(p, i, base);
      g.globalAlpha = 0.7;
      g.fillText(String(i + 1), 6, cy + 0.5);
      if (prob <= 0.005) continue;
      // ticks of this bar: k * step + shift, folded into [bar, bar + 1)
      const first = Math.ceil((bar - shift) / step - 1e-9);
      for (let k = first; k * step + shift < bar + 1 - 1e-9; k++) {
        const t = k * step + shift - bar;
        const hot = now >= 0 && now >= t && now - t < 0.06;
        g.globalAlpha = hot ? 1 : 0.35 + 0.45 * prob;
        g.beginPath();
        g.arc(X(t) + 2, cy, hot ? 3.6 : 2.2, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (now >= 0) {
      g.globalAlpha = 0.8;
      g.fillRect(Math.round(X(now)), 2, 1.5, H - 4);
    }
    g.globalAlpha = 1;
  };
  return {
    el: c,
    update(p) {
      last = p;
      draw();
    },
    tick(cycle, meta) {
      if (meta?.base) base = meta.base;
      const next = isPlaying() && cycle != null ? cycle : -1;
      const recolor = c.isConnected && last && shown !== (getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#ffb648');
      if (next !== pos || recolor) {
        pos = next;
        draw();
      }
    },
  };
}

// TALK: eight letter slots (two rows of four). Click = next vowel, right-click = previous.
// Slots past LENGTH (or past the first on ONE) are dimmed; the one sounding now is lit.
function talkSlots(mod) {
  const btns = [];
  const el = h('div', { class: 'w-talk' });
  const turn = (i, by) => {
    const v = [...(findModule(mod.id).params.vowels ?? [])];
    while (v.length < TALK_SLOTS) v.push('a');
    v[i] = VOWELS[(VOWELS.indexOf(v[i]) + by + VOWELS.length) % VOWELS.length];
    setParam(mod.id, 'vowels', v);
  };
  for (let i = 0; i < TALK_SLOTS; i++) {
    const b = h('button', { class: 'lcd talk-slot', onpointerdown: stop }, 'a');
    b.addEventListener('click', () => turn(i, 1));
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      turn(i, -1);
    });
    btns.push(b);
    el.append(b);
  }
  let last = null;
  let lit = -2;
  const cvPatched = () => getPatch().cables.some((k) => k.to.m === mod.id && k.to.j === 'cv');
  return {
    el,
    update(p) {
      last = p;
      const used = talkUsed(p).length;
      btns.forEach((b, i) => {
        b.textContent = (p.vowels?.[i] ?? 'a').toUpperCase();
        b.classList.toggle('off-len', i >= used);
      });
      lit = -2;
    },
    tick(cycle) {
      if (!last) return;
      const n = talkUsed(last).length;
      let k = -1;
      if (isPlaying() && cycle != null && !(n > 1 && cvPatched())) {
        if (n === 1) k = 0;
        else if (last.mode === 'slow') k = Math.floor(cycle) % n;
        else k = Math.floor((cycle - Math.floor(cycle)) * n);
      }
      if (k === lit) return;
      lit = k;
      btns.forEach((b, i) => b.classList.toggle('play', i === k));
    },
  };
}

// VECTOR BASIC: MOTION picker (‹ name ›, click for the list) + DICE (new corner waves and a new path).
function vectorMotion(mod) {
  const load = (vals) => {
    checkpoint();
    for (const [k, x] of Object.entries(vals)) setParam(mod.id, k, x, { record: false });
  };
  const pickMotion = (m) => load(vectorMotionParams(m));
  const dice = () => {
    const r = (lo, hi) => Number((lo + Math.random() * (hi - lo)).toFixed(2));
    const waves = [];
    while (waves.length < 4) {
      const w = Math.floor(Math.random() * VECTOR_WAVES.length);
      if (!waves.includes(w)) waves.push(w);
    }
    const loop = ['loop', 'loop', 'ping', 'off'][Math.floor(Math.random() * 4)];
    const vals = { motion: '', loop, path: [0, 1, 2, 3, 4].map(() => [r(-1, 1), r(-1, 1)]), size: r(0.6, 1) };
    if (loop === 'loop') vals.path[4] = [...vals.path[0]];
    waves.forEach((w, i) => (vals[`wave${i}`] = w));
    [1, 2, 3, 4].forEach((i) => (vals[`t${i}`] = r(0.3, 2.5)));
    load(vals);
  };
  const step = (d) => {
    const i = VECTOR_MOTIONS.findIndex((m) => m.v === findModule(mod.id).params.motion);
    pickMotion(VECTOR_MOTIONS[(i + d + VECTOR_MOTIONS.length) % VECTOR_MOTIONS.length]);
  };
  const disp = h('button', { class: 'lcd sel-disp', onpointerdown: stop });
  disp.addEventListener('click', () => {
    const cur = findModule(mod.id).params.motion;
    const item = (l, cls, fn) => h('button', { class: `pick ${cls}`, onclick: () => { closePopover(); fn(); } }, l);
    popover(disp, h('div', { class: 'pick-list' },
      VECTOR_MOTIONS.map((m) => item(m.l, m.v === cur ? 'active' : '', () => pickMotion(m))),
      item('⚄ DICE', 'fe-dice', dice)), { className: 'pop-select' });
  });
  const arrow = (d, t) => h('button', { class: 'sel-arrow', onpointerdown: stop, onclick: () => step(d) }, t);
  const diceBtn = h('button', { class: 'btn fm-dice', title: 'New corner waves and a new path', onpointerdown: stop, onclick: dice }, '⚄ DICE');
  return {
    el: h('div', { class: 'ctl select vec-motion' }, h('div', { class: 'sel-body' }, arrow(-1, '‹'), disp, arrow(1, '›'), diceBtn), h('label', {}, 'MOTION')),
    update(p) {
      const m = VECTOR_MOTIONS.find((x) => x.v === p.motion);
      const same = m && Object.entries(vectorMotionParams(m)).every(([k, v]) => k === 'motion'
        || (k === 'path' ? v.every((q, i) => p.path?.[i] && Math.abs(q[0] - p.path[i][0]) + Math.abs(q[1] - p.path[i][1]) < 0.005)
          : typeof v === 'number' ? Math.abs(v - p[k]) < 0.005 : v === p[k]));
      disp.textContent = same ? m.l : 'CUSTOM';
    },
    tick() {},
  };
}

// OUTPUT scope: five looks (STYLE knob), optional COLOR override, FULL = fullscreen,
// BACK = drawn big behind the rack (see-through, click-through) while you keep patching.
const LOG_LO = Math.log(30);
const LOG_HI = Math.log(16000);
let backdropOn = false; // sticky across rebuilds (demo load), so a fresh OUTPUT goes straight back up
const freqBin = (an, f) => Math.min(an.frequencyBinCount - 1, Math.round((f / (an.context.sampleRate / 2)) * an.frequencyBinCount));

function scope() {
  const c = h('canvas', { class: 'w-scope', width: 400, height: 156 });
  const wrap = h('div', { class: 'w-scope-wrap' }, c, h('div', { class: 'scope-hint' }, 'click or Esc to exit'));
  const g = c.getContext('2d');
  const bufs = {};
  let style = 'trace';
  let colour = '';
  let peaks = [];
  let spin = 0;
  let gain = 1; // ORBIT / HALO auto-gain, so quiet mixes still fill the screen
  let fresh = true; // repaint the background fully on the next frame
  let fake = null; // { parent, next } when faking fullscreen (iPhone has no element fullscreen)
  const hold = h('div', { class: 'scope-hold' }, 'BACKDROP'); // keeps the panel's shape while the scope is on the stage
  let watch = 0;

  const isFull = () => document.fullscreenElement === wrap || !!fake;
  const isBack = () => hold.isConnected && wrap.classList.contains('back');
  const lightBack = (on) => hold.closest('.module')?.classList.toggle('scope-back', on);
  const toBack = () => {
    const stage = document.querySelector('.stage');
    if (!stage || !wrap.isConnected || isFull()) return;
    wrap.replaceWith(hold);
    stage.prepend(wrap); // after .stage::before (the backdrop art), before .rack-scroll
    wrap.classList.add('back');
    lightBack(true);
    fresh = true;
    // this OUTPUT got deleted or rebuilt: take the stranded scope off the stage
    watch = setInterval(() => !hold.isConnected && fromBack(), 500);
  };
  const fromBack = () => {
    clearInterval(watch);
    if (isFull()) exit();
    lightBack(false);
    wrap.classList.remove('back');
    hold.isConnected ? hold.replaceWith(wrap) : wrap.remove();
    fresh = true;
  };
  const enter = () => {
    if (wrap.requestFullscreen) {
      wrap.requestFullscreen().catch(() => {});
    } else {
      fake = { parent: wrap.parentNode, next: wrap.nextSibling };
      document.body.append(wrap);
      wrap.classList.add('full');
    }
  };
  const exit = () => {
    if (document.fullscreenElement === wrap) document.exitFullscreen();
    if (fake) {
      fake.parent.insertBefore(wrap, fake.next);
      wrap.classList.remove('full');
      fake = null;
      fresh = true;
    }
  };
  document.addEventListener('fullscreenchange', () => (fresh = true));
  wrap.addEventListener('pointerdown', (e) => isFull() && e.stopPropagation());
  wrap.addEventListener('click', () => isFull() && exit());

  const time = (an, key) => {
    bufs[key] ??= new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(bufs[key]);
    return bufs[key];
  };
  const freq = (an) => {
    bufs.f ??= new Uint8Array(an.frequencyBinCount);
    an.getByteFrequencyData(bufs.f);
    return bufs.f;
  };
  const autoGain = (buf) => {
    let peak = 0;
    for (let i = 0; i < buf.length; i += 4) peak = Math.max(peak, Math.abs(buf[i]));
    const want = 0.9 / Math.max(peak, 0.08);
    gain += (want - gain) * (want < gain ? 0.3 : 0.04);
    return gain;
  };
  // rising zero crossing, so periodic waves stand still
  const trigger = (buf) => {
    for (let i = 1; i < buf.length / 2; i++) if (buf[i - 1] < 0 && buf[i] >= 0) return i;
    return 0;
  };
  // energy of the log-spaced band [t0, t1) of 30 Hz..16 kHz, 0..1
  const band = (an, f, t0, t1) => {
    const a = freqBin(an, Math.exp(LOG_LO + (LOG_HI - LOG_LO) * t0));
    const b = Math.max(a + 1, freqBin(an, Math.exp(LOG_LO + (LOG_HI - LOG_LO) * t1)));
    let m = 0;
    for (let i = a; i < b; i++) m = Math.max(m, f[i]);
    return m / 255;
  };

  const fit = () => {
    const full = isFull() || isBack();
    const dpr = full ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const w = full ? Math.round(wrap.clientWidth * dpr) : 400;
    const ht = full ? Math.round(wrap.clientHeight * dpr) : 156;
    if (w && ht && (c.width !== w || c.height !== ht)) {
      c.width = w;
      c.height = ht;
      fresh = true;
    }
  };

  const STYLES = {
    // classic triggered waveform over a graticule
    trace(st, w, ht, k, bg) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, ht);
      g.globalAlpha = 0.12;
      g.lineWidth = k;
      for (let i = 1; i < 8; i++) {
        g.beginPath(); g.moveTo((i * w) / 8, 0); g.lineTo((i * w) / 8, ht); g.stroke();
      }
      for (let i = 1; i < 4; i++) {
        g.beginPath(); g.moveTo(0, (i * ht) / 4); g.lineTo(w, (i * ht) / 4); g.stroke();
      }
      g.globalAlpha = 1;
      g.lineWidth = 3 * k;
      g.shadowBlur = 8 * k;
      g.beginPath();
      if (st) {
        const buf = time(st.mono, 'm');
        const start = trigger(buf);
        const n = Math.min(buf.length - start, 1024);
        for (let i = 0; i < n; i++) {
          const x = (i / n) * w;
          const y = ht / 2 - buf[start + i] * ht * 0.45;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
      } else {
        g.moveTo(0, ht / 2);
        g.lineTo(w, ht / 2);
      }
      g.stroke();
    },
    // phosphor X/Y: signal against itself a few samples later, with afterglow
    orbit(st, w, ht, k, bg) {
      g.globalAlpha = 0.18;
      g.fillStyle = bg;
      g.fillRect(0, 0, w, ht);
      g.globalAlpha = 1;
      if (!st) return;
      const buf = time(st.mono, 'm');
      const lag = 90;
      const r = Math.min(w, ht) * 0.45 * autoGain(buf);
      g.lineWidth = 1.4 * k;
      g.shadowBlur = 6 * k;
      g.globalAlpha = 0.85;
      g.beginPath();
      for (let i = 0; i < buf.length - lag; i += 2) {
        const x = w / 2 + (buf[i] - buf[i + lag]) * r * 0.75 * (w / ht > 1.4 ? 1.6 : 1);
        const y = ht / 2 - (buf[i] + buf[i + lag]) * r * 0.5;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      g.globalAlpha = 1;
    },
    // log-spaced spectrum analyser with falling peak caps
    bars(st, w, ht, k, bg, col) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, ht);
      g.fillStyle = col;
      const n = Math.max(24, Math.min(96, Math.round(w / (8 * k))));
      if (peaks.length !== n) peaks = new Array(n).fill(0);
      const f = st ? freq(st.mono) : null;
      const bw = w / n;
      const cap = 2 * k;
      for (let i = 0; i < n; i++) {
        const v = f ? band(st.mono, f, i / n, (i + 1) / n) : 0;
        peaks[i] = Math.max(v, peaks[i] - 0.012);
        const bh = v * (ht - cap * 3);
        const x = i * bw + bw * 0.12;
        g.globalAlpha = 0.35 + 0.65 * v;
        g.fillRect(x, ht - bh, bw * 0.76, bh);
        g.globalAlpha = 1;
        if (peaks[i] > 0.01) g.fillRect(x, ht - peaks[i] * (ht - cap * 3) - cap * 2, bw * 0.76, cap);
      }
    },
    // waveform wrapped around a slowly turning ring, mirrored inside
    halo(st, w, ht, k, bg) {
      g.globalAlpha = 0.3;
      g.fillStyle = bg;
      g.fillRect(0, 0, w, ht);
      g.globalAlpha = 1;
      const buf = st ? time(st.mono, 'm') : null;
      const r0 = Math.min(w, ht) * 0.27;
      const amp = Math.min(w, ht) * 0.2 * (buf ? autoGain(buf) : 1);
      const start = buf ? trigger(buf) : 0;
      const n = 360;
      spin += 0.004;
      g.lineWidth = 2.2 * k;
      g.shadowBlur = 12 * k;
      for (const dir of [1, -0.55]) {
        g.beginPath();
        for (let i = 0; i <= n; i++) {
          const v = buf ? buf[start + (i % n) * 2] : 0;
          const a = (i / n) * Math.PI * 2 + spin;
          const r = r0 + v * amp * dir;
          const x = w / 2 + Math.cos(a) * r;
          const y = ht / 2 + Math.sin(a) * r;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.globalAlpha = dir > 0 ? 1 : 0.5;
        g.stroke();
      }
      g.globalAlpha = 1;
    },
    // scrolling spectrogram: low notes at the bottom, time flows left
    fall(st, w, ht, k, bg, col) {
      const sw = Math.max(1, Math.round(2 * k));
      if (fresh) {
        g.fillStyle = bg;
        g.fillRect(0, 0, w, ht);
      }
      g.drawImage(c, sw, 0, w - sw, ht, 0, 0, w - sw, ht);
      g.fillStyle = bg;
      g.fillRect(w - sw, 0, sw, ht);
      if (!st) return;
      const f = freq(st.mono);
      const rows = Math.min(160, Math.round(ht / (2 * k)));
      const rh = ht / rows;
      g.fillStyle = col;
      for (let i = 0; i < rows; i++) {
        const v = band(st.mono, f, i / rows, (i + 1) / rows);
        if (v < 0.04) continue;
        g.globalAlpha = v * v;
        g.fillRect(w - sw, ht - (i + 1) * rh, sw, rh + 0.5);
      }
      g.globalAlpha = 1;
    },
  };

  return {
    el: wrap,
    update(p) {
      if (p.style !== style || p.color !== colour) fresh = true;
      style = p.style;
      colour = p.color;
    },
    action(id) {
      if (id === 'full') isFull() ? exit() : enter();
      if (id === 'back') {
        backdropOn = !isBack();
        backdropOn ? toBack() : fromBack();
      }
    },
    tick() {
      if (backdropOn && !isBack() && !isFull()) toBack();
      fit();
      const st = analysers();
      const w = c.width;
      const ht = c.height;
      const k = Math.max(1, ht / 156);
      const cs = getComputedStyle(c);
      const bg = cs.getPropertyValue('--scope').trim() || '#06120f';
      const col = colour || cs.getPropertyValue('--scope-line').trim() || '#5bff9a';
      if (fresh && style !== 'fall') {
        g.fillStyle = bg;
        g.fillRect(0, 0, w, ht);
      }
      g.strokeStyle = g.fillStyle = g.shadowColor = col;
      g.save();
      (STYLES[style] ?? STYLES.trace)(st, w, ht, k, bg, col);
      g.restore();
      fresh = false;
    },
  };
}

// PAGE OUT: an LCD naming the page it sits on (follows renames and moves; checked per frame, cheap)
function pageName(mod) {
  const el = h('div', { class: 'lcd w-pagename' });
  const show = () => {
    const pg = findModule(mod.id)?.page;
    const name = (getPages().find((x) => x.id === pg)?.name ?? 'PAGE').toUpperCase();
    if (el.textContent !== name) el.textContent = name;
  };
  show();
  return { el, update: show, tick: show };
}

function meters() {
  const mk = () => {
    const segs = Array.from({ length: 12 }, (_, i) => h('i', { class: i >= 10 ? 'hot' : i >= 7 ? 'warm' : '' }));
    return { el: h('div', { class: 'meter-col' }, h('span', { class: 'clip' }), h('div', { class: 'meter-bar' }, segs.slice().reverse())), segs, clipT: 0 };
  };
  const l = mk();
  const r = mk();
  const el = h('div', { class: 'w-meters' }, l.el, r.el, h('div', { class: 'meter-lab' }, h('span', {}, 'L'), h('span', {}, 'R')));
  let buf = null;
  const level = (an) => {
    buf ??= new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(buf);
    let peak = 0;
    for (const v of buf) peak = Math.max(peak, Math.abs(v));
    return peak;
  };
  const draw = (m, peak) => {
    const db = 20 * Math.log10(peak || 1e-6);
    const lit = Math.round(((db + 48) / 48) * 12);
    m.segs.forEach((sEl, i) => sEl.classList.toggle('lit', i < lit));
    if (peak >= 0.99) m.clipT = performance.now();
    m.el.querySelector('.clip').classList.toggle('on', performance.now() - m.clipT < 1000);
  };
  return {
    el,
    update() {},
    tick() {
      const st = analysers();
      draw(l, st ? level(st.left) : 0);
      draw(r, st ? level(st.right) : 0);
    },
  };
}

// TAPE: two reels turning with the transport, tape running past three heads.
// Shorter TIME = faster tape, as on a real tape echo; active heads glow and
// pulse once per echo.
const DECK = { w: 212, h: 96, reelY: 34, reelL: 40, reelR: 172, pack: 20, tapeY: 82, heads: [76, 106, 136] };

function tapeDeck() {
  const { w, h: ht, reelY, reelL, reelR, pack, tapeY, heads } = DECK;
  const path = `M ${reelL} ${reelY + pack} L ${heads[0] - 14} ${tapeY} L ${heads[2] + 14} ${tapeY} L ${reelR} ${reelY + pack}`;
  const tape = s('svg', { class: 'tape-path', viewBox: `0 0 ${w} ${ht}`, width: w, height: ht });
  tape.append(s('path', { d: path, class: 'tape-band' }));
  const flow = s('path', { d: path, class: 'tape-flow' });
  tape.append(flow);
  const reel = (x) => h('img', { class: 'tape-reel', src: 'brand/tape-reel.png', alt: '', draggable: 'false', style: { left: `${x - 31}px`, top: `${reelY - 31}px` } });
  const reels = [reel(reelL), reel(reelR)];
  const glows = [];
  const headEls = heads.map((x, i) => {
    const glow = h('span', { class: 'tape-glow' });
    glows.push(glow);
    return h('div', { class: 'tape-head', style: { left: `${x - 10}px` } }, glow, h('img', { src: 'brand/tape-head.png', alt: '', draggable: 'false' }), h('em', {}, i + 1));
  });
  const el = h('div', { class: 'w-tape' }, tape, ...reels, ...headEls);
  let time = 3 / 16;
  let active = [1];
  let last = 0;
  return {
    el,
    update(p) {
      time = p.time;
      active = String(p.heads).split('+').map(Number);
      headEls.forEach((hd, i) => hd.classList.toggle('on', active.includes(i + 1)));
    },
    tick(cycle) {
      if (cycle == null) cycle = last;
      last = cycle;
      const revs = cycle * (0.125 / time);
      const deg = (revs * 360) % 360;
      // the tape leaves both reels along the bottom, moving right: both turn counter-clockwise
      for (const r of reels) r.style.transform = `rotate(${-deg}deg)`;
      flow.style.strokeDashoffset = String(-(revs * 2 * Math.PI * pack) % 24);
      glows.forEach((g, i) => {
        const span = time * (i + 1);
        const ph = ((cycle % span) + span) % span / span;
        g.style.opacity = active.includes(i + 1) ? String(0.35 + 0.65 * (1 - ph) ** 3) : '0';
      });
    },
  };
}

// FRIDGE: a little display for the freeze state. The FREEZE push button arrives as an action
// (so MIDI learn can press it too); the state lives in the audio engine, not in the patch.
const FRIDGE_TEXT = { off: 'READY', rec: 'REC', on: 'FROZEN' };
function fridgeDoor(mod) {
  const el = h('div', { class: 'lcd w-fridge' }, 'READY');
  let hint = 0;
  let shown = '';
  return {
    el,
    update() {},
    action(spec) {
      if (spec !== 'freeze') return;
      if (!isPlaying() && fridgeState(mod.id) === 'off') {
        hint = performance.now() + 1200; // nothing is sounding: there would be only silence to freeze
        return;
      }
      fridgeToggle(mod.id, findModule(mod.id)?.params.length ?? 0.5);
    },
    tick() {
      const st = fridgeState(mod.id);
      const text = performance.now() < hint ? 'PRESS PLAY' : FRIDGE_TEXT[st];
      if (text === shown) return;
      shown = text;
      el.textContent = text;
      const m = el.closest('.module');
      m?.classList.toggle('fridge-rec', st === 'rec');
      m?.classList.toggle('fridge-on', st === 'on');
    },
  };
}

// MIDI OUT: which device, and the notes as they go out. Click = pick the device, PANIC.
function midiOut(mod) {
  const dev = h('div', { class: 'mo-dev' });
  const notes = h('div', { class: 'mo-notes' });
  let shown = '';
  const draw = () => {
    const i = midiOutInfo(mod.id);
    const top = i.status ?? i.port;
    const text = `${top}|${i.notes}|${i.on}`;
    if (text === shown) return;
    shown = text;
    dev.textContent = top;
    notes.textContent = i.notes || '---';
    el.classList.toggle('sending', i.on && !i.status);
    el.classList.toggle('warn', !!i.status);
    el.title = `${i.port ?? 'No device picked'} · click to change`;
  };
  const pickDevice = async () => {
    if (!midiState().enabled && !(await enableMidi())) return toast(midiState().error ?? 'MIDI is not available here', 'warn');
    const { outputs } = midiState();
    const own = ownPort(mod.id);
    const main = defaultPort();
    // the first pick ever becomes the device for every MIDI OUT; after that a pick is for this one only
    const pick = (o) => { main ? setOwnPort(mod.id, o === main ? null : o) : setNotesPort(o); draw(); };
    menu(el, [
      ...(outputs.length ? outputs.map((o) => ({ label: o, hint: o === main ? 'main device' : '', active: (own ?? main) === o, action: () => pick(o) }))
        : [{ label: 'No MIDI device found: plug one in', disabled: true, action() {} }]),
      '-',
      { label: 'PANIC', hint: 'all notes off', action: () => { panic(); toast('All notes off'); } },
    ]);
  };
  const el = h('button', { class: 'lcd w-midi-out', onpointerdown: stop, onclick: pickDevice }, dev, notes);
  draw();
  return { el, update: draw, tick: draw };
}

// CV TOOLS: the range that comes out, 0 (left) to 1 (right), plus what it reads as in percent.
// "MAX" = the two signals together would go over the top, so the peaks are flattened.
function cvRange(mod) {
  const lit = h('i');
  const text = h('span', {});
  let p = null;
  let shown = '';
  const draw = () => {
    if (!p) return;
    const wired = getPatch().cables.filter((k) => k.to.m === mod.id).map((k) => k.to.j);
    const { lo, hi } = cvToolsRange(p, { a: wired.includes('a'), b: wired.includes('b') });
    const pct = (v) => Math.round(Math.min(1, v) * 100);
    const label = hi - lo < 0.005 ? `${pct(lo)}%` : `${pct(lo)}-${pct(hi)}%${hi > 1.001 ? ' MAX' : ''}`;
    if (label === shown) return;
    shown = label;
    text.textContent = label;
    lit.style.left = `${Math.min(97, pct(lo))}%`;
    lit.style.width = `${Math.max(3, pct(hi) - pct(lo))}%`;
  };
  return {
    el: h('div', { class: 'lcd w-cv-range' }, h('div', { class: 'cv-bar' }, lit), text),
    update(params) {
      p = params;
      draw();
    },
    tick: draw, // cables come and go without a param change
  };
}

// COMP: how many dB it is turning the sound down right now (fills from the right, like a hardware
// gain-reduction meter), and the STYLE picker (same idea as FILTER ENV's SHAPE).
const COMP_BARS = 12; // one dB each
function compMeter(mod) {
  const cells = Array.from({ length: COMP_BARS }, () => h('i'));
  const text = h('span', {}, '0.0 dB');
  let shown = '';
  let level = 0;
  return {
    el: h('div', { class: 'lcd w-comp' }, h('div', { class: 'comp-bar' }, cells), text),
    update() {},
    tick() {
      const now = isPlaying() ? compReduction(mod.id) : 0;
      level = Math.max(now, level - 0.25); // falls slowly enough to read
      if (level < 0.05) level = 0;
      const label = `${level ? '-' : ''}${level.toFixed(1)} dB`;
      if (label === shown) return;
      shown = label;
      text.textContent = label;
      const lit = Math.round(level);
      cells.forEach((c, i) => c.classList.toggle('on', COMP_BARS - i <= lit));
    },
  };
}

const COMP_PRESET_KEYS = ['ratio', 'attack', 'release', 'mix'];
function compPresets(mod) {
  const pick = (pr) => {
    checkpoint();
    for (const k of [...COMP_PRESET_KEYS, 'preset']) setParam(mod.id, k, k === 'preset' ? pr.v : pr[k], { record: false });
  };
  const step = (d) => {
    const i = COMP_PRESETS.findIndex((pr) => pr.v === findModule(mod.id).params.preset);
    pick(COMP_PRESETS[(i + d + COMP_PRESETS.length) % COMP_PRESETS.length]);
  };
  const disp = h('button', { class: 'lcd sel-disp', onpointerdown: stop });
  disp.addEventListener('click', () => {
    const cur = findModule(mod.id).params.preset;
    popover(disp, h('div', { class: 'pick-list' }, COMP_PRESETS.map((pr) => h('button', {
      class: `pick ${pr.v === cur ? 'active' : ''}`, onclick: () => { closePopover(); pick(pr); },
    }, pr.l))), { className: 'pop-select' });
  });
  const arrow = (d, t) => h('button', { class: 'sel-arrow', onpointerdown: stop, onclick: () => step(d) }, t);
  return {
    el: h('div', { class: 'ctl select' }, h('div', { class: 'sel-body' }, arrow(-1, '‹'), disp, arrow(1, '›')), h('label', {}, 'STYLE')),
    update(p) {
      const pr = COMP_PRESETS.find((x) => x.v === p.preset);
      disp.textContent = pr && COMP_PRESET_KEYS.every((k) => Math.abs(pr[k] - p[k]) < 0.0005) ? pr.l : 'CUSTOM';
    },
    tick() {},
  };
}

// STUTTER: same idea as FRIDGE's display. The STUTTER push button arrives as an action.
function stutterLamp(mod) {
  const el = h('div', { class: 'lcd w-fridge' }, 'READY');
  let hint = 0;
  let shown = '';
  return {
    el,
    update() {},
    action(spec) {
      if (spec !== 'stutter') return;
      if (!isPlaying()) {
        hint = performance.now() + 1200;
        return;
      }
      const p = findModule(mod.id)?.params ?? {};
      stutterPress(mod.id, p.rate ?? 1 / 16, p.span ?? 0.5);
    },
    tick() {
      const on = stutterState(mod.id) === 'on';
      const text = performance.now() < hint ? 'PRESS PLAY' : on ? 'STUTTER' : 'READY';
      if (text === shown) return;
      shown = text;
      el.textContent = text;
      el.closest('.module')?.classList.toggle('stutter-on', on);
    },
  };
}

// TURING: the ring of bits, read from the head (light 1 = gate, 2-9 = the note).
// While playing it shows the ring as it is now and flashes a bit as it flips.
function turingRing(mod) {
  const leds = [];
  const ring = h('div', { class: 'w-turing' });
  for (let i = 0; i < TURING_BITS; i++) {
    const b = h('span', { class: `tm-bit${i === 0 ? ' gate' : i <= 8 ? ' win' : ''}` }, h('span', { class: 'led' }));
    leds.push(b);
    ring.append(b);
  }
  const el = ring;
  let p = null;
  let last = { cycle: null, meta: null };
  const draw = (state, head, flip) => {
    const L = state.length;
    leds.forEach((b, i) => {
      b.classList.toggle('off-len', i >= L);
      b.querySelector('.led').classList.toggle('on', i < L && !!state[(head + i) % L]);
      b.classList.toggle('flip', flip && i === L - 1);
    });
  };
  return {
    el,
    update(np) {
      p = np;
      if (last.cycle == null) draw(np.bits.slice(0, np.length), 0, false);
    },
    tick(cycle, meta) {
      last = { cycle, meta };
      if (!p) return;
      const k = stepIndex(cycle, meta);
      if (k >= 0 && meta.run) draw(meta.run.states[k], k % p.length, !!meta.run.flips[k - 1]);
      else if (cycle == null) draw(p.bits.slice(0, p.length), 0, false);
    },
    action(spec) {
      const m = findModule(mod.id);
      if (!m) return;
      const q = m.params;
      checkpoint();
      if (spec === 'dice') {
        setParam(mod.id, 'bits', randomBits(), { record: false });
        setParam(mod.id, 'seed', 1 + Math.floor(Math.random() * 1e6), { record: false });
        return;
      }
      if (spec !== 'keep') return;
      // Lock what's playing now. The locked loop reads the ring at global step g, so
      // rotate the captured ring so step g lands on the bits sounding right now.
      const { cycle, meta } = last;
      const k = stepIndex(cycle, meta);
      if (k >= 0 && meta.run && meta.step) {
        const L = q.length;
        const g = Math.floor(cycle / meta.step + 1e-6);
        const s = meta.run.states[k];
        const bits = [...q.bits];
        for (let j = 0; j < L; j++) bits[j] = s[(((j - g + k) % L) + L) % L];
        setParam(mod.id, 'bits', bits, { record: false });
      }
      setParam(mod.id, 'lock', 1, { record: false });
    },
  };
}

// TURING status LCD: how restless LOCK makes it (flashes KEPT after KEEP).
function turingLcd(mod) {
  const el = h('div', { class: 'lcd w-fridge tm-lcd' }, 'SLOW');
  let lock = 0.75;
  let shown = '';
  let hint = 0;
  return {
    el,
    update: (p) => { lock = p.lock; },
    action: (spec) => { if (spec === 'keep') hint = performance.now() + 900; },
    tick() {
      const text = performance.now() < hint ? 'KEPT' : turingStatus(lock);
      if (text === shown) return;
      shown = text;
      el.textContent = text;
    },
  };
}

// TIDE: one slow swell across the stretched loop, the dot rides where you are in it;
// the corner says which bar of the slowed loop is playing.
function tideWave() {
  const c = h('canvas', { class: 'w-lfo w-tide', width: 192, height: 72 });
  const g = c.getContext('2d');
  let n = 4;
  let shown = null;
  const draw = (cycle) => {
    const col = getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#2ec4d6';
    const W = c.width;
    const H = c.height;
    const y = (t) => 14 + (0.5 - 0.5 * Math.cos(t * Math.PI * 2)) * (H - 26);
    g.clearRect(0, 0, W, H);
    g.globalAlpha = 0.35;
    g.fillStyle = col;
    for (let b = 1; b < n; b++) g.fillRect(Math.round((b / n) * W), 6, 2, H - 12);
    g.globalAlpha = 1;
    g.strokeStyle = col;
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x <= W; x += 2) x ? g.lineTo(x, H - y(x / W)) : g.moveTo(x, H - y(0));
    g.stroke();
    g.font = 'bold 18px monospace';
    g.textAlign = 'right';
    if (cycle != null) {
      const t = (((cycle / n) % 1) + 1) % 1;
      g.beginPath();
      g.arc(t * W, H - y(t), 7, 0, Math.PI * 2);
      g.fill();
      g.fillText(`${Math.floor(t * n) + 1}/${n}`, W - 6, 20);
    } else g.fillText(n === 1 ? 'x1' : `/${n}`, W - 6, 20);
  };
  return {
    el: c,
    update(p) { n = p.slow || 1; draw(shown); },
    tick(cycle) {
      if (cycle == null && shown == null) return; // stopped: nothing moves
      shown = cycle;
      draw(cycle);
    },
  };
}

// DRIFT: one lane per loop. The dot walks the lane once per loop length and glows while
// that loop's slice is playing; the top line is how long until it all lines up again.
function driftTime(bars, bpm) {
  const min = (bars * 240) / (bpm || 120) / 60;
  if (min < 60) return `${Math.max(1, Math.round(min))} MIN`;
  if (min < 60 * 48) return `${(min / 60).toFixed(min < 600 ? 1 : 0)} HRS`;
  if (min < 60 * 24 * 365) return `${Math.round(min / 1440)} DAYS`;
  const yrs = min / 525600;
  return yrs < 1000 ? `${Math.round(yrs)} YEARS` : 'FOREVER';
}
const fracLabel = (l) => {
  const f = Math.round((l % 1) * 16);
  return f ? `${Math.floor(l)}+${f}/16` : String(l);
};
function driftLanes() {
  const c = h('canvas', { class: 'w-lfo w-drift', width: 300, height: 150 });
  const g = c.getContext('2d');
  let loops = [3, 5, 7, 11];
  let bpm = 120;
  let shown = null;
  const draw = (cycle) => {
    const col = getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#2ec4d6';
    const W = c.width;
    const H = c.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = col;
    g.strokeStyle = col;
    g.font = 'bold 17px monospace';
    g.textAlign = 'left';
    g.fillText(`REPEATS IN ${driftTime(driftRepeat(loops), bpm)}`, 10, 22);
    const top = 34;
    const lane = (H - top - 6) / loops.length;
    const x0 = 78;
    const x1 = W - 12;
    g.font = 'bold 14px monospace';
    g.textAlign = 'right';
    loops.forEach((L, i) => {
      const yy = top + lane * (i + 0.5);
      g.globalAlpha = 0.8;
      g.fillText(fracLabel(L), x0 - 10, yy + 5);
      g.globalAlpha = 0.3;
      g.fillRect(x0, yy - 1, x1 - x0, 2);
      // the bar it plays in
      g.fillRect(x0, yy - Math.min(5, lane / 2 - 1), ((x1 - x0) / L), Math.min(10, lane - 2));
      const pos = cycle == null ? 0 : ((cycle % L) + L) % L;
      const on = cycle != null && pos < 1;
      g.globalAlpha = on ? 1 : 0.65;
      g.shadowColor = col;
      g.shadowBlur = on ? 12 : 0;
      g.beginPath();
      g.arc(x0 + (pos / L) * (x1 - x0), yy, Math.min(on ? 7 : 4.5, lane / 2), 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
    });
    g.globalAlpha = 1;
  };
  return {
    el: c,
    update(p) { loops = driftLoops(p); draw(shown); },
    tick(cycle, meta) {
      const b = meta?.bar ? Math.round(240 / meta.bar) : bpm;
      if (cycle == null && shown == null && b === bpm) return; // stopped: nothing moves
      bpm = b;
      shown = cycle;
      draw(cycle);
    },
  };
}

// AUTOMATION: the curve over LENGTH bars. Drag to draw it (one undo step per stroke, committed on
// release so a stroke is one recompile). While REC is armed the same drag moves HAND instead.
// Panel actions: RISE / FALL / SWELL / DIP presets, REC (module class auto-armed / auto-rec).
function autoLane(mod) {
  const W = 190;
  const H = 64;
  const c = h('canvas', { class: 'w-auto', width: W * 2, height: H * 2 });
  const g = c.getContext('2d');
  let params = null;
  let draft = null; // points being drawn (not in the store until release)
  let ink = '';
  let lastPos = null;
  const PAD = 4;
  const X = (u) => PAD + u * (W - PAD * 2);
  const Y = (v) => PAD + (1 - v) * (H - PAD * 2);
  const draw = (pos) => {
    if (!params) return;
    if (!ink && c.isConnected) ink = getComputedStyle(c).getPropertyValue('--scope-line').trim() || '#ffb648';
    const col = ink || '#ffb648';
    const len = params.length || 4;
    const pts = draft ?? autoCurve(params);
    const n = pts.length;
    const rec = recState(mod.id);
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    // bar lines
    g.strokeStyle = col;
    g.globalAlpha = 0.2;
    g.lineWidth = 1;
    g.beginPath();
    for (let b = 1; b < len; b++) {
      const x = Math.round(X(b / len)) + 0.5;
      g.moveTo(x, PAD); g.lineTo(x, H - PAD);
    }
    g.stroke();
    // the curve: straight segments exactly as the code plays them
    const segs = autoSegments(pts, !!params.smooth);
    g.beginPath();
    segs.forEach((s, i) => {
      if (!i) g.moveTo(X(s.a / n), Y(s.va));
      else if (!params.smooth) g.lineTo(X(s.a / n), Y(s.va));
      g.lineTo(X(s.b / n), Y(s.vb));
    });
    g.globalAlpha = 1;
    g.lineWidth = 2;
    g.stroke();
    g.lineTo(X(1), H - PAD);
    g.lineTo(X(0), H - PAD);
    g.closePath();
    g.globalAlpha = 0.15;
    g.fillStyle = col;
    g.fill();
    g.globalAlpha = 1;
    // playhead + where the CV is now
    if (pos != null) {
      const frac = (((pos % len) + len) % len) / len;
      const v = rec ? findModule(mod.id)?.params.hand ?? 0 : autoValueAt(params, frac);
      g.strokeStyle = col;
      g.globalAlpha = 0.5;
      g.beginPath();
      g.moveTo(Math.round(X(frac)) + 0.5, PAD); g.lineTo(Math.round(X(frac)) + 0.5, H - PAD);
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = rec ? '#ff4d3d' : col;
      g.shadowColor = g.fillStyle;
      g.shadowBlur = 8;
      g.beginPath();
      g.arc(X(frac), Y(v), 4, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
    }
    if (rec) {
      const msg = !rec.playing ? 'REC · PRESS PLAY' : rec.state === 'armed' ? 'REC · MOVE HAND' : `REC ${rec.done.toFixed(1)} / ${rec.len}`;
      g.font = 'bold 10px monospace';
      g.fillStyle = '#ff4d3d';
      g.fillText(msg, PAD + 3, PAD + 11);
      if (rec.state === 'rec') g.fillRect(X(0), H - PAD - 2, (W - PAD * 2) * (rec.done / rec.len), 2);
    }
  };
  const markRec = () => {
    const m = c.closest('.module');
    const r = recState(mod.id);
    m?.classList.toggle('auto-armed', r?.state === 'armed');
    m?.classList.toggle('auto-rec', r?.state === 'rec');
  };
  // pointer -> [step index, value]
  const at = (e) => {
    const r = c.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W; // canvas units (the rack may be zoomed)
    const py = ((e.clientY - r.top) / r.height) * H;
    const u = Math.min(0.9999, Math.max(0, (px - PAD) / (W - PAD * 2)));
    const v = Math.min(1, Math.max(0, 1 - (py - PAD) / (H - PAD * 2)));
    return [u, Math.round(v * 100) / 100];
  };
  let lastK = -1;
  const paint = (e) => {
    const [u, v] = at(e);
    if (recState(mod.id)) return recHand(mod.id, v);
    const n = draft.length;
    const k = Math.floor(u * n);
    // fill between the last point and this one so a fast stroke leaves no gaps
    if (lastK >= 0 && lastK !== k) {
      const v0 = draft[lastK];
      const dir = k > lastK ? 1 : -1;
      for (let j = lastK + dir; j !== k; j += dir) draft[j] = Math.round((v0 + ((v - v0) * (j - lastK)) / (k - lastK)) * 100) / 100;
    }
    draft[k] = v;
    lastK = k;
    draw(lastPos);
  };
  c.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.button !== 0 || !params) return;
    c.setPointerCapture(e.pointerId);
    if (!recState(mod.id)) draft = autoCurve(params).slice();
    lastK = -1;
    paint(e);
  });
  c.addEventListener('pointermove', (e) => {
    if (c.hasPointerCapture(e.pointerId)) paint(e);
  });
  const end = (e) => {
    if (!c.hasPointerCapture?.(e.pointerId)) return;
    c.releasePointerCapture(e.pointerId);
    if (!draft) return;
    const pts = draft;
    draft = null;
    checkpoint();
    setParam(mod.id, 'points', pts, { record: false });
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
  return {
    el: c,
    update(p) {
      params = p;
      ink = '';
      markRec();
      draw(lastPos);
    },
    tick(cycle) {
      markRec();
      if (cycle == null && lastPos == null) return;
      lastPos = cycle;
      draw(cycle);
    },
    action(id) {
      if (id === 'rec') {
        recToggle(mod.id);
        markRec();
        return draw(lastPos);
      }
      if (!AUTO_SHAPES[id] || !params) return;
      checkpoint();
      setParam(mod.id, 'points', autoShape(id, params.length || 4), { record: false });
    },
  };
}

export const WIDGETS = { midiOut, cvRange, compMeter, compPresets, pageName, autoLane, talkSlots, gearsDots, forkLights, logicVenn, breatheLights, terrainPad, tideWave, driftLanes, turingRing, turingLcd, steps, grid, melody, chopper, arp, chords, chordPresets, chordMoods, fmPresets, fmAlgo, vectorPad, vectorMotion, fenvPresets, fenvScope, chain, euclidRing, octaveShift, bpmDisplay, lfoScope, khaozScope, scope, meters, tapeDeck, fridgeDoor, stutterLamp };
