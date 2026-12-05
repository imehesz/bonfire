// Load meter: how hard the browser is working while a patch plays. Desktop topbar only.
//   UI     worst main-thread stall of the last 2 s (ms). Strudel's scheduler runs on this thread
//          and plans 0.1 s ahead, so stalls past ~50 ms start making notes late.
//   VOICES notes sounding right now (estimated from note length + release; superdough caps at 128).
//   LATE   notes that reached the audio engine after their own start time in the last 10 s:
//          superdough drops those, so this counts the gaps you hear.
//   AUDIO  audio-thread load (only where the browser offers AudioContext.renderCapacity).
//   GLITCH audio dropouts in the last 10 s (only where the browser offers AudioContext.playoutStats).
//   CPU    whole-computer CPU pressure (only where the browser offers the Compute Pressure API).
// noteOut() is called by the engine for every note; nothing is recorded and no timers run until
// the engine calls startMeter() (first PLAY / audition).
import { getAudioContext } from '@strudel/webaudio';

const LAG_EVERY = 50; // ms between main-thread probes
const LAG_WINDOW = 2000; // ms the UI figure looks back
const LATE_WINDOW = 10000; // ms LATE / GLITCH look back

const lags = []; // [performance.now(), stall ms]
const lates = []; // performance.now() of each late note
const glitches = []; // [performance.now(), dropouts]
let voiceEnds = []; // AudioContext time each sounding note ends
let audioLoad = null; // 0..1 or null = not available
let cpuState = null; // 'nominal' | 'fair' | 'serious' | 'critical' | null
let lastFallback = null;
let started = false;

export function noteOut(t, duration, value) {
  if (!started || !Number.isFinite(t)) return;
  const now = getAudioContext().currentTime;
  if (t < now) lates.push(performance.now());
  const len = Number.isFinite(duration) ? duration : 0.25;
  const rel = Number(value?.release);
  voiceEnds.push(t + len + (Number.isFinite(rel) ? rel : 0.05));
}

const trim = (list, keep, at = (x) => x) => {
  const cut = performance.now() - keep;
  while (list.length && at(list[0]) < cut) list.shift();
};

function probeLag() {
  const due = performance.now() + LAG_EVERY;
  setTimeout(() => {
    // background tabs throttle timers to ~1 s: that isn't the patch's fault, don't count it
    if (!document.hidden) lags.push([performance.now(), Math.max(0, performance.now() - due)]);
    probeLag();
  }, LAG_EVERY);
}

function watchAudio(ctx) {
  try {
    const rc = ctx.renderCapacity;
    if (rc?.start) {
      rc.addEventListener('update', (e) => (audioLoad = Number.isFinite(e.averageLoad) ? e.averageLoad : null));
      rc.start({ updateInterval: 1 });
    }
  } catch { /* not offered */ }
}

async function watchCpu() {
  try {
    if (!('PressureObserver' in window)) return;
    const obs = new window.PressureObserver((recs) => (cpuState = recs.at(-1)?.state ?? cpuState));
    await obs.observe('cpu', { sampleInterval: 1000 });
  } catch { /* not offered / not allowed */ }
}

function pollGlitches(ctx) {
  const n = ctx.playoutStats?.fallbackFramesEvents;
  if (!Number.isFinite(n)) return null;
  if (lastFallback != null && n > lastFallback) glitches.push([performance.now(), n - lastFallback]);
  lastFallback = n;
  trim(glitches, LATE_WINDOW, (g) => g[0]);
  return glitches.reduce((s, g) => s + g[1], 0);
}

// Clears the LATE / GLITCH history (a fresh PLAY starts clean).
export function resetMeter() {
  lates.length = 0;
  glitches.length = 0;
  voiceEnds = [];
}

// Current figures. null = not measurable in this browser.
export function readMeter() {
  trim(lags, LAG_WINDOW, (l) => l[0]);
  trim(lates, LATE_WINDOW);
  let ctx = null;
  // never touch the AudioContext before startMeter (that would create one outside a user gesture)
  if (started) {
    try {
      ctx = getAudioContext();
    } catch { /* no audio yet */ }
  }
  const now = ctx?.currentTime ?? 0;
  voiceEnds = voiceEnds.filter((end) => end > now);
  return {
    ui: lags.reduce((m, l) => Math.max(m, l[1]), 0),
    voices: voiceEnds.length,
    late: lates.length,
    audio: audioLoad,
    glitch: ctx ? pollGlitches(ctx) : null,
    cpu: cpuState,
  };
}

// Starts the probes (once). The engine calls it after the AudioContext is unlocked.
export function startMeter() {
  if (started) return;
  started = true;
  probeLag();
  watchCpu();
  try {
    watchAudio(getAudioContext());
  } catch { /* no audio yet */ }
}
