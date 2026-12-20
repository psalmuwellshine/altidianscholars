/* Pieces used by more than one student page. */
import { isSaved, canSave } from '../core/offline.js';
import { embedOf } from '../core/video.js';
import { reportButton } from './report.js';
import { markBtn } from './more.js';
import { fileBtn } from './viewer.js';
import { wmStyle } from '../core/watermark.js';
import { html, raw, icon, esc, kindLabel, kindIcon, eventDate, todayKey, pct, initial, avatar } from '../core/ui.js';

const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
export function resourceCard(m) {
  const long = (m.note || '').length > 140;
  return html`<article class="card res ${m.pinned ? 'pinned' : ''} ${m.paid ? 'no-copy' : ''}">
    <div class="row gap-s"><div class="ico-box ${m.kind === 'video' ? 'brand' : ''}">${icon(kindIcon[m.kind] || 'file', 22)}</div>
      <div class="top grow"><span class="chip">${m.course}</span><span class="chip grey">${kindLabel[m.kind] || 'Resource'}</span>${m.pinned ? html`<span class="chip brand">${icon('pin', 13)} Pinned</span>` : ''}${m.paid ? html`<span class="chip ${m.locked ? 'bad' : 'good'}">${icon(m.locked ? 'lock' : 'check', 13)} ${m.locked ? naira(m.price) : 'Unlocked'}</span>` : ''}</div></div>
    <h3>${m.title}</h3>
    ${m.by ? html`<p class="tiny muted shared-by">${icon('users', 13)} Shared by ${m.by}</p>` : ''}
    ${m.note ? html`<p class="note" style="${m.paid ? wmStyle(window.__altUser) : ''}">${m.note}</p>` : ''}
    ${m.locked ? html`<div class="go"><button class="btn gold small" data-action="unlock" data-id="${m.id}" type="button">${icon('lock', 16)} Unlock</button></div>` : m.needApp ? html`<div class="go"><button class="btn gold small" data-action="get-app" data-id="${m.id}" type="button">${icon('phone', 16)} Open in the Altidian app</button></div>` : html`<div class="go row wrap-r gap-s">
      ${m.fileId ? fileBtn(m) : ''}
      ${m.link && embedOf(m.link) ? html`<button class="btn primary small" data-action="play-video" data-id="${m.id}" type="button">${icon('video', 16)} Watch</button>` : ''}
      ${m.link && !embedOf(m.link) ? html`<a class="btn ${m.fileId ? 'ghost' : 'primary'} small" href="${m.link}" data-track="${m.id}" target="_blank" rel="noopener noreferrer">${icon(m.kind === 'video' ? 'video' : 'link', 16)} ${m.kind === 'video' ? 'Watch' : 'Open link'}</a>` : ''}
      ${!m.fileId && !m.link && m.note ? html`<button class="btn primary small" data-action="read" data-id="${m.id}" type="button">Read notes</button>` : ''}
      <button class="icon-btn small-ic more-btn" data-action="more-res" data-id="${m.id}" type="button" aria-label="More options" title="More">${icon('more', 18)}</button>
    </div>`}
  </article>`;
}

export function eventTile(e) {
  const d = eventDate(e); const past = e.date < todayKey();
  return html`<article class="card ev ${past ? 'past' : ''}">
    <div class="date-tile"><i>${d.mon}</i><b>${d.day}</b></div>
    <div class="grow"><h3>${e.title}</h3>
      <p class="muted small">${d.long}${e.time ? ' · ' + e.time : ''}</p>
      ${e.location ? html`<p class="small row gap-s" style="margin-top:4px">${icon('pin2', 16)} ${e.location}</p>` : ''}
      ${e.description ? html`<p class="small muted" style="margin-top:8px;white-space:pre-line">${e.description}</p>` : ''}
      ${e.link ? html`<p style="margin-top:10px"><a class="btn ghost small" href="${e.link}" target="_blank" rel="noopener noreferrer">${icon('link', 15)} More info</a></p>` : ''}
    </div>
  </article>`;
}

export function quizCard(q, best, ctx) {
  const done = best ? pct(best.correct, best.total) : null;
  return html`<article class="card quiz-card">
    <div class="row gap-s wrap-r"><span class="chip">${q.course}</span><span class="chip grey">${q.count || q.questions.length} questions</span>${q.paid ? html`<span class="chip ${q.locked ? 'bad' : 'good'}">${icon(q.locked ? 'lock' : 'check', 13)} ${q.locked ? naira(q.price) : 'Unlocked'}</span>` : ''}${best ? html`<span class="chip good">${icon('check', 13)} Done</span>` : ''}</div>
    <h3>${q.title}</h3>
    ${best ? html`<div><div class="row between small"><span class="muted">Best score</span><b>${best.correct}/${best.total}</b></div><div class="bar" style="margin-top:6px"><i style="width:${done}%"></i></div></div>` : html`<p class="muted small">Not tried yet. Every correct answer earns 10 points.</p>`}
    ${q.locked ? html`<button class="btn gold block" style="margin-top:auto" data-action="unlock" data-id="${q.id}" type="button">${icon('lock', 17)} Unlock</button>` : html`<div class="qc-go" style="margin-top:auto">
      <div class="row gap-s qc-main"><a class="btn ${best ? 'ghost' : 'primary'} grow" href="#/quiz/${q.id}">${best ? 'Try again' : 'Start quiz'} ${icon('arrow', 17)}</a><button class="icon-btn more-btn" data-action="more-quiz" data-id="${q.id}" data-title="${q.title}" data-course="${q.course}" data-n="${q.count || q.questions.length}" data-missed="${ctx && ctx.missed ? ctx.missed.length : 0}" type="button" aria-label="More ways to practise" title="More">${icon('more', 18)}</button></div>
    </div>`}
  </article>`;
}

export function leaderRows(rows) {
  return html`<ol class="lb">${rows.map((r) => html`<li class="${r.me ? 'me' : ''}"><span class="n">${r.rank}</span>${r.uid ? html`<a class="av-link" href="#/chat/dm/${r.uid}" aria-label="Message ${r.name}">${avatar(r.name, r.avatar, 'sm')}</a>` : avatar(r.name, r.avatar, 'sm')}<span class="grow"><b>${r.name}</b>${r.me ? html` <span class="chip brand">You</span>` : ''}<br><span class="tiny muted">${r.done} quiz${r.done === 1 ? '' : 'zes'}</span></span><span class="pts">${r.points} pts</span></li>`)}</ol>`;
}

export const emptyState = (ic, title, text) => html`<div class="empty">${icon(ic, 36)}<h3>${title}</h3><p>${text}</p></div>`;

/* ---------- faculties, departments, levels ---------- */
export const acad = (S) => S.state.academics;
export const deptName = (S, id) => (acad(S).departments.find((d) => d.id === id) || {}).name || '';
export const facultyName = (S, id) => (acad(S).faculties.find((f) => f.id === id) || {}).name || '';
export const hasPlace = (u) => !!(u && u.departmentId && u.level);
export const placeLine = (S, u) => (hasPlace(u) ? deptName(S, u.departmentId) + ' · ' + u.level + ' level' : '');

// Three linked drop-downs: faculty, then its departments, then the levels that department offers.
export function placeFields(S, sel = {}) {
  const A = acad(S);
  const fac = sel.facultyId || '';
  const deps = A.departments.filter((d) => d.facultyId === fac);
  const dep = A.departments.find((d) => d.id === sel.departmentId && d.facultyId === fac) || (deps.length === 1 ? deps[0] : undefined);
  const levels = dep ? Array.from({ length: Math.min(6, (dep.maxLevel || 600) / 100) }, (_, i) => (i + 1) * 100) : [];
  return html`<div data-place><label class="field"><span>Faculty</span><select name="facultyId" data-change="place-fac" required><option value="">Choose your faculty</option>${A.faculties.map((f) => html`<option value="${f.id}" ${f.id === fac ? raw('selected') : ''}>${f.name}</option>`)}</select></label>
    <div class="grid2"><label class="field"><span>Department / programme</span><select name="departmentId" data-change="place-dep" required ${fac ? '' : raw('disabled')}><option value="">${fac ? 'Choose your department' : 'Pick a faculty first'}</option>${deps.map((d) => html`<option value="${d.id}" ${dep && d.id === dep.id ? raw('selected') : ''}>${d.name}</option>`)}</select></label>
    <label class="field"><span>Level</span><select name="level" required ${dep ? '' : raw('disabled')}><option value="">${dep ? 'Choose level' : 'Pick a department first'}</option>${levels.map((l) => html`<option value="${l}" ${l === Number(sel.level) ? raw('selected') : ''}>${l} level</option>`)}</select></label></div></div>`;
}
export function placeChange(S, el) {
  const w = el.closest('[data-place]'); const g = (n) => w.querySelector(`[name=${n}]`).value;
  const sel = { facultyId: g('facultyId'), departmentId: el.name === 'facultyId' ? '' : g('departmentId'), level: el.name === 'level' ? g('level') : '' };
  w.outerHTML = placeFields(S, sel).s;
  const depEl = document.querySelector('[name=departmentId]');
  const nxt = el.name === 'facultyId' && !(depEl && depEl.value) ? depEl : document.querySelector('[name=level]'); if (nxt) nxt.focus();
}

/* ---------- what a student should see ---------- */
// 'mine' = my level and department, 'dept' = my department at any level, 'all' = everything.
const SK = 'alt-scope';
const lsGet = () => { try { return localStorage.getItem(SK); } catch (e) { return null; } };
export const scopeState = { get v() { const x = lsGet(); return ['all', 'dept', 'others'].includes(x) ? x : null; }, set v(x) { try { if (x && x !== 'mine') localStorage.setItem(SK, x); else localStorage.removeItem(SK); } catch (e) { /* private mode */ } } };
export function courseIndex(S) { return new Map(acad(S).courses.map((c) => [c.code, c])); }
export function inScope(S, user, scope, code) {
  if (scope === 'all' || !hasPlace(user)) return true;
  const c = courseIndex(S).get(code); if (!c) return false;
  const deptOk = !c.departmentIds || !c.departmentIds.length || c.departmentIds.includes(user.departmentId);
  if (scope === 'others') return !deptOk && c.level === user.level;
  return scope === 'dept' ? deptOk : deptOk && c.level === user.level;
}
export const currentScope = (user) => (hasPlace(user) ? (scopeState.v || 'mine') : 'all');
const scopeLabel = (k, u) => ({ mine: 'My courses · ' + u.level + 'L', dept: 'My department', others: 'Others · ' + u.level + 'L', all: 'All courses' })[k];
export function scopeBar(S, user, action) {
  if (!hasPlace(user)) return html``;
  const cur = currentScope(user);
  return html`<div class="filters" role="group" aria-label="Which courses to show"><button class="pill on" data-action="${action}" data-v="${cur}" type="button">${scopeLabel(cur, user)}</button><button class="pill" data-action="scope-menu" data-act="${action}" type="button" aria-label="Show other courses" title="More">${icon('more', 18)}</button></div>`;
}
export const scopeOptions = (user, cur, act) => ['mine', 'dept', 'others', 'all'].filter((k) => k !== cur).map((k) => ({ k, label: scopeLabel(k, user), act }));

/* ---------- sponsored card (switched on, and aimed at who sees it, by the admin) ---------- */
const seen = (() => { try { return new Set(JSON.parse(sessionStorage.getItem('sp-seen') || '[]')); } catch (e) { return new Set(); } })();
function trackSeen(id) {
  if (seen.has(id)) return; seen.add(id);
  try { sessionStorage.setItem('sp-seen', JSON.stringify([...seen])); } catch (e) { /* fine */ }
  fetch('/api/sponsor/' + encodeURIComponent(id) + '/seen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
}
export function sponsorSlot(S, place) {
  const list = (S.state.sponsors || []).filter((x) => x.placement === 'both' || x.placement === place);
  if (!list.length) return '';
  const x = list[Math.floor(Date.now() / 3600000) % list.length]; // takes turns, so every sponsor gets a share
  trackSeen(x.id);
  return html`<section class="sec"><aside class="card sponsor" aria-label="Sponsored">
    ${x.imageId ? html`<img class="sp-logo" src="/sponsor-img/${x.imageId}" alt="${x.name} logo" width="56" height="56" loading="lazy">` : html`<div class="sp-logo sp-fallback" aria-hidden="true">${(x.name || '?').slice(0, 1).toUpperCase()}</div>`}
    <div class="sp-body"><span class="chip grey sp-tag">Sponsored</span><h3>${x.headline}</h3>${x.text ? html`<p class="small muted">${x.text}</p>` : ''}<p class="tiny muted">by ${x.name}</p></div>
    ${x.link ? html`<a class="btn gold small sp-go" href="${x.link}" target="_blank" rel="noopener noreferrer sponsored" data-action="sp-click" data-id="${x.id}">${x.buttonLabel || 'Learn more'} ${icon('arrow', 15)}</a>` : ''}
  </aside></section>`;
}
export const sponsorActions = {
  'sp-click'(el) { fetch('/api/sponsor/' + encodeURIComponent(el.dataset.id) + '/click', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', keepalive: true }).catch(() => {}); },
};

/* ---------- semester packs: several paid items at one price ---------- */
export function packsSlot(S) {
  const list = S.state.packs || []; if (!list.length) return '';
  return html`<section class="sec folds"><details class="fold"><summary><span class="ico-box">${icon('star', 20)}</span><span class="grow"><b>Semester packs</b><br><span class="tiny muted">Premium notes bundled at one price</span></span><span class="chip grey">${list.length}</span></summary><div class="fold-body"><div class="cards">
    ${list.map((x) => html`<article class="card flat"><h3>${x.name}</h3>${x.description ? html`<p class="small muted">${x.description}</p>` : ''}
      <p class="small"><b>${x.count} items</b> · ${x.value > x.price ? html`<span class="muted"><s>${naira(x.value)}</s></span> ` : ''}<b>${naira(x.price)}</b>${x.value > x.price ? html` <span class="chip good">Save ${naira(x.value - x.price)}</span>` : ''}</p>
      <details class="tiny"><summary>What is inside</summary><ul style="margin:6px 0 0 18px">${x.items.map((i) => html`<li>${i.title}${i.course ? ' · ' + i.course : ''}</li>`)}</ul></details>
      <div class="go">${x.owned ? html`<span class="chip good">${icon('check', 13)} You have this</span>` : html`<button class="btn gold small" data-action="unlock" data-pack="${x.id}" type="button">${icon('lock', 16)} Get this pack</button>`}</div></article>`)}</div></div></details></section>`;
}
