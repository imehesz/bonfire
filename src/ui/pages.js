// Page tabs above the rack (desktop). A page is just a view: every page plays all the time.
//   click = show it · drag sideways = reorder · double-click = rename · right-click = rename / move / delete · + = new page
//   drag a module onto a tab = move it there (rack.js)
import { addPage, currentPage, deletePage, getPages, movePage, pageModules, renamePage, setPage, shiftPage } from '../core/store.js';
import { h, menu, modal } from './dom.js';

export function mountPageBar() {
  const tabs = h('div', { class: 'page-tabs' });
  const bar = h('div', { class: 'page-bar' },
    tabs,
    h('button', { class: 'page-add', title: 'New page', onclick: () => addPage() }, '+'));

  const rename = (pg, tab) => {
    const input = h('input', { class: 'page-rename', value: pg.name, maxlength: 20, spellcheck: 'false' });
    let done = false;
    const commit = (save) => {
      if (done) return;
      done = true;
      if (save) renamePage(pg.id, input.value);
      render(); // also restores the label when nothing changed
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // Space / digits / Delete are rack shortcuts
      if (e.key === 'Enter') commit(true);
      else if (e.key === 'Escape') commit(false);
    });
    input.addEventListener('blur', () => commit(true));
    tab.replaceChildren(input);
    input.focus();
    input.select();
  };

  const confirmDelete = (pg) => {
    const n = pageModules(pg.id).length;
    if (!n) return deletePage(pg.id);
    const dlg = modal(h('div', { class: 'confirm' },
      h('p', {}, 'Delete page ', h('b', {}, `“${pg.name}”`), ` and the ${n} module${n === 1 ? '' : 's'} on it? (Undo brings them back.)`),
      h('div', { class: 'confirm-actions' },
        h('button', { class: 'btn', onclick: () => dlg.close() }, 'CANCEL'),
        h('button', { class: 'btn accent', onclick: () => { dlg.close(); deletePage(pg.id); } }, 'DELETE'))), { className: 'modal-confirm' });
  };

  // Drag a tab sideways to reorder. Under 5 px of movement it stays a plain click.
  let justDragged = false;
  const startDrag = (e, pg, tab) => {
    if (e.button !== 0 || e.target.closest('input')) return;
    const x0 = e.clientX;
    let dragging = false;
    let to = null;
    const others = () => [...tabs.querySelectorAll('.page-tab')].filter((t) => t !== tab);
    const clearMarks = () => tabs.querySelectorAll('.ins-before, .ins-after').forEach((t) => t.classList.remove('ins-before', 'ins-after'));
    const move = (ev) => {
      if (!dragging && Math.abs(ev.clientX - x0) < 5) return;
      dragging = true;
      tab.classList.add('dragging');
      tab.style.transform = `translateX(${ev.clientX - x0}px)`;
      // drop index = how many other tabs have their middle left of the pointer
      const list = others();
      to = list.filter((t) => { const r = t.getBoundingClientRect(); return r.left + r.width / 2 < ev.clientX; }).length;
      clearMarks();
      if (to < list.length) list[to].classList.add('ins-before');
      else list[list.length - 1]?.classList.add('ins-after');
    };
    const up = () => {
      tab.removeEventListener('pointermove', move);
      tab.removeEventListener('pointerup', up);
      tab.removeEventListener('pointercancel', up);
      if (!dragging) return;
      justDragged = true; // swallow the click that follows this pointerup
      setTimeout(() => (justDragged = false));
      clearMarks();
      tab.classList.remove('dragging');
      tab.style.transform = '';
      if (to != null) movePage(pg.id, to);
    };
    tab.setPointerCapture(e.pointerId);
    tab.addEventListener('pointermove', move);
    tab.addEventListener('pointerup', up);
    tab.addEventListener('pointercancel', up);
  };

  function render() {
    const pages = getPages();
    const cur = currentPage();
    tabs.replaceChildren(...pages.map((pg, i) => {
      const n = pageModules(pg.id).length;
      const tab = h('button', {
        class: `page-tab${pg.id === cur ? ' on' : ''}`,
        dataset: { page: pg.id },
        title: 'Click to show · drag sideways to reorder · double-click to rename · right-click for more · drag a module here to move it',
        onclick: () => !justDragged && setPage(pg.id),
        onpointerdown: (e) => startDrag(e, pg, tab),
        ondblclick: () => rename(pg, tab),
        oncontextmenu: (e) => {
          e.preventDefault();
          menu(tab, [
            { label: 'Rename…', action: () => rename(pg, tab) },
            { label: 'Move tab left', disabled: i === 0, action: () => shiftPage(pg.id, -1) },
            { label: 'Move tab right', disabled: i === pages.length - 1, action: () => shiftPage(pg.id, 1) },
            '-',
            { label: 'Delete page', hint: n ? `${n} modules` : 'empty', disabled: pages.length < 2, action: () => confirmDelete(pg) },
          ]);
        },
      }, h('span', { class: 'page-name' }, pg.name), h('span', { class: 'page-count' }, String(n)));
      return tab;
    }));
  }

  render();
  return { el: bar, render };
}
