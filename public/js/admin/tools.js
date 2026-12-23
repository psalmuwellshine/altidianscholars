/* Admin table tools: a "•••" menu for rows with more than two actions, hold-to-select with bulk actions,
   Undo after a delete, and "Export selected". It works on the page as drawn, so every table gets it.
   Holding text still selects text as usual; holding empty space in a row selects the row. */
import { html, raw, icon, api, toast, dialog, confirmBox } from '../core/ui.js';

export const HOLD_MS = 800; // how long a row is held before it is selected
const MOVE_OK = 10; // pixels a finger may wander and still count as a hold

// Which data-action prefix in a row says what kind of thing the row is.
const KIND_OF = [[/^stu-/, 'students'], [/^mat-/, 'materials'], [/^qz-/, 'quizzes'], [/^ev-/, 'events'], [/^tt-/, 'timetable'], [/^rp-/, 'reports'], [/^board-/, 'board'], [/^sched-/, 'schedule']];
const WORD = { students: ['student', 'students'], materials: ['resource', 'resources'], quizzes: ['quiz', 'quizzes'], events: ['event', 'events'], timetable: ['timetable entry', 'timetable entries'], reports: ['report', 'reports'], board: ['leaderboard entry', 'leaderboard entries'], schedule: ['scheduled post', 'scheduled posts'] };
const PERM = { students: 'students', materials: 'content', quizzes: 'content', events: 'notices', timetable: 'notices', reports: 'moderation', board: 'moderation', schedule: 'notices' };
const CONTENT_OPS = [['hide', 'Hide from students'], ['show', 'Show to students'], ['courses', 'Set courses…'], ['paid', 'Mark as paid…', { master: true }], ['free', 'Mark as free', { master: true }], ['delete', 'Delete', { danger: true }]];
const OPS = {
  students: [['disable', 'Disable accounts'], ['enable', 'Enable accounts'], ['mute', 'Mute in chat', { perm: 'moderation' }], ['unmute', 'Unmute in chat', { perm: 'moderation' }], ['delete', 'Delete accounts', { master: true, danger: true }]],
  materials: CONTENT_OPS, quizzes: CONTENT_OPS,
  events: [['delete', 'Delete', { danger: true }]], timetable: [['delete', 'Delete', { danger: true }]], reports: [['delete', 'Delete', { danger: true }]],
  board: [['delete', 'Remove from the board', { danger: true }]], schedule: [['delete', 'Cancel scheduled posts', { danger: true }]],
};

let ctx = null; // { A, isMaster, canDo, renderView }
const sel = { table: null, kind: '', ids: new Set() };
let bar = null; let menu = null; let suppressUntil = 0;

const rowKind = (tr) => { for (const b of tr.querySelectorAll('[data-action][data-id]')) { for (const [re, k] of KIND_OF) if (re.test(b.dataset.action)) return { kind: k, id: b.dataset.id }; } return null; };
const rowCells = (tr) => [...tr.cells].filter((c) => !c.classList.contains('sel-cell'));
const rowName = (tr) => { const c = rowCells(tr)[0]; return c ? c.innerText.replace(/\s+/g, ' ').trim().slice(0, 60) : ''; };
const plural = (kind, n) => WORD[kind][n === 1 ? 0 : 1];

/* ---------- 1. a "•••" menu for any row with more than two actions ---------- */
function enhanceActions(scope) {
  scope.querySelectorAll('td > .actions').forEach((div) => {
    if (div.dataset.menu) return;
    const btns = [...div.children].filter((x) => x.matches('button, a'));
    if (btns.length <= 2) return;
    const src = document.createElement('div'); src.className = 'stu-menu-src'; src.hidden = true;
    const items = btns.map((b) => {
      const c = b.cloneNode(true); const label = (c.textContent || '').trim() || String(c.getAttribute('aria-label') || c.getAttribute('title') || '').split(' ')[0];
      c.className = ''; c.removeAttribute('aria-label'); c.removeAttribute('title');
      if (!(c.textContent || '').trim() && label) c.appendChild(document.createTextNode(' ' + label));
      if (/(^|-)del$/.test(c.dataset.action || '') || /^delete/i.test(label)) c.className = 'danger';
      return c;
    });
    items.sort((a, b) => (a.className === 'danger') - (b.className === 'danger')).forEach((c) => src.appendChild(c));
    div.dataset.menu = '1'; div.innerHTML = '';
    const t = document.createElement('button'); t.type = 'button'; t.className = 'btn ghost small icon'; t.dataset.action = 'stu-menu'; t.setAttribute('aria-haspopup', 'true'); t.setAttribute('aria-label', 'Actions'); t.innerHTML = icon('more', 18).s;
    div.append(t, src); div.parentElement.classList.add('stu-act');
  });
}

/* ---------- 2. tables that can be selected ---------- */
function scanTables(scope) {
  scope.querySelectorAll('.tbl-wrap > table').forEach((table) => {
    const wrap = table.parentElement;
    if (!table.dataset.bulk) {
      const first = [...table.tBodies].flatMap((b) => [...b.rows]).map(rowKind).find(Boolean);
      if (!first) return;
      table.dataset.bulk = first.kind;
    }
    if (!wrap.previousElementSibling || !wrap.previousElementSibling.classList.contains('sel-head')) {
      const h = document.createElement('div'); h.className = 'sel-head';
      h.innerHTML = '<button class="btn ghost small" type="button" data-tool="sel-start">' + icon('check', 15).s + ' Select</button><span class="tiny muted sel-hint">Tip: hold a row to select it.</span>';
      wrap.parentNode.insertBefore(h, wrap);
    }
    if (table.classList.contains('sel-mode')) addChecks(table);
  });
  if (sel.table && !sel.table.isConnected) stopSelecting();
}
function addChecks(table) {
  const head = table.tHead && table.tHead.rows[0];
  if (head && !head.querySelector('.sel-cell')) { const th = document.createElement('th'); th.className = 'sel-cell'; th.innerHTML = '<input type="checkbox" data-tool="sel-page" aria-label="Select all shown">'; head.insertBefore(th, head.firstChild); }
  [...table.tBodies].forEach((b) => [...b.rows].forEach((tr) => {
    const rk = rowKind(tr); if (!rk || tr.querySelector('.sel-cell')) return;
    const td = document.createElement('td'); td.className = 'sel-cell'; td.innerHTML = '<input type="checkbox" data-tool="sel-row" aria-label="Select this row">'; tr.insertBefore(td, tr.firstChild);
    tr.dataset.selId = rk.id; if (sel.ids.has(rk.id)) { tr.classList.add('sel'); td.firstChild.checked = true; }
  }));
}
function startSelecting(table) {
  if (sel.table && sel.table !== table) stopSelecting();
  sel.table = table; sel.kind = table.dataset.bulk; table.classList.add('sel-mode'); document.body.classList.add('sel-on'); addChecks(table); paintBar();
}
function stopSelecting() {
  if (sel.table) { sel.table.classList.remove('sel-mode'); sel.table.querySelectorAll('.sel-cell').forEach((c) => c.remove()); sel.table.querySelectorAll('tr.sel').forEach((r) => r.classList.remove('sel')); }
  sel.table = null; sel.kind = ''; sel.ids = new Set(); document.body.classList.remove('sel-on'); closeMenu(); if (bar) { bar.remove(); bar = null; }
}
function toggleRow(tr, on) {
  const rk = rowKind(tr); if (!rk) return;
  const want = on === undefined ? !sel.ids.has(rk.id) : on;
  if (want) sel.ids.add(rk.id); else sel.ids.delete(rk.id);
  tr.classList.toggle('sel', want); const cb = tr.querySelector('.sel-cell input'); if (cb) cb.checked = want;
  paintBar();
}
const shownRows = () => (sel.table ? [...sel.table.tBodies].flatMap((b) => [...b.rows]).filter((r) => r.dataset.selId && r.offsetParent !== null) : []);

/* ---------- 3. the bar at the bottom ---------- */
function paintBar() {
  if (!sel.table) return;
  if (!bar) { bar = document.createElement('div'); bar.className = 'bulk-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Actions for the selected rows'); document.body.appendChild(bar); }
  const n = sel.ids.size; const canCsv = !(sel.kind === 'students' && !ctx.isMaster());
  bar.innerHTML = `<button class="btn ghost small icon" type="button" data-tool="sel-done" aria-label="Stop selecting">${icon('x', 16).s}</button>
    <b class="bulk-n">${n} selected</b>
    <button class="btn ghost small" type="button" data-tool="sel-all">All shown</button>
    ${canCsv ? '<button class="btn ghost small" type="button" data-tool="sel-csv" ' + (n ? '' : 'disabled') + '>Export</button>' : ''}
    <button class="btn primary small" type="button" data-tool="sel-ops" ${n ? '' : 'disabled'}>Actions ${icon('arrow', 14).s}</button>`;
}
function closeMenu() { if (menu) { menu.remove(); menu = null; } }
function allowedOps() {
  return (OPS[sel.kind] || []).filter(([id, , o]) => {
    const op = o || {};
    if (op.master && !ctx.isMaster()) return false;
    return ctx.canDo(op.perm || PERM[sel.kind]);
  });
}
function openOps(btn) {
  if (menu) return closeMenu();
  menu = document.createElement('div'); menu.className = 'stu-menu bulk-menu'; menu.setAttribute('role', 'menu');
  const ops = allowedOps().slice().sort((a, b) => !!(a[2] || {}).danger - !!(b[2] || {}).danger);
  if (!ops.length) { toast('You do not have a bulk action for these.', 'bad'); menu = null; return; }
  menu.innerHTML = ops.map(([id, label, o]) => `<button type="button" data-tool="sel-op" data-op="${id}" class="${(o || {}).danger ? 'danger' : ''}">${label}</button>`).join('');
  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect(); const h = menu.offsetHeight; const w = menu.offsetWidth;
  menu.style.top = Math.max(8, r.top - h - 8) + 'px'; menu.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
}

/* ---------- 4. running a bulk action ---------- */
const labelOf = (op) => (OPS[sel.kind].find((o) => o[0] === op) || [op, op])[1].replace('…', '');
async function runOp(op) {
  closeMenu();
  const kind = sel.kind; const ids = [...sel.ids]; if (!ids.length) return;
  const rows = ids.map((id) => sel.table.querySelector(`tr[data-sel-id="${id}"]`)).filter(Boolean);
  const names = rows.slice(0, 5).map((r) => rowName(r)).join(', ') + (ids.length > 5 ? ' and ' + (ids.length - 5) + ' more' : '') + '.';
  let value = '';
  if (op === 'courses') { value = await pickCourses(); if (!value) return; }
  if (op === 'paid') { value = await askPrice(); if (!value) return; }
  const danger = op === 'delete' || op === 'disable';
  const typed = op === 'delete' && (kind === 'students' || ids.length > 10) ? 'DELETE' : undefined;
  const soft = op === 'delete' && ['materials', 'quizzes', 'events', 'timetable'].includes(kind);
  const text = (soft ? 'They go to the recycle bin for 30 days, so you can put them back. ' : op === 'delete' ? 'This cannot be undone. ' : '') + names;
  const ok = await confirmBox({ title: `${labelOf(op)}: ${ids.length} ${plural(kind, ids.length)}?`, text, yes: op === 'delete' ? 'Delete' : 'Yes, do it', danger, typed });
  if (!ok) return;
  let r;
  try { r = await api('POST', '/api/admin/bulk', { kind, action: op, ids, value }); } catch (e) { toast(e.message, 'bad'); return; }
  stopSelecting();
  const why = [...new Set(r.results.filter((x) => !x.ok).map((x) => x.error))].join(' ');
  if (r.failed) toast(`${r.done} done. ${r.failed} could not be changed. ${why}`, 'bad');
  else if (!r.trash.length) toast(`Done for ${r.done} ${plural(kind, r.done)}.`);
  if (r.trash.length) undoToast(`Deleted ${r.trash.length} ${plural(kind, r.trash.length)}.`, r.trash);
  ctx.renderView();
}
function pickCourses() {
  return new Promise((resolve) => {
    let done = false;
    const { box, close } = dialog(html`<h3>Set courses</h3><p class="muted small">One item can serve many courses. Choose what to do with the ticked ones.</p>
      <div class="msg alert bad" hidden role="alert"></div>
      <div class="field"><label class="check small"><input type="radio" name="mode" value="add" checked> Add these courses to each item</label>
        <label class="check small"><input type="radio" name="mode" value="remove"> Remove these courses from each item</label>
        <label class="check small"><input type="radio" name="mode" value="set"> Replace each item's courses with these</label></div>
      <div>${ctx.coursePicker([])}</div>
      <div class="row end gap" style="margin-top:12px"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" data-go type="button">Continue</button></div>`, { onClose: () => { if (!done) resolve(null); } });
    ctx.wirePicker(box);
    box.querySelector('[data-go]').onclick = () => {
      const codes = ctx.pickedCodes(box); if (!codes.length) return toast('Tick at least one course.', 'bad');
      done = true; const mode = box.querySelector('input[name=mode]:checked').value; close(); resolve({ mode, codes });
    };
  });
}
function askPrice() {
  return new Promise((resolve) => {
    let done = false;
    const { box, close } = dialog(html`<h3>Price for each</h3><p class="muted small">Whole naira. Every chosen item gets this price.</p><label class="field"><span>Price (₦)</span><input data-price type="number" min="1" step="1" inputmode="numeric" autofocus></label>
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" data-go type="button">Continue</button></div>`, { onClose: () => { if (!done) resolve(''); } });
    box.querySelector('[data-go]').onclick = () => { const v = Math.round(Number(box.querySelector('[data-price]').value)); if (!(v > 0)) return toast('Type a price in naira.', 'bad'); done = true; close(); resolve(v); };
  });
}

/* ---------- 5. Undo ---------- */
export function undoToast(text, trashIds) {
  let box = document.querySelector('.toasts');
  if (!box) { toast(text); box = document.querySelector('.toasts'); if (!box) return; box.lastChild && box.lastChild.remove(); }
  const t = document.createElement('div'); t.className = 'toast ok undo';
  const s = document.createElement('span'); s.textContent = text; const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Undo';
  t.append(s, b); box.appendChild(t);
  const gone = () => { t.classList.add('out'); setTimeout(() => t.remove(), 300); };
  const timer = setTimeout(gone, 10000);
  b.onclick = async () => {
    clearTimeout(timer); b.disabled = true; let back = 0;
    for (const id of trashIds) { try { await api('POST', '/api/admin/trash/' + id + '/restore'); back++; } catch (e) { /* maybe already restored */ } }
    gone(); toast(back ? 'Put back.' : 'Could not put it back.', back ? 'ok' : 'bad'); ctx.renderView();
  };
}
function watchDeletes() { // every single delete of a resource, quiz, event or timetable entry gets an Undo, without changing each button
  const orig = window.fetch.bind(window);
  window.fetch = async (...a) => {
    const res = await orig(...a);
    try {
      const url = typeof a[0] === 'string' ? a[0] : (a[0] && a[0].url) || ''; const method = String((a[1] && a[1].method) || (a[0] && a[0].method) || 'GET').toUpperCase();
      if (method === 'DELETE' && res.ok && /\/api\/admin\/(materials|quizzes|events|timetable)\/[^/?]+$/.test(url)) res.clone().json().then((j) => { if (j && j.trashId) undoToast('Moved to the recycle bin.', [j.trashId]); }).catch(() => {});
    } catch (e) { /* never block a request */ }
    return res;
  };
}

/* ---------- 6. export the selected rows ---------- */
function exportCsv() {
  const rows = shownRows().filter((r) => sel.ids.has(r.dataset.selId)); if (!rows.length) return;
  const heads = [...sel.table.tHead.rows[0].cells].filter((c) => !c.classList.contains('sel-cell'));
  const keep = heads.map((c, i) => (c.innerText.trim() ? i : -1)).filter((i) => i >= 0); // the empty last column holds the buttons
  const q = (v) => '"' + String(v).replace(/"/g, '""').replace(/\s+/g, ' ').trim() + '"';
  const lines = [keep.map((i) => q(heads[i].innerText)).join(',')].concat(rows.map((r) => { const c = rowCells(r); return keep.map((i) => q(c[i] ? c[i].innerText : '')).join(','); }));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = 'altidian-' + sel.kind + '-selected.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast('Saved ' + rows.length + ' row' + (rows.length === 1 ? '' : 's') + ' as a spreadsheet file.');
}

/* ---------- 7. holding a row ---------- */
// Is this point on a piece of text? Then the phone's normal text selection should win. Empty space in the row selects the row.
function onText(x, y) {
  let node = null;
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); node = p && p.offsetNode; }
  else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); node = r && r.startContainer; }
  if (!node || node.nodeType !== 3 || !node.nodeValue.trim()) return false;
  const range = document.createRange(); range.selectNodeContents(node);
  return [...range.getClientRects()].some((b) => x >= b.left - 4 && x <= b.right + 4 && y >= b.top - 4 && y <= b.bottom + 4);
}
function initHold() {
  let timer = 0; let start = null; let row = null;
  const cancel = () => { clearTimeout(timer); timer = 0; row = null; };
  document.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    const tr = e.target.closest && e.target.closest('tbody tr'); const table = tr && tr.closest('table');
    if (!table || !table.dataset.bulk || !tr.querySelector('[data-action][data-id]') && !tr.dataset.selId) return;
    if (e.target.closest('a, button, input, select, textarea, label, .stu-menu')) return;
    if (onText(e.clientX, e.clientY)) return; // a hold on text keeps its normal behaviour: select, copy, paste
    start = { x: e.clientX, y: e.clientY }; row = tr; clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0; if (!row || !row.isConnected) return;
      suppressUntil = Date.now() + 700; if (navigator.vibrate) { try { navigator.vibrate(25); } catch (er) { /* ignore */ } }
      const t = row.closest('table'); if (sel.table !== t) startSelecting(t); toggleRow(row, true);
      const s = window.getSelection && window.getSelection(); if (s && s.removeAllRanges) s.removeAllRanges();
    }, HOLD_MS);
  }, true);
  document.addEventListener('pointermove', (e) => { if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_OK) cancel(); }, true);
  ['pointerup', 'pointercancel', 'scroll'].forEach((ev) => document.addEventListener(ev, cancel, true));
  document.addEventListener('contextmenu', (e) => { if (Date.now() < suppressUntil && e.target.closest && e.target.closest('tbody tr')) e.preventDefault(); }, true);
}

/* ---------- clicks ---------- */
function initClicks() {
  document.addEventListener('click', (e) => {
    if (Date.now() < suppressUntil) { if (e.target.closest && e.target.closest('tbody tr')) { e.preventDefault(); e.stopPropagation(); } return; }
    const tool = e.target.closest && e.target.closest('[data-tool]');
    if (menu && !(tool && tool.dataset.tool === 'sel-ops') && !e.target.closest('.bulk-menu')) closeMenu();
    if (tool) {
      const t = tool.dataset.tool;
      if (t === 'sel-start') { const table = tool.closest('.sel-head').nextElementSibling.querySelector('table'); if (sel.table === table) stopSelecting(); else startSelecting(table); }
      else if (t === 'sel-done') stopSelecting();
      else if (t === 'sel-all') { const rows = shownRows(); const all = rows.every((r) => sel.ids.has(r.dataset.selId)); rows.forEach((r) => toggleRow(r, !all)); }
      else if (t === 'sel-csv') exportCsv();
      else if (t === 'sel-ops') openOps(tool);
      else if (t === 'sel-op') runOp(tool.dataset.op);
      else if (t === 'sel-row') toggleRow(tool.closest('tr'));
      else if (t === 'sel-page') { const rows = shownRows(); rows.forEach((r) => toggleRow(r, tool.checked)); }
      return;
    }
    // while selecting, a tap on a row (not on a button or link) adds or removes it
    if (sel.table) {
      const tr = e.target.closest && e.target.closest('tbody tr');
      if (tr && sel.table.contains(tr) && !e.target.closest('a, button, input, select, textarea, label, .stu-menu')) toggleRow(tr);
    }
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (menu) closeMenu(); else if (sel.table) stopSelecting(); } });
  window.addEventListener('hashchange', () => { if (sel.table) stopSelecting(); });
}

export function initTools(context) {
  ctx = context;
  const root = document.getElementById('root');
  let raf = 0;
  const run = () => { raf = 0; enhanceActions(root); scanTables(root); };
  new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(run); }).observe(root, { childList: true, subtree: true });
  initHold(); initClicks(); watchDeletes(); run();
}
