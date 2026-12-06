// AUTOMATION motion recording. REC arms a lane: its CV switches to the live HAND knob
// (autoLive / bfAuto, read by ref() in the code) so the move is heard as it is made, with no
// recompiles. The take starts at the first HAND move and runs exactly one LENGTH, averaged into
// the lane's 16-per-bar points; then the curve is baked back into plain Strudel code.
// Runs its own frame loop (not the widget tick) so it keeps going when the module is off screen.
import { checkpoint, findModule, setParam } from '../core/store.js';
import { now } from '../core/engine.js';
import { AUTO_STEPS, autoCurve, autoLive, autoValueAt } from '../modules/automation.js';

const takes = new Map(); // id -> { state: 'armed' | 'rec', hand0, start, len, sum, cnt, last }
let raf = 0;

// Re-emit the points unchanged: the store's 'params' event recompiles, and compile reads
// autoLive to choose the live ref or the baked curve.
const recompileLane = (id) => {
  const m = findModule(id);
  if (m) setParam(id, 'points', m.params.points, { record: false });
};

export function recState(id) {
  const t = takes.get(id);
  if (!t) return null;
  const c = now();
  const done = t.state === 'rec' && c != null ? Math.min(t.len, c - t.start) : 0;
  return { state: t.state, done, len: t.len, playing: c != null };
}

export function recToggle(id) {
  if (takes.has(id)) return finish(id);
  const m = findModule(id);
  if (!m) return;
  const p = m.params;
  const len = p.length || 4;
  // HAND starts where the curve is right now, so arming doesn't jump the sound
  const c = now();
  const start = c == null ? p.hand : autoValueAt(p, (c % len) / len);
  const hand0 = Math.round(start * 1000) / 1000;
  setParam(id, 'hand', hand0, { record: false });
  autoLive[id] = hand0;
  const n = AUTO_STEPS * len;
  takes.set(id, { state: 'armed', hand0, start: 0, len, sum: new Float64Array(n), cnt: new Uint32Array(n), last: -1 });
  recompileLane(id);
  if (!raf) raf = requestAnimationFrame(loop);
}

// Set HAND from the screen (dragging on the lane while REC is armed).
export function recHand(id, v) {
  if (!takes.has(id)) return;
  setParam(id, 'hand', Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000, { record: false });
}

function loop() {
  raf = 0;
  const c = now();
  for (const [id, t] of takes) {
    const m = findModule(id);
    if (!m || m.type !== 'auto') {
      takes.delete(id);
      delete autoLive[id];
      continue;
    }
    const hand = m.params.hand;
    autoLive[id] = hand;
    if (t.state === 'armed') {
      if (c == null || hand === t.hand0) continue; // waiting for PLAY and the first move
      t.state = 'rec';
      t.start = c;
    }
    if (c == null) { // STOP ends the take, keeping what was recorded
      finish(id);
      continue;
    }
    if (c - t.start >= t.len) {
      finish(id);
      continue;
    }
    const n = t.sum.length;
    const k = Math.floor((((c % t.len) + t.len) % t.len) / t.len * n) % n;
    // back round to the step the take began in: the lap is done (don't average the
    // end of the move into the start of it)
    if (t.k0 == null) t.k0 = k;
    else if (k !== t.k0) t.left = true;
    else if (t.left) {
      finish(id);
      continue;
    }
    // fill any steps a slow frame skipped over with the current value
    if (t.last >= 0) for (let j = (t.last + 1) % n; j !== k; j = (j + 1) % n) if (!t.cnt[j]) { t.sum[j] = hand; t.cnt[j] = 1; }
    t.sum[k] += hand;
    t.cnt[k]++;
    t.last = k;
  }
  if (takes.size) raf = requestAnimationFrame(loop);
}

function finish(id) {
  const t = takes.get(id);
  takes.delete(id);
  delete autoLive[id];
  const m = findModule(id);
  if (!m) return;
  if (!t || !t.cnt.some(Boolean)) return recompileLane(id); // never moved: curve unchanged
  const pts = autoCurve({ ...m.params, length: t.len }).slice(); // the take's LENGTH, even if the knob moved mid-take
  if (m.params.length !== t.len) setParam(id, 'length', t.len, { record: false });
  for (let i = 0; i < pts.length; i++) if (t.cnt[i]) pts[i] = Math.round((t.sum[i] / t.cnt[i]) * 100) / 100;
  checkpoint();
  setParam(id, 'points', pts, { record: false });
}
