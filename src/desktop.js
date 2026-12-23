import './styles/app.css';
import * as store from './core/store.js';
import { compilePatch } from './core/compile.js';
import * as engine from './core/engine.js';
import * as recorder from './core/recorder.js';
import { initLocal, loadPack } from './core/samples.js';
import { downloadPatch, fetchDemo, fetchDemoIndex, loadLocal, patchFromHash, pickPatchFile, saveLocal, shareUrl } from './core/persist.js';
import { currentSkin, fetchSkinIndex, restoreSkin, useCustomSkin, useSkin } from './core/skins.js';
import * as rack from './ui/rack.js';
import { mountInspector } from './ui/inspector.js';
import { mountModuleDrawer } from './ui/drawers.js';
import { mountPageBar } from './ui/pages.js';
import { clearArrowField, stepArrowField } from './ui/arrows.js';
import { h, menu, modal, readout, toast } from './ui/dom.js';
import { randomName } from './core/names.js';
import { RANDOM_GENRES, randomPatch } from './core/randompatch.js';
import { zip } from './core/zip.js';
import { globalMenuItems, markMidi, midiButton, setRecordAction } from './ui/midi.js';
import { readMeter } from './core/perfmeter.js';

const SOURCE_URL = 'https://github.com/imehesz/bonfirestack';
const COFFEE_URL = 'https://buymeacoffee.com/imehesz';
const DISCORD_URL = 'https://discord.gg/6v9BGu6qQX';

const app = document.getElementById('app');
let meta = {};
let compiled = null;

// ---------------- layout ----------------
const playBtn = h('button', {
  class: 'transport', title: 'Play / stop (Space) · right-click to map a MIDI knob or button', onclick: () => engine.togglePlay(),
  oncontextmenu: (e) => { e.preventDefault(); menu(playBtn, globalMenuItems('play')); },
});

// ---------------- WAV recording ----------------
const recBtn = h('button', {
  class: 'transport rec', title: 'Record a WAV: starts on the next bar, press again to stop and download · right-click to map a MIDI button', onclick: () => toggleRecord(),
  oncontextmenu: (e) => { e.preventDefault(); menu(recBtn, globalMenuItems('rec')); },
});
let recBusy = false;
let recTimer = null;
const showRec = () => {
  const t = recorder.elapsed();
  recBtn.classList.toggle('on', t != null);
  recBtn.classList.toggle('armed', t != null && t < 0);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const len = recorder.length();
  if (t == null) recBtn.innerHTML = '<span>●</span> REC';
  else if (t < 0) recBtn.innerHTML = `<span>●</span> ${recorder.isStems() ? 'STEMS' : 'WAIT'}`;
  else if (len != null) recBtn.innerHTML = `<span>●</span> ${mmss(Math.min(t, len))}/${mmss(len)}`;
  else recBtn.innerHTML = `<span>●</span> ${mmss(t)}`;
};
setRecordAction(() => toggleRecord());
async function toggleRecord() {
  if (recBusy) return;
  recBusy = true;
  try {
    if (recorder.isStems()) await finishStems(); // REC or STOP during a stem export ends it early
    else if (recorder.isRecording()) await finishRecording();
    else {
      if (!engine.isPlaying()) await engine.play();
      await recorder.startRecording(await engine.nextBarTime());
      recTimer = setInterval(showRec, 250);
    }
  } catch (e) {
    toast(`Recording failed: ${e.message}`, 'warn');
  } finally {
    recBusy = false;
    showRec();
  }
}
async function finishRecording() {
  clearInterval(recTimer);
  const blob = await recorder.stopRecording();
  showRec();
  if (!blob) return toast('Nothing recorded — stopped before the first bar', 'warn');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(store.getPatch().name || 'bonfire').replace(/[^\w-]+/g, '-').toLowerCase()}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.wav`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`Saved ${a.download}`);
}
showRec();
// ---------------- STEM export ----------------
// Any MIXER channel can be a stem; the ones on the MIXER(s) feeding OUTPUT come pre-ticked. The
// compiler gives the bottom channels their own Strudel orbits and the recorder taps them all at
// once (a channel fed by a sub-MIXER = the sum of its orbits), so one real-time pass gives every
// chosen stem plus the full mix, sample-aligned. Settings remembered per browser.
const STEMS_KEY = 'bonfire.stems';
const fileSafe = (s) => s.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'stem';
function stemPrefs() {
  try {
    return { bars: 8, tail: 2, mix: true, ...JSON.parse(localStorage.getItem(STEMS_KEY)) };
  } catch {
    return { bars: 8, tail: 2, mix: true };
  }
}
function showStemExport() {
  if (recorder.isRecording()) return toast('A recording is already running', 'warn');
  const stems = compiled?.stems ?? [];
  if (!stems.length) {
    const dlg = modal(h('div', { class: 'mod-settings' },
      h('h2', {}, 'EXPORT STEMS'),
      h('p', { class: 'stems-note' }, 'Stems are MIXER channels: every channel of every MIXER in the patch can become its own WAV. Patch your parts into a MIXER (and that MIXER into OUTPUT) to get some.'),
      h('div', { class: 'confirm-actions' }, h('button', { class: 'btn accent', onclick: () => dlg.close() }, 'OK'))), { className: 'modal-confirm' });
    return;
  }
  const prefs = stemPrefs();
  const checks = stems.map((st) => h('input', { type: 'checkbox', checked: st.suggested }));
  const label = (id) => store.findModule(id)?.label || id;
  const groups = [];
  stems.forEach((st, i) => {
    let g = groups.find((x) => x.mixer === st.mixer);
    if (!g) groups.push((g = { mixer: st.mixer, top: st.suggested, rows: [] }));
    g.rows.push(h('label', { class: 'stems-row' }, checks[i], h('b', {}, `CH ${st.ch + 1}`), ` ${st.name}`));
  });
  const mixCheck = h('input', { type: 'checkbox', checked: prefs.mix });
  const bars = h('input', { class: 'set-name stems-num', type: 'number', min: 1, max: 256, step: 1, value: prefs.bars });
  const tail = h('input', { class: 'set-name stems-num', type: 'number', min: 0, max: 30, step: 0.5, value: prefs.tail });
  const info = h('p', { class: 'stems-note' });
  const secs = () => Math.max(1, Math.round(+bars.value || 1)) * (240 / (compiled?.bpm || 120)) + Math.max(0, +tail.value || 0);
  const upd = () => (info.textContent = `Takes ${secs().toFixed(1)} s, recorded live from the next bar line (it starts playback if needed). `
    + 'Every file starts and ends on the same sample, so they line up at zero in any DAW. TAIL lets reverbs and delays ring out.');
  bars.addEventListener('input', upd);
  tail.addEventListener('input', upd);
  upd();
  const go = () => {
    const chosen = stems.filter((_, i) => checks[i].checked);
    if (!chosen.length && !mixCheck.checked) return toast('Tick at least one stem', 'warn');
    const opts = { bars: Math.max(1, Math.round(+bars.value || 1)), tail: Math.max(0, +tail.value || 0), mix: mixCheck.checked };
    try {
      localStorage.setItem(STEMS_KEY, JSON.stringify(opts));
    } catch { /* ignore */ }
    dlg.close();
    startStemExport(chosen, opts);
  };
  const dlg = modal(h('div', { class: 'mod-settings stems-dlg' },
    h('h2', {}, 'EXPORT STEMS', h('small', {}, ` ${store.getPatch().name || ''}`)),
    h('div', { class: 'set-label' }, 'STEMS',
      h('div', { class: 'stems-list' },
        h('label', { class: 'stems-row' }, mixCheck, h('b', {}, 'MIX'), ' full mix'),
        ...groups.map((g) => h('div', { class: 'stems-group' },
          h('div', { class: 'stems-head' }, label(g.mixer).toUpperCase(), g.top ? h('small', {}, ' · feeds OUTPUT (suggested)') : null),
          ...g.rows)))),
    h('div', { class: 'stems-nums' },
      h('label', { class: 'set-label' }, 'BARS', bars),
      h('label', { class: 'set-label' }, 'TAIL (s)', tail)),
    info,
    h('p', { class: 'stems-note fine' }, 'Tick any channels, from any MIXER: a channel fed by another MIXER is that whole sub-mix. Files are named after the module feeding each channel (right-click a module → Settings to name it). Everything is held in memory until the ZIP downloads, so this is made for loops and short pieces, not hour-long sets. On heavy patches the speakers may crackle while it records: that is normal, the files are captured cleanly.'),
    h('div', { class: 'confirm-actions' },
      h('button', { class: 'btn', onclick: () => dlg.close() }, 'CANCEL'),
      h('button', { class: 'btn accent', onclick: go }, 'RECORD STEMS'))), { className: 'modal-confirm' });
}
async function startStemExport(chosen, { bars, tail, mix }) {
  if (recBusy || recorder.isRecording()) return;
  recBusy = true;
  try {
    if (!engine.isPlaying()) await engine.play();
    const startAt = await engine.nextBarTime();
    if (startAt == null) throw new Error('playback did not start');
    const endAt = startAt + bars * (240 / (compiled?.bpm || 120)) + tail;
    const list = chosen.map((st, i) => ({ name: `${String(i + 1).padStart(2, '0')}_${fileSafe(st.name)}`, orbits: st.orbits }));
    list.push({ name: '99_other', orbits: compiled?.looseOrbits ?? [1] }); // anything not on a MIXER (dropped if silent)
    const done = recorder.startStems(list, { startAt, endAt, mix });
    recTimer = setInterval(showRec, 250);
    done.then(() => recorder.isStems() && !recBusy && toggleRecord());
  } catch (e) {
    toast(`Stem export failed: ${e.message}`, 'warn');
  } finally {
    recBusy = false;
    showRec();
  }
}
async function finishStems() {
  clearInterval(recTimer);
  const takes = await recorder.stopStems();
  showRec();
  if (!takes.length) return toast('Nothing recorded — stopped before the first bar', 'warn');
  const files = [];
  for (const t of takes) {
    const name = t.name === 'full mix' ? '00_full-mix' : t.name;
    files.push({ name: `${name}.wav`, data: new Uint8Array(await t.blob.arrayBuffer()) });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(zip(files));
  a.download = `${fileSafe(store.getPatch().name || 'bonfire')}-stems.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`Saved ${a.download} (${files.length} WAV${files.length === 1 ? '' : 's'})`);
}
const nameInput = h('input', { class: 'patch-name', spellcheck: 'false', title: 'Patch name' });
nameInput.addEventListener('change', () => store.setName(nameInput.value.trim() || 'Untitled'));
nameInput.addEventListener('keydown', (e) => e.key === 'Enter' && nameInput.blur());
const zoomLabel = h('span', { class: 'zoom-val' });

// dice: untitled patches just get a name; a named one asks before it's replaced
const DIE_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><g fill="currentColor" stroke="none"><circle cx="8" cy="8" r="1.6"/><circle cx="16" cy="8" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="8" cy="16" r="1.6"/><circle cx="16" cy="16" r="1.6"/></g></svg>';
function rollName() {
  const cur = (store.getPatch().name ?? '').trim();
  const next = randomName();
  if (!cur || cur === 'Untitled') return store.setName(next);
  const dlg = modal(h('div', { class: 'confirm' },
    h('p', {}, 'Replace the name ', h('b', {}, `“${cur}”`), ' with ', h('b', {}, `“${next}”`), '?'),
    h('div', { class: 'confirm-actions' },
      h('button', { class: 'btn', onclick: () => dlg.close() }, 'KEEP'),
      h('button', { class: 'btn accent', onclick: () => { store.setName(next); dlg.close(); } }, 'REPLACE'))), { className: 'modal-confirm' });
}

const cablesLed = h('span', { class: 'led' });
const syncCablesBtn = () => cablesLed.classList.toggle('on', !rack.rackSettings.hideCables);
const cablesBtn = h('button', {
  class: 'tb cables-toggle', title: 'Show / hide the cables (patching still works)',
  onclick: () => { rack.setCablesHidden(!rack.rackSettings.hideCables); syncCablesBtn(); },
}, cablesLed, 'CABLES');
syncCablesBtn();

// ---------------- load meter (how hard the browser is working) ----------------
// Each figure turns amber / red past its limit; click for what they mean.
const meterCells = {};
const meterCell = (key, label) => (meterCells[key] = h('span', { class: 'pm-cell' }, h('b', {}, label), h('i', {}, '–')));
const loadMeter = h('button', {
  class: 'lcd tb-meter', title: 'Load meter: click for what the numbers mean', onclick: () => showMeterHelp(),
}, meterCell('ui', 'UI'), meterCell('voices', 'VOICES'), meterCell('late', 'LATE'), meterCell('audio', 'AUDIO'), meterCell('glitch', 'GLITCH'), meterCell('cpu', 'CPU'));
const level = (v, warn, bad) => (v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok');
const CPU_LEVEL = { nominal: 'ok', fair: 'ok', serious: 'warn', critical: 'bad' };
function showMeter() {
  const m = readMeter();
  const set = (key, text, lvl) => {
    const cell = meterCells[key];
    cell.hidden = text == null; // figures this browser can't measure stay out of the way
    if (text == null) return;
    cell.lastChild.textContent = text;
    cell.dataset.level = lvl;
  };
  set('ui', `${Math.round(m.ui)}ms`, level(m.ui, 25, 50));
  set('voices', String(m.voices), level(m.voices, 64, 110));
  set('late', String(m.late), m.late ? 'bad' : 'ok');
  set('audio', m.audio == null ? null : `${Math.round(m.audio * 100)}%`, level(m.audio ?? 0, 0.6, 0.85));
  set('glitch', m.glitch == null ? null : String(m.glitch), m.glitch ? 'bad' : 'ok');
  set('cpu', m.cpu == null ? null : m.cpu.toUpperCase(), CPU_LEVEL[m.cpu] ?? 'ok');
}
setInterval(showMeter, 250);
showMeter();

// The topbar info slot shows ONE of: the load meter (default) or the knob readout + version.
// The ⇄ button switches; the choice is remembered.
let topInfo = 'meter';
try {
  topInfo = localStorage.getItem('bonfire.topInfo') === 'readout' ? 'readout' : 'meter';
} catch { /* ignore */ }
const infoToggle = h('button', {
  class: 'tb icon info-toggle', title: 'Switch between the load meter and the knob readout', onclick: () => setTopInfo(topInfo === 'meter' ? 'readout' : 'meter'),
}, '⇄');
function setTopInfo(which) {
  topInfo = which;
  loadMeter.hidden = which !== 'meter';
  readout.hidden = which !== 'readout';
  try {
    localStorage.setItem('bonfire.topInfo', which);
  } catch { /* ignore */ }
}
const infoSlot = h('div', { class: 'tb-info' }, infoToggle, loadMeter, readout);
setTopInfo(topInfo);
function showMeterHelp() {
  const row = (name, text) => h('p', {}, h('b', {}, name), ' ', text);
  const dlg = modal(h('div', { class: 'meter-help' },
    h('h2', {}, 'LOAD METER'),
    row('UI', 'the longest the page froze in the last 2 seconds. The music is planned only 0.1 s ahead on this same thread, so past ~50 ms notes start coming in late. Big patches, the CODE tab open and lots of animated modules all add to it.'),
    row('VOICES', 'notes sounding right now (an estimate). Around 128 the oldest ones get cut off.'),
    row('LATE', 'notes in the last 10 seconds that arrived too late and were skipped: the gaps you hear. If this goes up, the page (UI) is too busy.'),
    row('AUDIO', 'how busy the sound thread is (only in browsers that report it). Near 100% you get crackles: too many voices, big reverbs or heavy modules.'),
    row('GLITCH', 'sound dropouts in the last 10 seconds (only in browsers that report it).'),
    row('CPU', 'how loaded the whole computer is: NOMINAL, FAIR, SERIOUS, CRITICAL (Chrome / Edge only).'),
    h('p', { class: 'meter-help-dim' }, 'Green = fine, amber = getting close, red = you will hear it.'),
    h('div', { class: 'confirm-actions' }, h('button', { class: 'btn accent', onclick: () => dlg.close() }, 'OK'))), { className: 'modal-confirm' });
}

const topbar = h('header', { class: 'topbar' },
  h('button', { class: 'brand', title: 'About Bonfire STACK', onclick: () => showSplash() }, h('img', { src: 'brand/logo.png', alt: 'Bonfire STACK' })),
  playBtn,
  recBtn,
  nameInput,
  h('button', { class: 'tb icon dice', title: 'Random name', onclick: rollName, html: DIE_SVG }),
  h('nav', { class: 'tb-nav' },
    h('button', { class: 'tb', onclick: () => leftDrawer.classList.toggle('open') }, 'MODULES'),
    h('button', { class: 'tb', onclick: (e) => patchMenu(e.currentTarget) }, 'PATCH ▾'),
    h('button', { class: 'tb', onclick: (e) => demoMenu(e.currentTarget) }, 'DEMOS ▾'),
    h('button', { class: 'tb', onclick: (e) => skinMenu(e.currentTarget) }, 'SKIN ▾'),
    cablesBtn,
    midiButton,
    infoSlot),
  h('div', { class: 'tb-right' },
    h('button', { class: 'tb icon', title: 'Undo (Ctrl+Z)', onclick: store.undoChange }, '↶'),
    h('button', { class: 'tb icon', title: 'Redo (Ctrl+Shift+Z)', onclick: store.redoChange }, '↷'),
    h('div', { class: 'zoom' },
      h('button', { class: 'tb icon', title: 'Zoom out (Ctrl+wheel)', onclick: () => rack.setZoom(rack.rackSettings.zoom / 1.1) }, '−'),
      zoomLabel,
      h('button', { class: 'tb icon', title: 'Zoom in', onclick: () => rack.setZoom(rack.rackSettings.zoom * 1.1) }, '+')),
    h('button', { class: 'tb', title: 'Settings', onclick: (e) => settingsMenu(e.currentTarget) }, '⚙'),
    h('button', { class: 'tb', onclick: showHelp }, 'HELP'),
    h('a', {
      class: 'tb icon coffee', href: COFFEE_URL, target: '_blank', rel: 'noopener', title: 'Buy me a coffee',
      html: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H16.5"/><path d="M8 3c0 1.5 1.2 1.5 1.2 3M12 3c0 1.5 1.2 1.5 1.2 3"/></svg>',
    }),
    h('a', {
      class: 'tb icon coffee', href: DISCORD_URL, target: '_blank', rel: 'noopener', title: 'Join us on Discord',
      html: '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.1.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>',
    })));

const main = h('main', { class: 'stage' });
const pageBar = mountPageBar();
app.append(topbar, pageBar.el, main);
rack.mountRack(main);
const leftDrawer = mountModuleDrawer(app);
const inspector = mountInspector(app);

const updateZoom = () => (zoomLabel.textContent = `${Math.round(rack.rackSettings.zoom * 100)}%`);
document.addEventListener('bonfire:zoom', updateZoom);
updateZoom();

// ---------------- store -> code -> engine ----------------
let saveT = null;
let shareSeq = 0;
function recompile({ immediate = false } = {}) {
  const patch = store.getPatch();
  compiled = compilePatch(patch);
  meta = compiled.meta;
  inspector.setCode(compiled.code, compiled.unsupported);
  engine.setCode(compiled.code, { immediate });
  // kept ready so COPY / OPEN IN STRUDEL can add it without an await (popup blockers)
  const seq = ++shareSeq;
  shareUrl(patch).then((url) => seq === shareSeq && inspector.setShareLink(url)).catch(() => {});
  rack.markReachable(compiled.reachable);
  const out = patch.modules.find((m) => m.type === 'output');
  engine.setMaster(out ? out.params.volume : 0, out ? out.params.mute : false);
  if (document.activeElement !== nameInput) nameInput.value = patch.name ?? '';
  refreshStatus();
  saveSoon();
}
function saveSoon() {
  clearTimeout(saveT);
  saveT = setTimeout(() => saveLocal(store.getPatch()), 400);
}

let engineState = { playing: false, loading: true, error: null };
function refreshStatus() {
  inspector.setStatus({ ...engineState, compileErrors: compiled?.errors ?? [] });
  playBtn.classList.toggle('on', engineState.playing);
  playBtn.innerHTML = engineState.playing ? '<span>■</span> STOP' : '<span>▶</span> PLAY';
}
engine.onEngine((s) => {
  engineState = s;
  refreshStatus();
  if (!s.playing && recorder.isRecording() && !recBusy) toggleRecord(); // STOP also ends the take
});

store.subscribe((kind, detail) => {
  if (kind === 'layout') return; // phone-only arrangement, nothing on the rack changes
  if (kind !== 'params') pageBar.render(); // not per knob move: it would kill a tab being renamed
  if (kind === 'page' || kind === 'pages') {
    // pages are a view: switching / adding / renaming never changes the code
    rack.showPage();
    if (kind === 'pages') saveSoon();
    return;
  }
  if (kind === 'reset' && detail?.load) engine.fridgeReset(); // a loaded patch starts unfrozen
  if (kind === 'params') {
    if (detail?.id) rack.updateParam(detail.id, detail.key);
    if (!store.isLiveParam(detail?.id, detail?.key)) recompile();
  } else if (kind === 'structure') {
    rack.sync();
    recompile({ immediate: true });
  } else {
    rack.rebuild();
    rack.showPage(); // a load / undo may have changed the pages
    for (const url of store.getPatch().samplePacks ?? []) loadPack(url);
    recompile({ immediate: true });
  }
  markMidi();
  rack.markHotkeys();
});

// ---------------- animation loop (playheads, LEDs, scope) ----------------
function frame() {
  rack.tick(engine.now(), meta);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------------- menus ----------------
async function loadDemo(id, { autoplay = true } = {}) {
  try {
    store.loadPatch(await fetchDemo(id));
    toast(`Demo loaded: ${store.getPatch().name}`);
    if (autoplay) await engine.play();
  } catch (e) {
    toast(e.message, 'warn');
  }
}

function patchMenu(anchor) {
  menu(anchor, [
    { label: 'New empty rack', action: () => store.loadPatch(store.emptyPatch()) },
    '-',
    { label: 'Open patch file…', action: async () => {
      try {
        store.loadPatch(await pickPatchFile());
      } catch (e) {
        toast(`Could not open that file: ${e.message}`, 'warn');
      }
    } },
    { label: 'Save patch file', hint: '.bonfire.json', action: () => downloadPatch(store.getPatch()) },
    { label: 'Export stems…', hint: '.zip of WAVs', action: showStemExport },
    { label: 'Copy share link', action: async () => {
      const url = await shareUrl(store.getPatch());
      history.replaceState(null, '', url);
      try {
        await navigator.clipboard.writeText(url);
        toast('Share link copied — the whole patch is inside the URL');
      } catch {
        toast('Link is in the address bar', '');
      }
    } },
  ]);
}

let demoIndex = [];
async function demoMenu(anchor) {
  if (!demoIndex.length) demoIndex = await fetchDemoIndex();
  menu(anchor, [
    { label: 'Random Patch ▸', hint: 'roll one', action: () => randomMenu(anchor) },
    '-',
    ...demoIndex.map((d) => ({ label: d.name, action: () => loadDemo(d.id) })),
    '-',
    { label: 'More on BonfirePLAYER', action: () => window.open('https://mehesz.net/bonfireplayer/', '_blank') },
  ]);
}

// Second page of the DEMOS menu (menus have no submenus): pick a genre, get a fresh roll.
function randomMenu(anchor) {
  menu(anchor, [
    { label: '◂ Back to demos', action: () => demoMenu(anchor) },
    '-',
    ...RANDOM_GENRES.map((g) => ({ label: g.id === 'random' ? `🎲 ${g.label}` : g.label, action: () => loadRandom(g.id) })),
  ]);
}

async function loadRandom(genre) {
  try {
    const { patch, summary } = randomPatch(genre);
    store.loadPatch(patch);
    toast(`${patch.name}: ${summary}`);
    await engine.play();
  } catch (e) {
    toast(e.message, 'warn');
  }
}

let skinIndex = [];
async function skinMenu(anchor) {
  if (!skinIndex.length) skinIndex = await fetchSkinIndex();
  const cur = currentSkin()?.id;
  menu(anchor, [
    ...skinIndex.map((s) => ({ label: s.name, hint: s.tagline, active: s.id === cur, action: () => useSkin(s.id).then(() => rack.drawCables()) })),
    '-',
    { label: 'Load skin from URL…', action: async () => {
      const url = prompt('URL of a skin.json (images load relative to it):');
      if (url) await useCustomSkin(url).catch((e) => toast(e.message, 'warn'));
      rack.drawCables();
    } },
    { label: 'Load skin file…', action: () => {
      const i = h('input', { type: 'file', accept: '.json' });
      i.onchange = () => useCustomSkin(i.files[0]).then(() => rack.drawCables()).catch((e) => toast(e.message, 'warn'));
      i.click();
    } },
    { label: 'How to make a skin', action: () => window.open('skins/README.md', '_blank') },
  ]);
}

function settingsMenu(anchor) {
  const s = rack.rackSettings;
  const side = inspector.dockSide();
  menu(anchor, [
    { label: 'Code dock: bottom', active: side === 'bottom', action: () => inspector.setDock('bottom') },
    { label: 'Code dock: right', active: side === 'right', action: () => inspector.setDock('right') },
    '-',
    { label: `Cable opacity: ${Math.round(s.cableOpacity * 100)}%`, hint: 'click to cycle', action: () => {
      s.cableOpacity = s.cableOpacity <= 0.3 ? 1 : Math.round((s.cableOpacity - 0.25) * 100) / 100;
      localStorage.setItem('bonfire.rack', JSON.stringify(s));
      rack.drawCables();
    } },
    { label: `Cable snap radius: ${s.snap}px`, hint: 'click to cycle', action: () => {
      s.snap = s.snap >= 48 ? 14 : s.snap + 8;
      localStorage.setItem('bonfire.rack', JSON.stringify(s));
    } },
    { label: 'Reset zoom', action: () => rack.setZoom(1) },
    '-',
    { label: 'Version', hint: __APP_VERSION__, disabled: true, action: () => {} },
  ]);
}

function showHelp() {
  const jt = (t, label, desc) => h('li', {}, h('span', { class: `jt jt-${t}` }), h('b', {}, label), ` — ${desc}`);
  modal(h('div', { class: 'help' },
    h('h2', {}, 'How Bonfire STACK works'),
    h('p', {}, 'Every module writes a piece of Strudel code. Cables decide how the pieces join up, and the dock at the bottom shows the finished code — the exact code that is playing. Copy it or open it on strudel.cc and it runs unchanged.'),
    h('h3', {}, 'Jack colors'),
    h('ul', { class: 'jack-help' },
      jt('pattern', 'PATTERN', 'sound events: drums, voices, anything audible'),
      jt('pitch', 'PITCH', 'notes from MELODY: feed a VOICE (or play as-is)'),
      jt('rhythm', 'RHYTHM', 'structure only: plug into a VOICE / SAMPLER GATE'),
      jt('cv', 'CV', 'a slow 0–1 wave from the LFO that moves a knob for you'),
      jt('clock', 'CLOCK', 'sets how long each sequencer step lasts')),
    h('h3', {}, 'Patching'),
    h('ul', {},
      h('li', {}, 'Drag from a jack to a jack. Only matching colors light up.'),
      h('li', {}, 'Drag a cable off an input to move it; drop it in empty space to unplug. Double-click a cable to pick up its nearer end: click another jack to replug it, anywhere else to unplug. Right-click a cable to delete it.'),
      h('li', {}, 'Outputs can feed many inputs; each input takes one cable.'),
      h('li', {}, 'Drag a module by its panel to move it. Right-click a panel for settings (name, color) / duplicate / reset / delete.'),
      h('li', {}, 'PAGES (the tabs above the rack) split a big patch into parts: DRUMS, BASS, SYNTH… Every page plays all the time; a page is only what you see. + adds one, double-click a tab to rename it, right-click it to move or delete it. Drag a module onto a tab (or right-click → Move to…) to send it there: its cables stay plugged in and show as a tag naming the other page; click the tag to jump there.'),
      h('li', {}, 'Knobs & faders: drag up/down (Shift = fine), mouse wheel, or double-click to type an exact value.'),
      h('li', {}, 'Sequencer steps: right-click to cycle ×2 / ×4 rolls.'),
      h('li', {}, 'MIDI: plug in a keyboard or controller and press MIDI in the top bar. Right-click any knob → MIDI learn; right-click a MELODY or CHORDS → MIDI note entry to write its steps from the keys.'),
      h('li', {}, '● REC records a WAV from the next bar line (starting playback if needed); press it again, or STOP, to download. It records the music before OUTPUT VOLUME / MUTE.'),
      h('li', {}, 'PATCH → Export stems… records any MIXER channels you tick (the ones feeding OUTPUT come pre-ticked) as separate WAVs plus the full mix, in one live pass, all sample-aligned, and downloads them as a ZIP. Every MIXER channel gets its own reverb / delay. Everything is held in memory until the download, so it is made for loops and short pieces.')),
    h('h3', {}, 'Keys'),
    h('ul', {},
      h('li', {}, 'Space — play / stop'),
      h('li', {}, '← / → — change a ‹ value › field: click the field first (it gets a ring), then use the arrows. Esc or a click elsewhere lets go.'),
      h('li', {}, 'Ctrl+Z / Ctrl+Shift+Z — undo / redo'),
      h('li', {}, 'Delete — remove the module under the mouse · Ctrl+D — duplicate it'),
      h('li', {}, 'Ctrl+0…9 (or Shift+0…9) — put the selected module on that number key · 0…9 — jump to it (selects it and scrolls it into view; the badge on top shows its number). Again on the same module clears it.'),
      h('li', {}, 'Ctrl+wheel — zoom the rack')),
    h('p', { class: 'fine' }, 'Free software (AGPL-3.0). Sound engine: ', h('a', { href: 'https://strudel.cc', target: '_blank' }, 'Strudel'), '. ',
      h('a', { href: SOURCE_URL, target: '_blank' }, 'Source code'), '.')), { className: 'modal-help' });
}

// ---------------- splash (doubles as the audio unlock gesture) ----------------
async function showSplash({ first = false } = {}) {
  if (!demoIndex.length) demoIndex = await fetchDemoIndex().catch(() => []);
  const hasSession = !!loadLocal();
  let dlg;
  const go = async (fn) => {
    dlg.close();
    await engine.unlockAudio(); // runs inside the click = counts as the user gesture
    await fn?.();
  };
  const cards = demoIndex.map((d) => h('button', { class: 'demo-card', onclick: () => go(() => loadDemo(d.id)) },
    h('div', { class: 'demo-cover', style: { backgroundImage: `url(${d.cover})` } }),
    h('div', { class: 'demo-name' }, d.name),
    h('div', { class: 'demo-desc' }, d.description)));
  dlg = modal(h('div', { class: 'splash' },
    h('div', { class: 'splash-hero', style: { '--hero': `url(${new URL('brand/hero.jpg', document.baseURI).href})` } },
      h('img', { class: 'splash-logo', src: 'brand/logo.png', alt: 'Bonfire STACK' }),
      h('p', { class: 'splash-tag' }, 'A modular synth rack that writes Strudel code. Patch cables, turn knobs, copy the code.'),
      h('div', { class: 'splash-actions' },
        first && hasSession ? h('button', { class: 'btn big accent', onclick: () => go() }, '🔥 CONTINUE MY RACK') : null,
        h('button', { class: `btn big ${first && hasSession ? '' : 'accent'}`, onclick: () => go(() => loadDemo('first-spark')) }, '▶ LIGHT IT UP'),
        h('button', { class: 'btn big', onclick: () => go(() => store.loadPatch(store.emptyPatch())) }, 'EMPTY RACK'))),
    h('h3', { class: 'splash-sub' }, 'OR START FROM A DEMO'),
    h('div', { class: 'demo-grid' }, cards),
    h('p', { class: 'fine' }, 'Free & open source (AGPL-3.0) · sound by ', h('a', { href: 'https://strudel.cc', target: '_blank' }, 'Strudel'),
      ' · ', h('a', { href: SOURCE_URL, target: '_blank' }, 'source'))), { className: 'modal-splash', onClose: () => engine.unlockAudio() });
}

// ---------------- keyboard ----------------
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, [contenteditable]')) return;
  const mod = e.ctrlKey || e.metaKey;
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code)?.[1];
  if (digit != null && !e.altKey && (mod || e.shiftKey)) {
    // Ctrl+digit (or Shift+digit: some browsers keep Ctrl+1-9 for switching tabs) stores the selected module
    e.preventDefault();
    const id = rack.selectedModule();
    if (!id) return toast(`Click a module first, then press Ctrl+${digit} to put it on key ${digit}`);
    const now = store.setHotkey(digit, id);
    const m = store.findModule(id);
    toast(now ? `${m?.label || id} is on key ${digit}: press ${digit} to jump to it` : `Key ${digit} cleared`);
    return;
  }
  if (digit != null && !mod && !e.altKey && !e.shiftKey) {
    const id = store.getPatch().hotkeys?.[digit];
    if (id) {
      e.preventDefault();
      rack.revealModule(id);
    }
    return;
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !mod && !e.altKey && !e.shiftKey) {
    if (stepArrowField(e.key === 'ArrowLeft' ? -1 : 1)) e.preventDefault(); // else the rack scrolls, as before
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    document.activeElement?.blur?.(); // a focused button would otherwise toggle a second time
    engine.togglePlay();
  } else if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? store.redoChange() : store.undoChange();
  } else if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    store.redoChange();
  } else if (mod && e.key.toLowerCase() === 'd' && rack.hoveredModule()) {
    e.preventDefault();
    const r = store.duplicateModule(rack.hoveredModule());
    if (r.error) toast(r.error, 'warn');
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && rack.hoveredModule()) {
    e.preventDefault();
    store.removeModule(rack.hoveredModule());
  } else if (e.key === 'Escape') {
    clearArrowField();
    document.querySelectorAll('.drawer.open').forEach((d) => d.classList.remove('open'));
  }
});
window.addEventListener('resize', () => rack.drawCables());

// ---------------- boot ----------------
(async () => {
  const skinParam = new URLSearchParams(location.search).get('skin');
  await (skinParam ? useSkin(skinParam).catch(() => restoreSkin('bonfire')) : restoreSkin('bonfire'));
  const demoId = /#demo=([\w-]+)/.exec(location.hash)?.[1];
  const shared = (await patchFromHash()) ?? (demoId ? await fetchDemo(demoId).catch(() => null) : null);
  const saved = loadLocal();
  store.loadPatch(shared ?? saved ?? await fetchDemo('first-spark').catch(() => store.emptyPatch()), { record: false });
  engine.boot(); // fetch the sample maps while the splash is up
  initLocal();
  const params = new URLSearchParams(location.search);
  if (params.has('autoplay')) engine.play(); // only works where the browser allows autoplay
  if (params.has('nosplash')) return;
  if (shared) {
    const dlg = modal(h('div', { class: 'splash small' },
      h('img', { class: 'splash-logo', src: 'brand/logo.png', alt: 'Bonfire STACK' }),
      h('p', { class: 'splash-tag' }, demoId ? `Demo: “${store.getPatch().name}”` : `Someone shared a patch with you: “${store.getPatch().name}”`),
      h('button', { class: 'btn big accent', onclick: async () => { dlg.close(); await engine.play(); } }, '▶ PLAY IT')), { className: 'modal-splash' });
  } else {
    showSplash({ first: true });
  }
})();
