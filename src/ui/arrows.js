// ‹ value › fields on the keyboard: click one and it is picked (ring around the value), then
// LEFT / RIGHT step it, exactly as if its own arrows were clicked. Works for every field built
// as .sel-body with two .sel-arrow buttons, custom widgets included.
import { closePopover } from './dom.js';

// Remembered as module id + which field of that module: undo and patch loads rebuild faceplates.
let picked = null;

const fieldsOf = (modEl) => [...modEl.querySelectorAll('.sel-body')].filter((f) => f.querySelector('.sel-arrow'));

function pickedField() {
  if (!picked) return null;
  // the help dialog shows a look-only faceplate with the same id: not that one
  const modEl = [...document.querySelectorAll('.module')].find((m) => m.dataset.id === picked.id && !m.closest('.modal'));
  return (modEl && fieldsOf(modEl)[picked.i]) ?? null;
}

// Put the ring where it belongs (also called by the rack after it rebuilds faceplates).
export function markArrowField() {
  const field = pickedField();
  document.querySelectorAll('.sel-body.picked').forEach((f) => f !== field && f.classList.remove('picked'));
  field?.classList.add('picked');
}

export function clearArrowField() {
  picked = null;
  markArrowField();
}

// LEFT / RIGHT -> true when a field took the key.
export function stepArrowField(dir) {
  const field = pickedField();
  // not while it is out of sight: another page, a collapsed row, the other FACE of its module
  if (!field?.getClientRects().length || document.querySelector('.modal-back')) return false;
  closePopover(); // an open list would keep showing the old value
  const arrows = field.querySelectorAll('.sel-arrow');
  arrows[dir < 0 ? 0 : arrows.length - 1].click();
  return true;
}

// Capture phase: the fields' own buttons stop pointerdown from bubbling.
document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('.popover, .topbar, .modal-back')) return; // these keep the pick
  const field = e.target.closest('.sel-body');
  const modEl = field?.closest('.module');
  const i = modEl ? fieldsOf(modEl).indexOf(field) : -1;
  picked = i < 0 ? null : { id: modEl.dataset.id, i };
  markArrowField();
}, true);
