/* Altidian admin control panel. */
import { html, raw, mount, icon, api, toast, dialog, confirmBox, fmtDate, ago, pct, initial, avatar, kindLabel, initTheme, toggleTheme, readFile, squarePhoto, debounce, eventDate, todayKey, plural, ApiError } from '../core/ui.js';
import { parseBulk } from './bulk.js';
import { initTools } from './tools.js';
import { embedOf } from '../core/video.js';
import { placeFields, placeChange } from '../pages/shared.js';
import { reasonLabel } from '../pages/report.js';
import { openScan, actions as scanActions } from '../pages/scan.js';
import * as idle from '../core/idle.js';
import * as pk from '../core/passkey.js';
import { openCourseImport, openDeptImport, actions as importActions } from '../pages/import.js';

initTheme();
const root = document.getElementById('root');
const SECTIONS = [
  { id: 'overview', label: 'Overview', icon: 'chart' },
  { id: 'signups', label: 'Sign-up progress', icon: 'users' },
  { id: 'analytics', label: 'Analytics', icon: 'chart' },
  { id: 'students', label: 'Students', icon: 'users' },
  { id: 'academics', label: 'Academics', icon: 'shield' },
  { id: 'materials', label: 'Resources', icon: 'book' },
  { id: 'quizzes', label: 'Quizzes', icon: 'quiz' },
  { id: 'events', label: 'Events', icon: 'calendar' },
  { id: 'election', label: 'Student elections', icon: 'users' },
  { id: 'chat', label: 'Chat', icon: 'chat' },
  { id: 'uploads', label: 'Student uploads', icon: 'upload' },
  { id: 'transfers', label: 'Transfers and levels', icon: 'refresh' },
  { id: 'payments', label: 'Online payments', icon: 'lock' },
  { id: 'ask', label: 'AI helper', icon: 'spark' },
  { id: 'reports', label: 'Reports', icon: 'flag' },
  { id: 'timetable', label: 'Timetable and exams', icon: 'clock' },
  { id: 'notice', label: 'Announcement', icon: 'bell' },
  { id: 'sponsors', label: 'Sponsorship', icon: 'star' },
  { id: 'packs', label: 'Semester packs', icon: 'lock' },
  { id: 'board', label: 'Leaderboard', icon: 'trophy' },
  { id: 'settings', label: 'Site settings', icon: 'settings' },
  { id: 'staff', label: 'Admins and permissions', icon: 'shield' },
  { id: 'activity', label: 'Admin activity', icon: 'clock' },
  { id: 'trash', label: 'Recycle bin', icon: 'trash' },
  { id: 'backup', label: 'Backup', icon: 'download' },
];
// An admin (a student with admin permissions) only sees the sections their permissions allow. The main admin sees everything.
const PERM_OF = { overview: 'analytics', signups: 'analytics', analytics: 'analytics', students: 'students', academics: 'academics', materials: 'content', quizzes: 'content', events: 'notices', notice: 'notices', timetable: 'notices', uploads: 'uploads', chat: 'moderation', reports: 'moderation', board: 'moderation' };
const isMaster = () => !A.me || A.me.master;
const canDo = (perm) => isMaster() || !!(A.me && A.me.staff && A.me.staff.perms.includes(perm));
const allowed = (id) => !A.me || A.me.master || (id === 'trash' ? canDo('content') || canDo('notices') : PERM_OF[id] && A.me.staff && A.me.staff.perms.includes(PERM_OF[id]));
const firstAllowed = () => (SECTIONS.find((s) => allowed(s.id)) || {}).id || 'overview';
const A = { me: null, config: null, acad: { faculties: [], departments: [], courses: [] }, cache: {}, search: '', dept: '', level: '' };
// Saved filters: the student and course filters are remembered on this device, so the table opens the way you left it.
const FKEY = 'alt-admin-filters'; const FKEYS = ['search', 'dept', 'level', 'cdept', 'clevel'];
try { const f = JSON.parse(localStorage.getItem(FKEY) || '{}') || {}; FKEYS.forEach((k) => { if (typeof f[k] === 'string') A[k] = f[k].slice(0, 80); }); } catch (e) { /* storage blocked: filters just are not remembered */ }
const saveFilters = () => { try { localStorage.setItem(FKEY, JSON.stringify(Object.fromEntries(FKEYS.map((k) => [k, A[k] || ''])))); } catch (e) { /* ignore */ } };
const fakeS = () => ({ state: { academics: A.acad } });
const loadAcad = async () => { A.acad = await api('GET', '/api/admin/academics'); };
const dName = (id) => (A.acad.departments.find((d) => d.id === id) || {}).name || '';
const fName = (id) => (A.acad.faculties.find((f) => f.id === id) || {}).name || '';
const warn = (el, text, kind = 'bad') => { const b = el.querySelector('.msg'); if (!b) return toast(text, kind === 'bad' ? 'bad' : 'ok'); b.className = 'msg alert ' + kind; b.textContent = text; b.hidden = false; b.scrollIntoView({ block: 'nearest' }); };

/* ---------- sign in ---------- */
function loginView(configured) {
  mount(root, html`<div class="card login-box"><img class="auth-logo" src="/logo-full.png" alt="Altidian"><h2 style="text-align:center">Admin sign in</h2>
    <p class="muted" style="text-align:center;margin:6px 0 20px">Altidian control panel</p>
    ${configured ? '' : html`<div class="alert warning">Admin is not set up yet. Add an <b>ADMIN_PASSWORD</b> variable on your host, then redeploy.</div>`}
    <div class="msg alert bad" hidden role="alert"></div>
    <form data-submit="login" novalidate><label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required autofocus></label>
    <button class="btn primary block" type="submit" ${configured ? '' : raw('disabled')}>Sign in</button></form>
    ${configured ? pk.loginButton('admin') : ''}
    <details class="fold" style="margin-top:18px"><summary><span class="grow"><b>Admin sign in (students)</b><br><span class="tiny muted">For students who have been given admin permissions</span></span></summary><div class="fold-body">
      <div class="msg alert bad" hidden role="alert"></div>
      <form data-submit="staff-login" novalidate><label class="field"><span>Student username</span><input name="username" autocomplete="username" autocapitalize="off" required></label><label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required></label><button class="btn ghost block" type="submit">Sign in as a student admin</button></form></div></details>
    <p style="text-align:center;margin-top:16px"><a class="small" href="/">← Back to the site</a></p></div>`);
}

// A student admin has signed in as a student; the admin code is the second lock.
function codeView(me) {
  mount(root, html`<div class="card login-box"><img class="auth-logo" src="/logo-full.png" alt="Altidian"><h2 style="text-align:center">Admin code</h2>
    <p class="muted" style="text-align:center;margin:6px 0 20px">Hello ${me.staff.username}. Type your admin code to open the admin tools.</p>
    <div class="msg alert bad" hidden role="alert"></div>
    ${me.staff.hasCode ? html`<form data-submit="staff-unlock" novalidate><label class="field"><span>Code</span><input type="password" name="code" autocomplete="off" autocapitalize="off" required autofocus></label><button class="btn primary block" type="submit">Unlock</button></form>` : html`<div class="alert warning">No admin code has been set for you yet. Ask the main admin.</div>`}
    <p style="text-align:center;margin-top:16px"><a class="small" href="/">← Back to the app</a></p></div>`);
}

/* ---------- shell ---------- */
function shell(sec) {
  const cur = SECTIONS.find((x) => x.id === sec);
  return html`<div class="adm"><header class="topbar"><button class="icon-btn" type="button" data-action="nav-toggle" id="nav-btn" aria-label="Open menu" aria-expanded="false" aria-controls="adm-side">${icon('menu', 22)}</button>
      <a class="brand" href="#/overview"><img src="/logo.png" alt=""><span>Altidian<small>Admin panel</small></span></a>
      <span class="topbar-title">${cur ? cur.label : ''}</span></header>
    <div class="side-back" data-action="nav-close" aria-hidden="true"></div>
    <aside class="side" id="adm-side" aria-label="Admin menu"><div class="side-head"><a class="brand" href="#/overview"><img src="/logo.png" alt=""><span>Altidian<small>Admin panel</small></span></a><button class="icon-btn" type="button" data-action="nav-close" aria-label="Close menu">${icon('x', 20)}</button></div>
    <nav aria-label="Admin sections">${SECTIONS.filter((s) => allowed(s.id)).map((s) => html`<a href="#/${s.id}" class="${s.id === sec ? 'on' : ''}" data-action="nav-close">${icon(s.icon, 18)} ${s.label}</a>`)}</nav>
    <div class="foot"><a class="btn ghost small" href="/" target="_blank" rel="noopener">${icon('eye', 16)} View site</a>
      <button class="btn ghost small" data-action="theme" type="button">${icon('moon', 16)} Light / dark</button>
      <button class="btn ghost small" data-action="logout" type="button">${icon('logout', 16)} Sign out</button></div></aside>
    <main class="content" id="content"><div class="skeleton"></div></main></div>`;
}
// The menu stays hidden until the button is tapped. It closes after you pick a section, tap outside it, or press Escape.
function setMenu(open) {
  const adm = document.querySelector('.adm'); const btn = document.getElementById('nav-btn'); if (!adm) return;
  adm.classList.toggle('open', open);
  if (btn) { btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); }
  document.body.classList.toggle('menu-open', open);
  if (open) document.querySelector('#adm-side nav a.on, #adm-side nav a')?.focus(); else if (btn && document.activeElement && document.activeElement.closest && document.activeElement.closest('#adm-side')) btn.focus();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('.adm.open')) setMenu(false); });
const head = (title, sub, actions) => html`<div class="bar-top"><div><h1 style="font-size:clamp(26px,4vw,36px)">${title}</h1>${sub ? html`<p class="muted">${sub}</p>` : ''}</div><div class="row gap-s wrap-r">${actions || ''}</div></div>`;
const empty = (ic, t, s) => html`<div class="empty">${icon(ic, 34)}<h3>${t}</h3><p>${s}</p></div>`;

/* ---------- sections ---------- */
const ACT = { uid: '', from: '', to: '', q: '', skip: 0 };
const lagos = (t) => { const d = new Date(t); const o = { timeZone: 'Africa/Lagos' }; return { day: d.toLocaleDateString('en-GB', Object.assign({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }, o)), time: d.toLocaleTimeString('en-GB', Object.assign({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }, o)) }; };
const views = {
  async trash() {
    const r = await api('GET', '/api/admin/trash'); const master = isMaster();
    return html`${head('Recycle bin', 'Deleted resources, quizzes, events and timetable entries wait here for ' + r.days + ' days. Put one back, or it is removed for good after that.')}
      <section class="sec">${r.items.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Type</th><th>Deleted by</th><th>When</th><th class="num">Days left</th><th></th></tr></thead><tbody>${r.items.map((t) => html`<tr>
        <td><b>${t.title}</b>${t.paid ? html` <span class="chip grey">Paid</span>` : ''}</td><td>${t.kindName}</td><td>${t.by}</td><td>${ago(t.at)}</td><td class="num">${t.daysLeft}</td>
        <td><div class="actions"><button class="btn ghost small" data-action="trash-restore" data-id="${t.id}" type="button">Put back</button>${master ? html`<button class="btn ghost small" data-action="trash-purge" data-id="${t.id}" data-name="${t.title}" type="button">Delete for good</button>` : ''}</div></td></tr>`)}</tbody></table></div>` : html`<div class="card empty"><p>The recycle bin is empty.</p></div>`}</section>`;
  },
  async activity() {
    const qs = new URLSearchParams({ uid: ACT.uid, from: ACT.from, to: ACT.to, q: ACT.q, skip: String(ACT.skip) });
    const r = await api('GET', '/api/admin/audit?' + qs.toString());
    return html`${head('Admin activity', 'Everything your student admins changed, with the date and time (Nigeria time). Newest first.')}
      <section class="sec"><form class="card row gap-s wrap-r" data-submit="act-filter" novalidate style="align-items:flex-end">
        <label class="field" style="margin:0"><span>Admin</span><select name="uid"><option value="">Everyone</option>${r.admins.map((a) => html`<option value="${a.uid}" ${ACT.uid === a.uid ? raw('selected') : ''}>${a.name}</option>`)}</select></label>
        <label class="field" style="margin:0"><span>From</span><input type="date" name="from" value="${ACT.from}"></label>
        <label class="field" style="margin:0"><span>To</span><input type="date" name="to" value="${ACT.to}"></label>
        <label class="field" style="margin:0;flex:1;min-width:150px"><span>Search</span><input name="q" value="${ACT.q}" placeholder="e.g. password, a student's name" autocomplete="off"></label>
        <button class="btn primary" type="submit">Show</button><button class="btn ghost" data-action="act-clear" type="button">Clear</button></form></section>
      <section class="sec">${r.rows.length ? html`<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date and time</th><th>Admin</th><th>What they did</th></tr></thead><tbody>${r.rows.map((a) => { const w = lagos(a.at); return html`<tr><td style="white-space:nowrap"><b>${w.day}</b><br><span class="muted small">${w.time}</span></td><td><b>${a.name}</b></td><td>${a.label || (a.method + ' ' + a.path)}${a.target ? html` · <b>${a.target}</b>` : ''}${a.detail ? html`<br><span class="small muted">${a.detail}</span>` : ''}${a.status >= 400 ? html` <span class="chip bad">Blocked</span>` : ''}</td></tr>`; })}</tbody></table></div>
        <div class="row gap-s" style="margin-top:12px;align-items:center"><span class="muted small">Showing ${ACT.skip + 1} to ${ACT.skip + r.rows.length} of ${r.total}</span>${ACT.skip > 0 ? html`<button class="btn ghost small" data-action="act-page" data-skip="${Math.max(0, ACT.skip - 100)}" type="button">Newer</button>` : ''}${ACT.skip + 100 < r.total ? html`<button class="btn ghost small" data-action="act-page" data-skip="${ACT.skip + 100}" type="button">Older</button>` : ''}</div>`
        : empty('clock', 'Nothing yet', 'When your admins change something, it shows up here.')}</section>`;
  },
  async staff() {
    const s = await api('GET', '/api/admin/staff');
    const permBoxes = (sel) => Object.keys(s.perms).map((k) => html`<label class="check small" style="margin:6px 0"><input type="checkbox" name="perm" value="${k}" ${sel && sel.includes(k) ? raw('checked') : ''}> ${s.perms[k]}</label>`);
    return html`${head('Admins and permissions', 'Give a student part of the admin powers. They sign in with their own student account, and everything they change is logged.')}
      <section class="sec"><div class="card"><h3 style="margin-bottom:8px">Add or change an admin</h3>
        <div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="staff-save" novalidate style="max-width:560px"><label class="field"><span>Student username</span><input name="username" maxlength="60" required autocapitalize="off" placeholder="Exactly as the student registered"></label>
          <label class="field"><span>Title shown on their profile (optional)</span><input name="title" maxlength="30" placeholder="e.g. Content admin"></label>
          <label class="field"><span>Admin code</span><span class="row gap-s"><input name="code" maxlength="20" autocomplete="off" autocapitalize="off" placeholder="6 to 20 letters or numbers" style="flex:1;min-width:0"><button class="btn ghost small" data-action="staff-gen" type="button">Make one</button></span><small class="tiny muted">They type this every time they open the admin tools, so a stolen login is not enough. Give it to them in person or privately. Leave it empty to keep their current code; typing a new one signs them out of admin tools.</small></label>
          <div style="margin:8px 0 12px"><b class="small">They may</b> <button class="btn ghost small" data-action="staff-all" type="button">Tick everything</button>${permBoxes([])}</div>
          <p class="tiny muted" style="margin-bottom:12px">Admins can never change prices, payments, backups, site settings, AI keys, deleting students, paid access or other admins. Resetting student passwords is a separate tick, so give it only to admins you fully trust. Choosing a username that is already an admin replaces their permissions.</p>
          <button class="btn primary" type="submit">Save admin</button></form></div></section>
      <section class="sec"><h3 style="margin-bottom:10px">Current admins</h3>
        ${s.staff.length ? html`<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Student</th><th>Can do</th><th></th></tr></thead><tbody>${s.staff.map((u) => html`<tr><td><b>${u.username}</b>${u.hasCode ? '' : html` <span class="chip bad">No code yet</span>`}${u.title ? html`<br><span class="tiny muted">${u.title}</span>` : ''}</td><td>${u.perms.map((p) => s.perms[p]).join('; ')}</td><td><button class="btn ghost small" data-action="staff-del" data-id="${u.id}" data-name="${u.username}" type="button">Remove</button></td></tr>`)}</tbody></table></div>` : html`<p class="muted">No helpers yet.</p>`}</section>
      <section class="sec"><a class="btn ghost" href="#/activity">${icon('clock', 16)} See everything admins have done</a></section>`;
  },
  async overview() {
    const o = await api('GET', '/api/admin/overview'); const t = o.totals;
    const bk = await api('GET', '/api/admin/backup/status').catch(() => null);
    const k = (ic, n, l, sub) => html`<div class="kpi">${icon(ic, 22)}<b>${n}</b><span>${l}</span>${sub ? html`<div class="tiny muted">${sub}</div>` : ''}</div>`;
    const sm = isMaster() ? await api('GET', '/api/admin/summary').catch(() => null) : null; A.cache.summary = sm;
    const summaryCard = sm ? html`<section class="ov-week"><div class="ov-week-head"><h3>This week at a glance</h3><button class="btn ghost small" data-action="sum-copy" type="button">Copy as text</button></div>
      <div class="k-grid">${k('users', sm.joined, 'New students', sm.joined > sm.joinedBefore ? 'up from ' + sm.joinedBefore : sm.joined < sm.joinedBefore ? 'down from ' + sm.joinedBefore : 'same as last week')}${k('quiz', sm.attempts, 'Quiz attempts', sm.takers + ' students took part')}${k('book', sm.newMat + sm.newQz, 'Added this week', sm.newMat + ' resources, ' + sm.newQz + ' quizzes')}${k('flag', sm.openReports, 'Open reports', sm.staffActions + ' admin actions')}</div>
      <p class="tiny muted" style="margin-top:10px">${sm.active} of ${sm.total} students came back in the last 7 days.${sm.scheduled ? ' ' + sm.scheduled + ' item' + (sm.scheduled === 1 ? ' is' : 's are') + ' waiting to go live.' : ''}${sm.top.length ? ' Most taken: ' + sm.top[0].title + '.' : ''}</p></section>` : '';
    const stale = bk && (!bk.dataAt || Date.now() - bk.dataAt > 7 * 86400000);
    const backupNudge = stale ? html`<div class="alert warning" role="status" style="margin-bottom:14px">${icon('download', 18)} <span>${bk.dataAt ? 'Your last data backup was ' + ago(bk.dataAt) + '.' : 'You have never downloaded a backup.'} <a href="#backup"><b>Download a backup now</b></a>.</span></div>` : '';
    const max = Math.max(1, ...o.series.map((d) => d.attempts));
    const sx = Math.max(1, ...o.series.map((d) => d.signups));
    return html`${head('Overview', 'How the platform is doing right now.', html`<a class="btn ghost small" href="/" target="_blank" rel="noopener">View site</a>`)}
      ${backupNudge}
      ${summaryCard}
      <div class="k-grid">${k('users', t.students, 'Students', t.activeWeek + ' active this week')}${k('book', t.materials, 'Resources', t.hiddenMaterials ? t.hiddenMaterials + ' hidden' : 'all visible')}${k('quiz', t.quizzes, 'Quizzes', t.hiddenQuizzes ? t.hiddenQuizzes + ' hidden' : 'all visible')}${k('star', t.attempts, 'Quiz attempts', t.guests ? t.guests + ' guest players' : '')}</div>
      <div class="k-grid" style="margin-top:12px">${k('calendar', t.upcoming, 'Upcoming events')}${k('shield', t.disabled, 'Disabled accounts')}${k('file', o.storage === 'mongodb' ? 'MongoDB' : 'File', 'Storage', o.storage === 'file' ? 'Resets on free hosting. Use MongoDB.' : 'Permanent')}</div>
      <section class="sec"><div class="card"><h3>Quiz attempts, last 14 days</h3>
        <div class="chart" role="img" aria-label="Bar chart of daily quiz attempts for the last 14 days">${o.series.map((d) => html`<div class="col" title="${d.date}: ${d.attempts} attempts, ${d.signups} new students"><b>${d.attempts || ''}</b><i style="height:${(d.attempts / max) * 100}%"></i><span>${d.date.slice(8)}</span></div>`)}</div>
        <p class="tiny muted" style="margin-top:8px">New students in the same period: ${o.series.reduce((a, d) => a + d.signups, 0)}</p></div></section>
      <div class="ov-cards">
        <div class="card"><h3 style="margin-bottom:10px">Most attempted quizzes</h3>${o.top.length && o.top[0].attempts ? html`<table><tbody>${o.top.map((q) => html`<tr><td><b>${q.title}</b><br><span class="tiny muted">${q.course}</span></td><td class="num">${q.attempts} tries</td><td class="num">${q.avgPct === null ? '—' : q.avgPct + '% avg'}</td></tr>`)}</tbody></table>` : html`<p class="muted">No attempts yet.</p>`}</div>
        <div class="card"><h3 style="margin-bottom:10px">Newest students</h3>${o.newest.length ? html`<table><tbody>${o.newest.map((u) => html`<tr><td><b>${u.username}</b></td><td class="num muted">${ago(u.createdAt)}</td></tr>`)}</tbody></table>` : html`<p class="muted">No students yet.</p>`}</div></div>`;
  },

  async students() {
    const list = await api('GET', '/api/admin/users'); A.cache.students = list;
    return html`${head('Students', plural(list.length, 'account') + ' registered.', (isMaster() ? html`<a class="btn ghost small" href="/api/admin/export/students">${icon('download', 16)} Students CSV</a><a class="btn ghost small" href="/api/admin/export/scores">${icon('download', 16)} Scores CSV</a>` : ''))}
      <div class="toolbar"><label class="searchbox" style="max-width:340px">${icon('search', 18)}<span class="sr">Search students</span><input type="search" placeholder="Search username" data-input="search-students" value="${A.search}"></label>
        <select data-change="stu-dept" style="width:auto;max-width:260px" aria-label="Department"><option value="">All departments</option>${A.acad.departments.map((d) => html`<option value="${d.id}" ${A.dept === d.id ? raw('selected') : ''}>${d.name}</option>`)}</select>
        <select data-change="stu-level" style="width:auto" aria-label="Level"><option value="">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}" ${String(A.level) === String(l) ? raw('selected') : ''}>${l} level</option>`)}</select></div>
      <div id="stu-table">${studentTable(list)}</div>`;
  },

  async academics() {
    await loadAcad(); const ac = A.acad; A.cache.acad = ac;
    const deps = (c) => (c.departmentIds.length ? c.departmentIds.map(dName).join(', ') : 'All departments');
    return html`${head('Academics', 'Faculties, departments or programmes, and the courses taught at each level.', html`<button class="btn ghost" data-action="fac-new" type="button">${icon('plus', 16)} Faculty</button><button class="btn ghost" data-action="dep-new" type="button" ${ac.faculties.length ? '' : raw('disabled')}>${icon('plus', 16)} Department</button><button class="btn ghost" data-action="dep-import" type="button">${icon('upload', 16)} Departments from a list</button><button class="btn ghost" data-action="crs-import" type="button">${icon('upload', 16)} Courses from a form</button><button class="btn primary" data-action="crs-new" type="button">${icon('plus', 16)} Course</button>`)}
      <div class="card" style="max-width:760px;margin-bottom:18px"><h3 style="margin-bottom:4px">Current semester</h3><p class="muted small" style="margin-bottom:12px">Pick the semester the university calendar is on. The question of the day and the come-back reminders then use only that semester’s courses. Courses with no semester set count in both. Change this when the new semester begins.</p>
        <label class="field" style="margin:0"><span>The calendar is now on</span><select data-change="sem-set" aria-label="Current semester"><option value="0" ${!A.acad.currentSemester ? raw('selected') : ''}>Not set (every course counts)</option><option value="1" ${A.acad.currentSemester === 1 ? raw('selected') : ''}>First semester</option><option value="2" ${A.acad.currentSemester === 2 ? raw('selected') : ''}>Second semester</option></select></label></div>
      <section><h3 style="margin-bottom:10px">Faculties</h3>${ac.faculties.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Faculty</th><th class="num">Departments</th><th class="num">Students</th><th></th></tr></thead><tbody>${ac.faculties.map((f) => html`<tr><td><b>${f.name}</b></td><td class="num">${f.departments}</td><td class="num">${f.students}</td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="fac-edit" data-id="${f.id}" type="button" aria-label="Edit ${f.name}">${icon('edit', 16)}</button><button class="btn ghost small icon" data-action="fac-del" data-id="${f.id}" type="button" aria-label="Delete ${f.name}">${icon('trash', 16)}</button></div></td></tr>`)}</tbody></table></div>` : empty('shield', 'No faculties yet', 'Add a faculty first, then its departments.')}</section>
      <section class="sec"><h3 style="margin-bottom:10px">Departments and programmes</h3>${ac.departments.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Department</th><th>Faculty</th><th class="num">Levels</th><th class="num">Courses</th><th class="num">Students</th><th></th></tr></thead><tbody>${ac.departments.map((d) => html`<tr><td><b>${d.name}</b></td><td>${fName(d.facultyId)}</td><td class="num">100 to ${d.maxLevel}</td><td class="num">${d.courses}</td><td class="num">${d.students}</td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="dep-edit" data-id="${d.id}" type="button" aria-label="Edit ${d.name}">${icon('edit', 16)}</button><button class="btn ghost small icon" data-action="dep-del" data-id="${d.id}" type="button" aria-label="Delete ${d.name}">${icon('trash', 16)}</button></div></td></tr>`)}</tbody></table></div>` : empty('users', 'No departments yet', 'Add the departments or programmes students can pick.')}</section>
      <section class="sec"><div class="toolbar"><h3 style="margin-right:auto">Courses</h3>
        <select data-change="crs-dept" style="width:auto;max-width:240px" aria-label="Department"><option value="">All departments</option>${ac.departments.map((d) => html`<option value="${d.id}" ${A.cdept === d.id ? raw('selected') : ''}>${d.name}</option>`)}</select>
        <select data-change="crs-level" style="width:auto" aria-label="Level"><option value="">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}" ${String(A.clevel) === String(l) ? raw('selected') : ''}>${l} level</option>`)}</select>
        <select id="crs-bulk-sem" style="width:auto" aria-label="Semester for the courses shown"><option value="">Set semester for the courses shown…</option><option value="1">First semester</option><option value="2">Second semester</option><option value="0">Both (clear)</option></select><button class="btn ghost small" data-action="crs-bulk-sem" type="button">Apply</button></div>
        <div id="crs-table">${courseTable(ac, deps)}</div></section>`;
  },

  async signups() {
    const d = await api('GET', '/api/admin/signups'); const max = Math.max(1, ...d.series.map((x) => x.n)); const lv = d.levels;
    return html`${head('Sign-up progress', 'Who has joined, by department and level. Use it to see which classes need a nudge from their rep.')}
      <div class="k-grid">${[['users', d.total, 'Students joined', ''], ['star', d.today, 'Joined today', ''], ['calendar', d.week, 'Joined this week', ''], ['shield', d.unplaced, 'Without a department or level', 'They need to set it in their profile']].map(([ic, n, l, sub]) => html`<div class="kpi">${icon(ic, 22)}<b>${n}</b><span>${l}</span>${sub ? html`<div class="tiny muted">${sub}</div>` : ''}</div>`)}</div>
      <div class="card" style="margin-top:16px"><h3 style="margin-bottom:10px">Last 14 days</h3><div class="spark">${d.series.map((x) => html`<div class="sp" title="${x.date}: ${x.n}"><i style="height:${Math.max(3, (x.n / max) * 100)}%"></i><span>${x.n}</span></div>`)}</div></div>
      <h3 style="margin:22px 0 10px">By department and level</h3>
      ${d.byDept.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Department</th>${lv.map((l) => html`<th class="num">${l}L</th>`)}<th class="num">Total</th><th class="num">This week</th></tr></thead><tbody>${d.byDept.map((r) => html`<tr><td><b>${r.name}</b></td>${lv.map((l) => html`<td class="num">${r.levels[l] || '–'}</td>`)}<td class="num"><b>${r.total}</b></td><td class="num">${r.week}</td></tr>`)}</tbody></table></div>` : empty('users', 'No departments yet', 'Add departments under Academics.')}
      ${d.recent.length ? html`<h3 style="margin:22px 0 10px">Newest students</h3><div class="card flat"><ol class="lb">${d.recent.map((r) => html`<li><span class="grow"><b>${r.username}</b><br><span class="tiny muted">${r.dept || 'No department'}${r.level ? ' · ' + r.level + ' level' : ''}</span></span><span class="tiny muted">${ago(r.at)}</span></li>`)}</ol></div>` : ''}`;
  },

  async analytics() {
    const d = await api('GET', '/api/admin/analytics');
    const t = d.totals; const max = Math.max(1, ...d.trend.map((x) => x.opens + x.attempts));
    const lvl = (n) => n + 'L';
    return html`${head('Analytics', 'What students open and which questions they miss, so you know what to improve.')}
      <div class="k-grid">${[['book', t.opens, 'Resource opens'], ['quiz', t.attempts, 'Quiz attempts'], ['users', t.students, 'Students'], ['users', t.activeWeek, 'Active this week']].map(([ic, n, l]) => html`<div class="kpi">${icon(ic, 22)}<b>${n}</b><span>${l}</span></div>`)}</div>
      <p class="tiny muted" style="margin-top:8px">Opens are counted from the day this version was switched on. Each person counts once per resource per day.</p>

      <h3 style="margin:22px 0 10px">Last 30 days</h3>
      <div class="card flat"><div class="chart" role="img" aria-label="Bar chart of resource opens and quiz attempts for the last 30 days">${d.trend.map((x) => html`<div class="col" title="${x.date}: ${x.opens} opens, ${x.attempts} quiz attempts, ${x.active} active students"><b>${x.opens + x.attempts || ''}</b><i style="height:${((x.opens + x.attempts) / max) * 100}%"></i><span>${x.date.slice(8)}</span></div>`)}</div>
        <p class="tiny muted" style="margin-top:6px">Opens plus quiz attempts each day.</p></div>

      <h3 style="margin:22px 0 10px">Most opened resources</h3>
      ${d.resources.some((r) => r.opens) ? html`<div class="tbl-wrap"><table><thead><tr><th>Resource</th><th>Course</th><th class="num">Opens</th><th class="num">Last 14 days</th></tr></thead><tbody>${d.resources.filter((r) => r.opens).map((r) => html`<tr><td><b>${r.title}</b></td><td><span class="chip">${r.course}</span></td><td class="num">${r.opens}</td><td class="num">${r.recent}</td></tr>`)}</tbody></table></div><p class="tiny muted" style="margin-top:6px">${d.unopened} of ${d.resourceCount} resources have not been opened yet.</p>` : empty('book', 'Nothing opened yet', 'Opens show here as students use the app. Counts start from the day this version was switched on.')}

      <h3 style="margin:22px 0 10px">Questions students miss most</h3>
      ${d.questions.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Question</th><th>Quiz</th><th class="num">Missed</th><th class="num">Asked</th></tr></thead><tbody>${d.questions.map((q) => html`<tr><td>${q.q}</td><td><span class="chip">${q.course}</span><br><span class="tiny muted">${q.title} · Q${q.n}</span></td><td class="num"><span class="chip ${q.miss >= 60 ? 'bad' : 'grey'}">${q.miss}%</span></td><td class="num">${q.seen}</td></tr>`)}</tbody></table></div><p class="tiny muted" style="margin-top:6px">A question missed by most students may have a wrong key or need a better explanation. When you edit a question its count starts again.</p>` : empty('quiz', 'Not enough attempts yet', 'Questions show here once at least 2 students have answered them.')}

      <h3 style="margin:22px 0 10px">By department and level</h3>
      ${d.places.length || d.levels.length ? html`<div class="grid2">
        <div class="tbl-wrap"><table><thead><tr><th>Department</th><th class="num">Opens</th><th class="num">Attempts</th></tr></thead><tbody>${d.places.map((x) => html`<tr><td>${x.name}</td><td class="num">${x.opens}</td><td class="num">${x.attempts}</td></tr>`)}</tbody></table></div>
        <div class="tbl-wrap"><table><thead><tr><th>Level</th><th class="num">Opens</th><th class="num">Attempts</th></tr></thead><tbody>${d.levels.map((x) => html`<tr><td>${lvl(x.level)}</td><td class="num">${x.opens}</td><td class="num">${x.attempts}</td></tr>`)}</tbody></table></div></div>` : empty('users', 'Nothing yet', 'This fills in as students who have set their department and level use the app.')}

      ${(!A.me || A.me.master) ? html`      <h3 style="margin:22px 0 10px">Paid resources</h3>
      ${d.paid.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Resource</th><th class="num">Tapped while locked</th><th class="num">Bought alone</th><th class="num">Revenue</th><th class="num">In packs</th></tr></thead><tbody>${d.paid.map((r) => html`<tr><td><b>${r.title}</b><br><span class="tiny muted">${r.course}</span></td><td class="num">${r.tries}</td><td class="num">${r.sold}</td><td class="num">${naira(r.naira)}</td><td class="num">${r.inPacks}</td></tr>`)}</tbody></table></div>
        <p class="tiny muted" style="margin-top:6px">Online payments only: unlocks you give by hand after a bank transfer are not counted here. Money so far: ${naira(d.money.items)} from single items, ${naira(d.money.packs)} from packs, ${naira(d.money.pass)} from the semester pass, ${naira(d.money.units)} from AI units.</p>` : empty('lock', 'No paid resources yet', 'Mark a resource as paid and its taps and sales show here.')}` : ''}

      <h3 style="margin:22px 0 10px">By course</h3>
      ${d.courses.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Course</th><th class="num">Resources</th><th class="num">Opens</th><th class="num">Quizzes</th><th class="num">Attempts</th><th class="num">Average score</th></tr></thead><tbody>${d.courses.map((c) => html`<tr><td><b>${c.course}</b></td><td class="num">${c.resources}</td><td class="num">${c.opens}</td><td class="num">${c.quizzes}</td><td class="num">${c.attempts}</td><td class="num">${c.avg === null ? '–' : c.avg + '%'}</td></tr>`)}</tbody></table></div>` : ''}`;
  },

  async transfers() {
    await loadAcad(); const d = await api('GET', '/api/admin/transfers'); const cfg = await api('GET', '/api/admin/config'); const dn2 = (id) => dName(id) || '—';
    const st = { waiting: 'chip grey', moved: 'chip good', 'not-listed': 'chip bad' };
    return html`${head('Transfers and levels', 'Publish the transfer list, approve department change requests, and open the level window when a new session begins.')}
      <div class="card"><h3 style="margin-bottom:4px">New session: level window</h3><p class="muted small" style="margin-bottom:12px">When open, students can move to their new level from their profile. When closed, a level cannot be changed. ${cfg.levelOpen ? html`<b>It is open${cfg.levelEnds ? ' until ' + cfg.levelEnds : ''}.</b>` : 'It is closed.'}</p>
        <div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="lvl-save" novalidate><div class="grid2"><label class="field"><span>Last day (optional)</span><input name="ends" type="date" value="${cfg.levelEnds || ''}"></label>
          <label class="check small" style="align-self:end;margin-bottom:12px"><input type="checkbox" name="notify"> Notify students when I open it</label></div>
          <div class="row gap-s"><button class="btn primary" type="submit" name="open" value="1">${cfg.levelOpen ? 'Update window' : 'Open the window'}</button>${cfg.levelOpen ? html`<button class="btn ghost" data-action="lvl-close" type="button">Close it</button>` : ''}</div></form></div>
      <div class="card" style="margin-top:16px"><h3 style="margin-bottom:4px">Transfer list</h3><p class="muted small" style="margin-bottom:10px">${d.listCount ? d.listCount + ' matric numbers are on the published list. ' : ''}Paste the list, one student per line: <span class="mono">matric, department, level (optional)</span>. Students who applied are moved automatically.</p>
        <div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="tr-publish" novalidate><label class="field"><span class="sr">List</span><textarea name="text" class="code" rows="6" placeholder="UG/21/0007, Biochemistry, 200&#10;UG/21/0012, Medical Laboratory Science"></textarea></label>
          <div id="tr-preview" class="small muted" style="margin-bottom:8px"></div>
          <label class="check small" style="margin-bottom:10px"><input type="checkbox" name="ignoreBad"> Skip lines that cannot be read</label>
          <div class="row gap-s"><button class="btn ghost" data-action="tr-preview" type="button">Check the list</button><button class="btn primary" type="submit">Publish and move students</button></div></form>
        <p class="tiny muted" style="margin-top:8px">${d.listOut ? 'The list is out: students not on it can request a department change.' : 'Requests open once you publish a list.'} ${d.listOut ? html`<button class="btn ghost small" data-action="tr-listout" data-open="0" type="button">Close requests</button>` : ''}</p></div>
      <h3 style="margin:24px 0 10px">Department change requests</h3>
      ${d.requests.length ? html`<div class="card" style="padding:0;overflow:hidden">${d.requests.map((r) => html`<div class="cm"><div class="cm-top"><b>${r.username}</b><span class="tiny muted">${dn2(r.fromDepartmentId)} → <b>${r.toName}</b></span><span class="tiny muted">${ago(r.createdAt)}</span></div><p>${r.reason}</p>
        <div class="actions"><button class="btn primary small" data-action="tr-approve" data-id="${r.id}" type="button">${icon('check', 15)} Approve and move</button><button class="btn ghost small" data-action="tr-reject" data-id="${r.id}" type="button">Decline</button></div></div>`)}</div>` : empty('check', 'No requests waiting', 'Requests show here when students ask for a department change.')}
      ${d.decided.length ? html`<h3 style="margin:24px 0 10px">Recently decided</h3><div class="card flat"><ol class="lb">${d.decided.map((r) => html`<li><span class="grow"><b>${r.username}</b> → ${r.toName}<br><span class="tiny muted">${r.status}${r.note ? ' · ' + r.note : ''}</span></span><span class="${r.status === 'approved' ? 'chip good' : 'chip bad'}">${r.status}</span></li>`)}</ol></div>` : ''}
      <h3 style="margin:24px 0 10px">Students who applied for a transfer (${d.declared.length})</h3>
      ${d.declared.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Student</th><th>Matric number</th><th>Status</th><th>Now in</th><th></th></tr></thead><tbody>${d.declared.map((r) => html`<tr><td><b>${r.username}</b></td><td class="mono">${r.matric}</td><td><span class="${st[r.status] || 'chip'}">${r.status}</span></td><td>${r.movedTo ? dName(r.movedTo) : dn2(r.fromDepartmentId)}</td><td><button class="btn ghost small icon" data-action="tr-del" data-id="${r.id}" type="button" aria-label="Remove">${icon('trash', 16)}</button></td></tr>`)}</tbody></table></div>` : empty('users', 'No applications yet', 'Students enter their matric number on their profile when they have applied for a transfer.')}`;
  },

  async materials() {
    await loadAcad(); const list = await api('GET', '/api/admin/materials'); A.cache.materials = list;
    return html`${head('Resources',plural(list.length, 'resource') + '. Notes, past questions, slides, videos and links.', html`<button class="btn ghost" data-action="mat-bulk" type="button">${icon('upload', 18)} Bulk upload</button> <button class="btn primary" data-action="mat-new" type="button">${icon('plus', 18)} Add resource</button>`)}
      ${list.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Title</th><th>For</th><th>Type</th><th>Status</th><th></th></tr></thead><tbody>${list.map((m) => html`<tr><td><b>${m.title}</b><br><span class="tiny muted">${m.fileName || m.link || 'Notes only'}</span></td><td><span class="chip">${m.scope === 'department' ? dName(m.departmentId) || 'Department' : m.scope === 'faculty' ? fName(m.facultyId) || 'Faculty' : m.scope === 'university' ? 'Whole university' : ''}</span>${m.scope ? '' : codeTags(m)}</td><td>${kindLabel[m.kind] || m.kind}</td>
        <td>${m.paid ? html`<span class="chip brand">${naira(m.price)}</span> ` : ''}${m.pinned ? html`<span class="chip brand">Pinned</span> ` : ''}${m.publishAt ? html`<span class="chip brand">Goes live ${whenLabel(m.publishAt)}</span>` : m.hidden ? html`<span class="chip grey">Hidden</span>` : html`<span class="chip good">Live</span>`}</td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="mat-pin" data-id="${m.id}" type="button" title="${m.pinned ? 'Unpin' : 'Pin to top'}" aria-label="${m.pinned ? 'Unpin' : 'Pin'}">${icon('pin', 17)}</button>
        <button class="btn ghost small icon" data-action="mat-hide" data-id="${m.id}" type="button" title="${m.hidden ? 'Show' : 'Hide'}" aria-label="${m.hidden ? 'Show' : 'Hide'}">${icon(m.hidden ? 'eye' : 'eyeoff', 17)}</button>
        <button class="btn ghost small icon" data-action="mat-edit" data-id="${m.id}" type="button" title="Edit" aria-label="Edit ${m.title}">${icon('edit', 17)}</button>
        <button class="btn ghost small icon" data-action="mat-del" data-id="${m.id}" type="button" title="Delete" aria-label="Delete ${m.title}">${icon('trash', 17)}</button></div></td></tr>`)}</tbody></table></div>` : empty('book', 'No resources yet', 'Add your first study resource.')}`;
  },

  async sponsors() {
    await loadAcad(); const d = await api('GET', '/api/admin/sponsors'); A.cache.sponsors = d.list;
    const aud = (x) => (x.departmentId ? dName(x.departmentId) : x.facultyId ? fName(x.facultyId) : 'Everyone') + (x.level ? ' · ' + x.level + ' level' : '');
    const today = todayKey(); const state = (x) => (!x.enabled ? ['grey', 'Off'] : x.start && today < x.start ? ['brand', 'Scheduled'] : x.end && today > x.end ? ['grey', 'Ended'] : ['good', 'Live']);
    return html`${head('Sponsorship', 'Sponsored cards shown to students on the home page and the Library. You choose who sees each one.', html`<button class="btn ${d.on ? 'ghost' : 'primary'}" data-action="sp-master" data-on="${d.on ? '0' : '1'}" type="button">${d.on ? 'Turn all sponsor cards off' : 'Turn sponsor cards on'}</button> <button class="btn primary" data-action="sp-new" type="button">${icon('plus', 18)} Add sponsor card</button>`)}
      ${d.on ? '' : html`<div class="alert warning" style="margin-bottom:14px">All sponsor cards are switched off, so students see none of them.</div>`}
      ${d.list.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Sponsor</th><th>Shown to</th><th>Where</th><th>Dates</th><th class="num">Views</th><th class="num">Clicks</th><th>Status</th><th></th></tr></thead><tbody>${d.list.map((x) => { const st = state(x); return html`<tr><td><b>${x.name}</b><br><span class="tiny muted">${x.headline}</span></td><td>${aud(x)}</td><td>${{ home: 'Home', library: 'Library', both: 'Home and Library' }[x.placement]}</td><td class="tiny">${x.start || 'now'} to ${x.end || 'no end'}</td><td class="num">${x.views || 0}</td><td class="num">${x.clicks || 0}${x.views ? html` <span class="tiny muted">(${Math.round(((x.clicks || 0) / x.views) * 100)}%)</span>` : ''}</td><td><span class="chip ${st[0]}">${st[1]}</span></td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="sp-toggle" data-id="${x.id}" type="button" title="${x.enabled ? 'Switch off' : 'Switch on'}" aria-label="${x.enabled ? 'Switch off' : 'Switch on'} ${x.name}">${icon(x.enabled ? 'eyeoff' : 'eye', 17)}</button>
        <button class="btn ghost small icon" data-action="sp-edit" data-id="${x.id}" type="button" title="Edit" aria-label="Edit ${x.name}">${icon('edit', 17)}</button>
        <button class="btn ghost small icon" data-action="sp-del" data-id="${x.id}" type="button" title="Delete" aria-label="Delete ${x.name}">${icon('trash', 17)}</button></div></td></tr>`; })}</tbody></table></div>` : empty('star', 'No sponsor cards yet', 'Add one when a business or school wants to reach your students.')}`;
  },

  async packs() {
    await loadAcad(); const list = await api('GET', '/api/admin/packs'); A.cache.packs = list;
    return html`${head('Semester packs', 'Bundle several paid notes and quizzes at one price, for example a 200L First Semester Pack.', html`<button class="btn primary" data-action="pk-new" type="button">${icon('plus', 18)} New pack</button>`)}
      ${list.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Pack</th><th>For</th><th class="num">Items</th><th class="num">Price</th><th class="num">Separately</th><th>Status</th><th></th></tr></thead><tbody>${list.map((x) => html`<tr><td><b>${x.name}</b><br><span class="tiny muted">${x.description || ''}</span></td><td>${x.departmentId ? dName(x.departmentId) : 'Everyone'}${x.level ? ' · ' + x.level + ' level' : ''}</td><td class="num">${x.itemIds.length}</td><td class="num">${naira(x.price)}</td><td class="num">${naira(x.value)}</td><td>${x.enabled ? html`<span class="chip good">On sale</span>` : html`<span class="chip grey">Off</span>`}</td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="pk-toggle" data-id="${x.id}" type="button" title="${x.enabled ? 'Take off sale' : 'Put on sale'}" aria-label="${x.enabled ? 'Take off sale' : 'Put on sale'} ${x.name}">${icon(x.enabled ? 'eyeoff' : 'eye', 17)}</button>
        <button class="btn ghost small icon" data-action="pk-edit" data-id="${x.id}" type="button" title="Edit" aria-label="Edit ${x.name}">${icon('edit', 17)}</button>
        <button class="btn ghost small icon" data-action="pk-del" data-id="${x.id}" type="button" title="Delete" aria-label="Delete ${x.name}">${icon('trash', 17)}</button></div></td></tr>`)}</tbody></table></div>` : empty('lock', 'No packs yet', 'Make a pack from your paid items so students can buy a whole semester at once.')}`;
  },

  async quizzes() {
    const list = await api('GET', '/api/admin/quizzes'); A.cache.quizzes = list;
    return html`${head('Quizzes', plural(list.length, 'quiz', 'quizzes') + '.', html`<button class="btn primary" data-action="qz-new" type="button">${icon('plus', 18)} New quiz</button>`)}
      ${list.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Quiz</th><th>Course</th><th class="num">Questions</th><th class="num">Attempts</th><th class="num">Avg</th><th>Status</th><th></th></tr></thead><tbody>${list.map((q) => html`<tr><td><b>${q.title}</b></td><td>${codeTags(q)}</td><td class="num">${q.questions.length}</td><td class="num">${q.stats.attempts}</td><td class="num">${q.stats.avgPct === null ? '—' : q.stats.avgPct + '%'}</td>
        <td>${q.paid ? html`<span class="chip brand">${naira(q.price)}</span> ` : ''}${q.publishAt ? html`<span class="chip brand">Goes live ${whenLabel(q.publishAt)}</span>` : q.hidden ? html`<span class="chip grey">Hidden</span>` : html`<span class="chip good">Live</span>`}</td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="qz-hide" data-id="${q.id}" type="button" title="${q.hidden ? 'Show' : 'Hide'}" aria-label="${q.hidden ? 'Show' : 'Hide'} ${q.title}">${icon(q.hidden ? 'eye' : 'eyeoff', 17)}</button>
        <button class="btn ghost small icon" data-action="qz-edit" data-id="${q.id}" type="button" title="Edit" aria-label="Edit ${q.title}">${icon('edit', 17)}</button>
        <button class="btn ghost small icon" data-action="qz-del" data-id="${q.id}" type="button" title="Delete" aria-label="Delete ${q.title}">${icon('trash', 17)}</button></div></td></tr>`)}</tbody></table></div>` : empty('quiz', 'No quizzes yet', 'Create a quiz or paste many questions at once.')}`;
  },

  async events() {
    const list = await api('GET', '/api/admin/events'); A.cache.events = list; const t = todayKey();
    return html`${head('Events', 'Shown on the home page and the Events page.', html`<button class="btn primary" data-action="ev-new" type="button">${icon('plus', 18)} Add event</button>`)}
      ${list.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Event</th><th>When</th><th>Where</th><th></th></tr></thead><tbody>${list.map((e) => html`<tr><td><b>${e.title}</b> ${e.date < t ? html`<span class="chip grey">Past</span>` : ''}</td><td>${eventDate(e).long}${e.time ? ' · ' + e.time : ''}</td><td>${e.location || '—'}</td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="ev-edit" data-id="${e.id}" type="button" aria-label="Edit ${e.title}">${icon('edit', 17)}</button><button class="btn ghost small icon" data-action="ev-del" data-id="${e.id}" type="button" aria-label="Delete ${e.title}">${icon('trash', 17)}</button></div></td></tr>`)}</tbody></table></div>` : empty('calendar', 'No events', 'Add a test, meeting or study session.')}`;
  },

  async election() {
    await loadAcad(); const d = await api('GET', '/api/admin/election'); A.cache.cands = d.candidates; A.cache.positions = d.positions; const c = d.cfg;
    return html`${head('Student elections', 'Campaign pages for one department. Only students of the department you choose can see them.', html`<button class="btn primary" data-action="el-cand-new" type="button">${icon('plus', 18)} Add candidate</button>`)}
      <div class="card" style="max-width:720px;margin-bottom:18px"><div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="el-save" novalidate>
          <label class="check" style="margin-bottom:14px"><input type="checkbox" name="on" ${c.on ? raw('checked') : ''}> Show the campaigns to students</label>
          <label class="field"><span>Title</span><input name="title" maxlength="80" value="${c.title}"></label>
          <div class="grid2"><label class="field"><span>Which department sees it?</span><select name="departmentId"><option value="">Choose…</option>${A.acad.departments.map((x) => html`<option value="${x.id}" ${c.departmentId === x.id ? raw('selected') : ''}>${x.name}</option>`)}</select></label>
          <label class="field"><span>Voting day (optional)</span><input type="date" name="votingDate" value="${c.votingDate || ''}"><small>Students see a countdown to this date.</small></label></div>
          <label class="field"><span>Note under the title (optional)</span><textarea name="note" maxlength="600" placeholder="Voting is organised by the electoral committee. This page only shares information about the candidates.">${c.note || ''}</textarea></label>
          <button class="btn primary" type="submit">Save settings</button></form></div>
      ${d.candidates.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Candidate</th><th>Position</th><th>Level</th><th></th></tr></thead><tbody>${d.candidates.map((x) => html`<tr><td><div class="row gap-s">${x.photo ? html`<img src="/avatars/${x.photo}" alt="" width="36" height="36" style="border-radius:50%;object-fit:cover">` : html`<span class="avatar sm">${initial(x.name)}</span>`}<b>${x.name}</b></div></td><td>${x.position}</td><td>${x.level ? x.level + ' level' : ''}</td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="el-cand-edit" data-id="${x.id}" type="button" aria-label="Edit ${x.name}">${icon('edit', 17)}</button><button class="btn ghost small icon" data-action="el-cand-del" data-id="${x.id}" type="button" aria-label="Delete ${x.name}">${icon('trash', 17)}</button></div></td></tr>`)}</tbody></table></div>` : html`<div class="card"><p class="muted">No candidates yet. Add each candidate with their photo, slogan and manifesto.</p></div>`}`;
  },

  async notice() {
    const n = await api('GET', '/api/admin/notice'); await loadAcad(); const ps = await api('GET', '/api/admin/push/stats'); const sch = await api('GET', '/api/admin/schedule');
    return html`${head('Announcement', 'A banner shown at the top of every page. Leave it empty to hide it.')}
      <div class="card" style="max-width:640px"><div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="notice-save" novalidate><label class="field"><span>Message</span><textarea name="text" maxlength="240" placeholder="e.g. MBH222 test holds on Friday at 10am">${n.text}</textarea><small>Up to 240 characters.</small></label>
        <label class="field"><span>Style</span><select name="level"><option value="info" ${n.level === 'info' ? raw('selected') : ''}>Information (gold)</option><option value="warning" ${n.level === 'warning' ? raw('selected') : ''}>Important (red)</option><option value="success" ${n.level === 'success' ? raw('selected') : ''}>Good news (green)</option></select></label>
        <label class="check small" style="margin-bottom:14px"><input type="checkbox" name="push"> Also send it as a notification to every student's phone</label>
        <div class="row gap-s"><button class="btn primary" type="submit">Publish</button><button class="btn ghost" data-action="notice-clear" type="button">Remove banner</button></div></form></div>
      <div class="card" style="max-width:640px;margin-top:16px"><h3 style="margin-bottom:4px">Send a notification</h3><p class="muted small" style="margin-bottom:12px">${ps.devices} phone${ps.devices === 1 ? '' : 's'} (${ps.students} of ${ps.totalStudents} students) have notifications on.</p>
        <div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="push-send" novalidate><label class="field"><span>Title</span><input name="title" maxlength="80" required placeholder="e.g. Test moved to Friday"></label>
          <label class="field"><span>Message (optional)</span><input name="body" maxlength="160"></label>
          <div class="grid2"><label class="field"><span>Department</span><select name="departmentId"><option value="">Everyone</option>${A.acad.departments.map((d) => html`<option value="${d.id}">${d.name}</option>`)}</select></label>
          <label class="field"><span>Level</span><select name="level"><option value="">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}">${l} level</option>`)}</select></label></div>
          <button class="btn primary" type="submit">${icon('bell', 16)} Send now</button></form></div>
      <div class="card" style="max-width:640px;margin-top:16px"><h3 style="margin-bottom:4px">Schedule for later</h3><p class="muted small" style="margin-bottom:12px">Write it now and it goes out at the time you pick. The site checks every minute.</p>
        <div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="sched-save" novalidate>
          <div class="grid2"><label class="field"><span>What</span><select name="kind" data-change="sched-kind"><option value="notice">Announcement banner</option><option value="push">Notification only</option></select></label>
            <label class="field"><span>Send at</span><input name="at" type="datetime-local" required></label></div>
          <div data-k="notice"><label class="field"><span>Banner message</span><textarea name="text" maxlength="240"></textarea></label><label class="check small" style="margin-bottom:12px"><input type="checkbox" name="push"> Also send it as a notification</label></div>
          <div data-k="push" hidden><label class="field"><span>Title</span><input name="title" maxlength="80"></label><label class="field"><span>Message (optional)</span><input name="body" maxlength="160"></label>
            <div class="grid2"><label class="field"><span>Department</span><select name="departmentId"><option value="">Everyone</option>${A.acad.departments.map((d) => html`<option value="${d.id}">${d.name}</option>`)}</select></label><label class="field"><span>Level</span><select name="slevel"><option value="">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}">${l} level</option>`)}</select></label></div></div>
          <button class="btn primary" type="submit">${icon('clock', 16)} Schedule</button></form>
        ${sch.pending.length ? html`<h4 style="margin:16px 0 8px">Waiting to go out</h4><ol class="lb">${sch.pending.map((x) => html`<li><span class="grow small"><b>${x.kind === 'notice' ? 'Banner' : 'Notification'}</b> · ${fmtDate(x.at, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}<br>${x.kind === 'notice' ? x.text : x.title}</span><button class="icon-btn small-ic" data-action="sched-del" data-id="${x.id}" type="button" aria-label="Cancel">${icon('x', 14)}</button></li>`)}</ol>` : ''}
        ${sch.done.length ? html`<p class="tiny muted" style="margin-top:12px">Recently sent: ${sch.done.map((x) => (x.kind === 'notice' ? x.text : x.title).slice(0, 30)).join(' · ')}</p>` : ''}</div>`;
  },

  async uploads() {
    await loadAcad(); const d = await api('GET', '/api/admin/uploads');
    const row = (m, review) => html`<div class="cm"><div class="cm-top"><b>${m.title}</b>${codeTags(m)}<span class="tiny muted">${kindLabel[m.kind] || 'Resource'} · by ${m.by || 'student'} · ${ago(m.addedAt)}</span>${review ? '' : html`<span class="chip ${m.status === 'approved' ? 'good' : 'bad'}">${m.status}</span>`}</div>
      ${m.note ? html`<p>${m.note}</p>` : ''}${m.reason ? html`<p class="tiny muted">Reason: ${m.reason}</p>` : ''}
      ${review ? html`<div class="actions">${m.fileId ? html`<a class="btn ghost small" href="/files/${m.fileId}" target="_blank" rel="noopener">${icon('eye', 15)} Open file</a>` : ''}${m.link ? html`<a class="btn ghost small" href="${m.link}" target="_blank" rel="noopener noreferrer nofollow">${icon('link', 15)} Link</a>` : ''}
        <button class="btn primary small" data-action="up-approve" data-id="${m.id}" type="button">${icon('check', 15)} Approve</button><button class="btn ghost small" data-action="up-reject" data-id="${m.id}" data-title="${m.title}" type="button">Reject</button></div>` : ''}</div>`;
    return html`${head('Student uploads', 'Notes and past questions shared by students. Class reps review their own class; you can review anything.')}
      <div class="card" style="padding:0;overflow:hidden">${d.pending.length ? d.pending.map((m) => row(m, true)) : html`<div style="padding:8px">${empty('check', 'Nothing waiting', 'New uploads will appear here.')}</div>`}</div>
      ${d.recent.length ? html`<h3 style="margin:24px 0 10px">Recently reviewed</h3><div class="card" style="padding:0;overflow:hidden">${d.recent.map((m) => row(m, false))}</div>` : ''}`;
  },

  async ask() {
    const d = await api('GET', '/api/admin/ai'); const s = d.settings; const un = await api('GET', '/api/admin/units' + (A.unitUser ? '?username=' + encodeURIComponent(A.unitUser) : '')).catch(() => ({ packs: [], recent: [], sold: { count: 0, units: 0, naira: 0 }, found: null }));
    const k = (ic, n, l, sub) => html`<div class="kpi">${icon(ic, 22)}<b>${n}</b><span>${l}</span>${sub ? html`<div class="tiny muted">${sub}</div>` : ''}</div>`;
    const used = s.capUsd > 0 ? Math.min(100, Math.round((d.spentUsd / s.capUsd) * 100)) : 100;
    const state = !d.keySet ? ['bad', 'Not connected', 'Add ' + d.keyName + ' on Render (Environment) to switch it on. Students do not see the button until then.']
      : d.killed ? ['bad', 'Switched off on Render', 'AI_ENABLED is 0 on Render. Remove it or set it to 1 to turn ' + (s.name || 'Lumi') + ' on.']
      : !s.enabled ? ['bad', 'Switched off here', 'Tick “' + (s.name || 'Lumi') + ' is on” below and save to turn it back on.']
      : d.restingNow ? ['bad', 'Resting until next month', 'This month’s spending cap has been reached. Raise the cap below if you want it back now.']
      : ['good', 'On', 'Students can ask questions about the notes they open.'];
    const fbRow = (f) => html`<div class="cm"><div class="cm-top"><span class="chip ${f.rating === 'report' ? 'bad' : 'grey'}">${f.rating === 'report' ? 'Reported' : 'Not helpful'}</span><b>${f.title || 'A note'}</b><span class="tiny muted">by ${f.username} · ${ago(f.at)}</span></div>
      <p class="small"><b>Question:</b> ${f.question}</p><details><summary class="small">See the answer</summary><p class="small muted" style="white-space:pre-wrap">${f.answer}</p></details>${f.note ? html`<p class="why">${f.note}</p>` : ''}
      <div class="actions"><button class="btn ghost small" data-action="ask-fb-del" data-id="${f.id}" type="button">Dismiss</button></div></div>`;
    return html`${head('AI helper: ' + (s.name || 'Lumi'), 'The study helper students talk to: in every PDF note, in the AI tab and on voice calls. It answers from the pages a student is reading.')}
      <div class="card" style="max-width:760px;margin-bottom:16px"><span class="chip ${state[0]}">${state[1]}</span> <span class="small muted">${state[2]}</span></div>
      ${d.lastError ? html`<div class="card" style="max-width:760px;margin-bottom:16px;border-color:var(--bad)"><b>${d.vendor} reported a problem ${ago(d.lastError.at)}</b><p class="small" style="margin:6px 0">${d.settings.provider === 'gemini'
        ? (/quota|exhaust|rate/i.test(d.lastError.message) ? 'Google’s free limit has been reached, so students cannot get answers for now. Limits reset every day at midnight Pacific time. Turning on billing in Google AI Studio raises them.' : 'Students are not getting answers. Check GEMINI_API_KEY and the model name on Render.')
        : (/credit|billing|balance/i.test(d.lastError.message) ? 'Your Anthropic account has no credit left, so students cannot get answers. Add credits in the Claude Console (Settings → Billing), and this message clears itself after the next successful answer.' : 'Students are not getting answers. Check ANTHROPIC_API_KEY and the model name on Render.')}</p><p class="tiny muted">${d.vendor} said: ${d.lastError.message}</p></div>` : ''}
      <div class="k-grid">${k('chat', d.questions.toLocaleString('en-NG'), 'Questions this month', d.month)}${k('chart', '$' + d.spentUsd.toFixed(2), 'Spent this month', 'of $' + s.capUsd + ' cap (' + used + '%)')}${k('users', d.today.students, 'Students today', d.today.questions + ' questions')}${k('thumbup', d.feedback.up, 'Thumbs up', d.feedback.down + ' down · ' + d.feedback.report + ' reported')}</div>
      <div class="card" style="max-width:760px;margin:16px 0"><h3 style="margin-bottom:4px">Settings</h3><p class="muted small" style="margin-bottom:12px">Changes work straight away. Model: <b>${d.model}</b>. ${d.vendor}’s own billing page shows the real bill; trust it over the estimate here.</p>
        <div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="ask-save" novalidate>
          <label class="check" style="margin-bottom:12px"><input type="checkbox" name="enabled" ${s.enabled ? raw('checked') : ''}> ${s.name || 'Lumi'} is on</label>
          <label class="field"><span>Name of the study helper</span><input name="name" maxlength="20" value="${s.name || 'Lumi'}" autocomplete="off"><small>Students see this name in the AI tab, on voice calls and on the button inside notes. 2 to 20 letters or numbers. Changes work straight away.</small></label>
          <label class="field"><span>Which AI answers</span><select name="provider"><option value="claude" ${s.provider === 'claude' ? raw('selected') : ''}>Claude (Anthropic)</option><option value="gemini" ${s.provider === 'gemini' ? raw('selected') : ''}>Gemini (Google)</option></select><small>Claude key on Render: ${d.keys.claude ? 'found' : 'missing (ANTHROPIC_API_KEY)'}. Gemini key on Render: ${d.keys.gemini ? 'found' : 'missing (GEMINI_API_KEY)'}. Models: ${d.models.claude} and ${d.models.gemini}. On Google’s free tier, Google may use questions and note text to improve its products; turn on billing in Google AI Studio to stop that. Students see which company gets their question.</small></label>
          <div class="grid2"><label class="field"><span>Questions a day: students with a semester pass</span><input name="passDaily" type="number" inputmode="numeric" min="1" max="200" value="${s.passDaily}"></label>
          <label class="field"><span>Questions a day: students who bought a note or pack</span><input name="buyerDaily" type="number" inputmode="numeric" min="0" max="200" value="${s.buyerDaily}"><small>Anyone who has bought any paid item, but has no semester pass.</small></label>
          <label class="field"><span>Free questions a day: everyone else</span><input name="freeDaily" type="number" inputmode="numeric" min="0" max="50" value="${s.freeDaily}"><small>0 means only pass holders can ask. A few free questions is a taste that sells the pass.</small></label></div>
          <label class="field"><span>Monthly spending cap (US dollars)</span><input name="capUsd" type="number" inputmode="decimal" min="0" max="1000" step="0.5" value="${s.capUsd}"><small>It rests by itself when this month’s spend reaches the cap, and comes back next month.</small></label>
          <label class="check small" style="margin-bottom:14px"><input type="checkbox" name="paidNotes" ${s.paidNotes ? raw('checked') : ''}> Let students use it on paid notes they can open</label>
          <button class="btn primary" type="submit">Save settings</button></form></div>
      <h3 style="margin:24px 0 10px">Units (top-ups)</h3>
      <div class="card" style="max-width:760px;margin-bottom:16px"><p class="muted small" style="margin-bottom:12px">Students use their free turns for the day first, then units. 1 unit is 1 question or lesson step. Units never expire and are not refundable once used. Sold so far: <b>${un.sold.units}</b> units for <b>${naira(un.sold.naira)}</b> (${un.sold.count} ${un.sold.count === 1 ? 'purchase' : 'purchases'}).</p>
        <div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="units-save" novalidate>
          ${un.packs.map((p, n) => html`<div class="grid3 unit-row"><label class="field"><span>Pack ${n + 1} name</span><input name="name${n}" maxlength="30" value="${p.name}"></label><label class="field"><span>Units</span><input name="units${n}" type="number" inputmode="numeric" min="1" max="10000" value="${p.units}"></label><label class="field"><span>Price (₦)</span><input name="price${n}" type="number" inputmode="numeric" min="50" max="500000" value="${p.price}"></label><input type="hidden" name="id${n}" value="${p.id}"></div>`)}
          <div class="grid3 unit-row" style="margin-top:6px"><label class="field"><span>Voice call: units per reply</span><input name="callCost" type="number" inputmode="numeric" min="1" max="20" value="${un.call.callCost}"></label><label class="field" style="justify-content:end"><span>Voice calls</span><select name="callOn"><option value="1" ${un.call.callOn ? 'selected' : ''}>On</option><option value="0" ${un.call.callOn ? '' : 'selected'}>Off</option></select></label></div>
          <p class="tiny muted" style="margin:0 0 10px">A voice call is paid for with units only. Free daily turns do not cover it.</p>
          <button class="btn primary" type="submit">Save</button></form></div>
      <div class="card" style="max-width:760px;margin-bottom:16px"><h3 style="margin-bottom:4px">Look up or add units for a student</h3><p class="muted small" style="margin-bottom:12px">Use this to fix a complaint, for example a payment that went through but did not add units.</p>
        <div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="units-find" novalidate class="row gap-s wrap-r" style="align-items:end"><label class="field grow" style="margin:0"><span>Username</span><input name="username" value="${A.unitUser || ''}" autocomplete="off"></label><button class="btn ghost" type="submit">Look up</button></form>
        ${un.found ? html`<div style="margin-top:14px"><p><b>${un.found.username}</b> has <b>${un.found.balance}</b> units (bought ${un.found.bought} in all).</p>
          ${un.found.log.length ? html`<ol class="lb" style="margin:8px 0">${un.found.log.map((x) => html`<li><span class="grow small">${x.why}<br><span class="tiny muted">${fmtDate(x.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span><b>${x.n > 0 ? '+' + x.n : x.n}</b></li>`)}</ol>` : ''}
          <form data-submit="units-grant" novalidate class="row gap-s wrap-r" style="align-items:end"><input type="hidden" name="username" value="${un.found.username}"><label class="field" style="margin:0"><span>Add units</span><input name="units" type="number" inputmode="numeric" min="1" max="5000" placeholder="e.g. 20"></label><label class="field grow" style="margin:0"><span>Note (optional)</span><input name="note" maxlength="60"></label><button class="btn primary" type="submit">Add</button></form></div>` : ''}</div>
      ${un.recent.length ? html`<div class="tbl-wrap" style="margin-bottom:16px"><table><thead><tr><th>Student</th><th>Pack</th><th class="num">Amount</th><th>Status</th><th>When</th></tr></thead><tbody>${un.recent.map((p) => html`<tr><td>${p.username}</td><td>${p.title}</td><td class="num">${naira(p.amount)}</td><td><span class="chip ${p.status === 'paid' ? 'good' : 'grey'}">${p.status}</span></td><td class="tiny">${fmtDate(p.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td></tr>`)}</tbody></table></div>` : ''}
      <h3 style="margin:24px 0 10px">Answers students rated badly</h3>
      <div class="card" style="padding:0;overflow:hidden">${d.feedback.recent.length ? d.feedback.recent.map(fbRow) : html`<div style="padding:8px">${empty('check', 'Nothing to check', 'Thumbs-down votes and reports on answers appear here.')}</div>`}</div>`;
  },

  async payments() {
    const d = await api('GET', '/api/admin/payments');
    const label = { paid: ['Paid', 'brand'], pending: ['Waiting', 'grey'], failed: ['Failed', 'grey'], cancelled: ['Not completed', 'grey'], mismatch: ['Check amount', 'grey'] };
    return html`${head('Online payments', 'Payments made through Paystack. A paid item or pass is unlocked automatically. “Waiting” means the student has not finished paying yet.')}
      ${d.payments.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Student</th><th>For</th><th>Amount</th><th>Status</th><th>When</th><th></th></tr></thead><tbody>${d.payments.map((p) => html`<tr><td><b>${p.username}</b><br><span class="tiny muted">${p.id}</span></td><td>${p.title}${p.note ? html`<br><span class="tiny muted">${p.note}</span>` : ''}</td><td>₦${Number(p.amount).toLocaleString('en-NG')}</td><td><span class="chip ${(label[p.status] || ['', 'grey'])[1]}">${(label[p.status] || [p.status])[0]}</span></td><td class="small">${fmtDate(p.paidAt || p.createdAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td><td>${p.status !== 'paid' ? html`<button class="btn ghost small" data-action="pay-check" data-id="${p.id}" type="button">Check again</button>` : ''}</td></tr>`)}</tbody></table></div>` : html`<div class="card">${empty('lock', 'No online payments yet', 'They will appear here once students start paying through Paystack.')}</div>`}`;
  },

  async reports() {
    const d = await api('GET', '/api/admin/reports');
    const row = (r, open) => html`<div class="cm rp"><div class="cm-top"><span class="chip ${r.type === 'site' ? 'grey' : 'brand'}">${r.type === 'question' ? 'Quiz question' : r.type === 'material' ? 'Resource' : 'Site'}</span><span class="chip">${reasonLabel(r.reason)}</span>${r.course ? html`<span class="chip">${r.course}</span>` : ''}<span class="tiny muted">by ${r.username} · ${ago(r.at)}</span></div>
      ${r.refTitle ? html`<p><b>${r.refTitle}</b>${r.type === 'question' ? html` · question ${r.qIndex + 1}` : ''}</p>` : ''}
      ${r.qText ? html`<p class="small muted">“${r.qText}”</p>` : ''}
      <p class="why">${r.message}</p>${r.note ? html`<p class="tiny muted">Your note: ${r.note}</p>` : ''}
      <div class="actions">${open ? html`<button class="btn primary small" data-action="rp-resolve" data-id="${r.id}" type="button">${icon('check', 15)} Mark as fixed</button>` : ''}<button class="btn ghost small" data-action="rp-del" data-id="${r.id}" type="button">Delete</button></div></div>`;
    return html`${head('Reports', 'Problems students flagged: wrong answers, broken files and site issues. Marking one fixed sends the student a thank-you notification.')}
      <div class="card" style="padding:0;overflow:hidden">${d.open.length ? d.open.map((r) => row(r, true)) : html`<div style="padding:8px">${empty('check', 'No open reports', 'Nothing needs your attention.')}</div>`}</div>
      ${d.done.length ? html`<h3 style="margin:24px 0 10px">Recently fixed</h3><div class="card" style="padding:0;overflow:hidden">${d.done.map((r) => row(r, false))}</div>` : ''}`;
  },

  async timetable() {
    await loadAcad(); const list = await api('GET', '/api/admin/timetable');
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    return html`${head('Timetable and exams', 'Classes, exams and tests for any class. Class reps can also post for their own class.', html`<button class="btn ghost small" data-action="tt-scan" type="button">${icon('upload', 16)} From photo</button> <button class="btn primary small" data-action="tt-add" type="button">${icon('plus', 16)} Add</button>`)}
      ${list.length ? html`<div class="tbl-wrap"><table><thead><tr><th>What</th><th>When</th><th>Class</th><th>By</th><th></th></tr></thead><tbody>${list.map((x) => html`<tr><td><b>${x.title}</b><br><span class="chip ${x.kind === 'exam' ? 'bad' : 'grey'}">${x.kind}</span> ${x.course ? html`<span class="chip">${x.course}</span>` : ''}</td>
        <td>${x.kind === 'class' ? days[x.day - 1] : fmtDate(x.date + 'T00:00:00')}${x.start ? html`<br><span class="tiny muted">${x.start}${x.end ? ' – ' + x.end : ''}${x.venue ? ' · ' + x.venue : ''}</span>` : ''}</td>
        <td>${x.departmentId ? dName(x.departmentId) : 'Everyone'}${x.level ? html`<br><span class="tiny muted">${x.level} level</span>` : ''}</td><td>${x.byName || ''}</td>
        <td><div class="actions"><button class="btn ghost small icon" data-action="tt-del" data-id="${x.id}" type="button" aria-label="Delete ${x.title}">${icon('trash', 16)}</button></div></td></tr>`)}</tbody></table></div>` : empty('clock', 'Nothing posted', 'Add the first class, exam or test.')}`;
  },

  async chat() {
    const { rooms, muted } = await api('GET', '/api/admin/chat/rooms'); A.cache.chatRooms = rooms; A.cache.muted = muted;
    if (!rooms.find((r) => r.id === A.chatRoom)) { const rep = rooms.find((r) => r.reported); A.chatRoom = (rep || rooms[0]).id; }
    const room = rooms.find((r) => r.id === A.chatRoom);
    const d = await api('GET', '/api/admin/chat/messages?room=' + encodeURIComponent(room.id));
    const mutedIds = new Set(muted.map((u) => u.id));
    const totalRep = rooms.reduce((a, r) => a + r.reported, 0);
    return html`${head('Chat', totalRep ? plural(totalRep, 'reported message') + ' waiting for review.' : 'Watch the rooms, remove messages, mute people and post notices.', html`<button class="btn ghost small" data-action="chat-new" type="button">${icon('plus', 16)} New room</button>`)}
      <div class="toolbar"><label class="field" style="margin:0;min-width:min(100%,320px)"><span class="sr">Room</span><select data-change="chat-room">${rooms.map((r) => html`<option value="${r.id}" ${r.id === room.id ? raw('selected') : ''}>${r.name}${r.reported ? ' ⚑ ' + r.reported : ''} (${r.count})</option>`)}</select></label>
        <span class="tiny muted">${d.online} online now</span><span style="flex:1"></span>
        <button class="btn ghost small" data-action="reload" type="button">${icon('refresh', 15)} Refresh</button>
        ${room.kind === 'custom' ? html`<button class="btn ghost small" data-action="chat-edit" data-id="${room.customId}" type="button">${icon('edit', 15)} Edit room</button><button class="btn ghost small" data-action="chat-rmroom" data-id="${room.customId}" data-name="${room.name}" type="button">${icon('trash', 15)} Delete room</button>` : ''}
        ${room.count && room.kind !== 'dmreports' ? html`<button class="btn danger small" data-action="chat-clear" type="button">Clear room</button>` : ''}</div>
      <div class="card" style="padding:0;overflow:hidden">${d.messages.length ? html`<div class="chat-admin">${d.messages.slice().reverse().map((m) => html`<div class="cm ${m.reports ? 'flag' : ''}">
        <div class="cm-top"><b>${m.name}</b>${m.admin ? html` <span class="chip">Admin</span>` : ''}<span class="tiny muted">${fmtDate(m.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>${m.reports ? html`<span class="chip bad">${icon('flag', 13)} ${plural(m.reports, 'report')}</span>` : ''}</div>
        <p>${m.text}</p>
        <div class="actions"><button class="btn ghost small" data-action="chat-del" data-id="${m.id}" data-room="${m.room || ''}" type="button">${icon('trash', 15)} Delete</button>${m.reports ? html`<button class="btn ghost small" data-action="chat-dismiss" data-id="${m.id}" data-room="${m.room || ''}" type="button">Dismiss reports</button>` : ''}${m.admin ? '' : html`<button class="btn ghost small" data-action="chat-mute" data-id="${m.uid}" data-name="${m.name}" data-state="${mutedIds.has(m.uid) ? 1 : 0}" type="button">${mutedIds.has(m.uid) ? 'Unmute' : 'Mute'} ${m.name}</button>`}</div></div>`)}</div>` : html`<div style="padding:8px">${empty('chat', 'No messages yet', 'Messages show up here as students chat.')}</div>`}</div>
      ${room.kind === 'dmreports' ? html`<p class="tiny muted" style="margin-top:12px">Personal chats are private. You only see a personal message here after a student reports it.</p>` : html`<div class="card" style="margin-top:16px"><h3 style="margin-bottom:8px">Post as admin</h3><div class="msg alert bad" hidden role="alert"></div>
        <form data-submit="chat-post" novalidate class="row gap-s"><label class="field" style="flex:1;margin:0"><span class="sr">Message</span><input name="text" maxlength="600" placeholder="Message to ${room.name}" autocomplete="off" required></label><button class="btn primary" type="submit">${icon('send', 16)} Send</button></form></div>`}
      ${muted.length ? html`<div class="card" style="margin-top:16px"><h3 style="margin-bottom:8px">Muted students</h3><div class="row wrap-r gap-s">${muted.map((u) => html`<span class="chip">${u.username}<button type="button" class="chip-x" data-action="chat-mute" data-id="${u.id}" data-name="${u.username}" data-state="1" aria-label="Unmute ${u.username}">×</button></span>`)}</div></div>` : ''}`;
  },

  async board() {
    const rows = await api('GET', '/api/admin/board');
    return html`${head('Leaderboard', 'Remove a score, or start a fresh season.', (isMaster() ? html`<button class="btn danger" data-action="board-reset" type="button">${icon('refresh', 16)} Reset everything</button>` : ''))}
      ${rows.length ? html`<div class="tbl-wrap"><table><thead><tr><th class="num">#</th><th>Name</th><th>Type</th><th class="num">Points</th><th class="num">Quizzes</th><th></th></tr></thead><tbody>${rows.map((r) => html`<tr><td class="num">${r.rank}</td><td><b>${r.name}</b></td><td>${r.isUser ? html`<span class="chip good">Student</span>` : html`<span class="chip grey">Guest</span>`}</td><td class="num">${r.points}</td><td class="num">${r.done}</td>
        <td><div class="actions"><button class="btn ghost small" data-action="board-del" data-id="${r.id}" data-name="${r.name}" type="button">${icon('trash', 16)} Clear scores</button></div></td></tr>`)}</tbody></table></div>` : empty('trophy', 'Nothing on the board', 'Scores appear after students take quizzes.')}`;
  },

  async backup() {
    const b = await api('GET', '/api/admin/backup/status');
    const when = (t) => (t ? ago(t) + ' (' + new Date(t).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) + ')' : 'never');
    return html`${head('Backup', 'Keep a safe copy of your platform outside the website.')}
      <div class="card" style="max-width:760px"><h3 style="margin-bottom:6px">1. Data backup</h3>
        <p class="muted small" style="margin-bottom:10px">Students, scores, resources, quizzes, events, chat, timetables and settings. It is small and quick to download.</p>
        <p class="small" style="margin-bottom:12px">Last downloaded: <b>${when(b.dataAt)}</b> · ${b.students} students</p>
        <a class="btn primary" href="/api/admin/backup/data" download>${icon('download', 17)} Download data backup</a></div>
      <div class="card" style="max-width:760px;margin-top:16px"><h3 style="margin-bottom:6px">2. Files backup</h3>
        <p class="muted small" style="margin-bottom:10px">Every uploaded PDF, image and profile photo, in one zip file. It can be large, so use Wi-Fi if you can.</p>
        <p class="small" style="margin-bottom:12px">Last downloaded: <b>${when(b.filesAt)}</b> · ${b.files} files</p>
        <a class="btn primary" href="/api/admin/backup/files" download>${icon('download', 17)} Download files backup</a></div>
      <div class="card" style="max-width:760px;margin-top:16px"><h3 style="margin-bottom:6px">Restore data</h3>
        <p class="muted small" style="margin-bottom:10px">Choose a data backup file you downloaded earlier. Records in the file are added back, and any record that exists in both is replaced by the backup version. Nothing is deleted.</p>
        <label class="field"><span>Data backup file (.json)</span><input id="bk-file" type="file" accept=".json,application/json"></label>
        <button class="btn ghost" data-action="backup-pick" type="button">${icon('upload', 17)} Restore from this file</button>
        <p class="tiny muted" style="margin-top:10px">To restore the files backup (.zip), or a very large data file, ask your developer to run the restore script that comes with the project.</p></div>
      <div class="card" style="max-width:760px;margin-top:16px"><h3 style="margin-bottom:8px">Keep your backups safe</h3>
        <ul class="small" style="padding-left:18px;line-height:1.7"><li>These files contain student names, matric numbers, scores and password codes. Do not share them or post them in groups.</li><li>Store them somewhere private, such as your own Google Drive or a computer only you use.</li><li>Download a data backup at least once a week, and before any big change.</li></ul></div>`;
  },
  async settings() {
    const [c, ps, pks] = await Promise.all([api('GET', '/api/admin/config'), api('GET', '/api/admin/paystack').catch(() => ({ keyPresent: false })), pk.supported() ? api('GET', '/api/passkey/list?scope=admin').catch(() => ({ list: [] })) : { list: [] }]); A.config = c; const L = c.links;
    const tg = (name, on, title, sub) => html`<label class="toggle-row"><input type="checkbox" name="${name}" ${on ? raw('checked') : ''}><span><b>${title}</b><small class="muted" style="display:block">${sub}</small></span></label>`;
    return html`${head('Site settings', 'Everything students see on the site, in one place.')}
      <form data-submit="settings-save" novalidate style="max-width:760px"><div class="msg alert bad" hidden role="alert"></div>
        <div class="card"><h3 style="margin-bottom:12px">Home page text</h3>
          <div class="grid2"><label class="field"><span>Site name</span><input name="siteName" maxlength="60" value="${c.siteName}"></label><label class="field"><span>Tagline</span><input name="tagline" maxlength="120" value="${c.tagline}"></label></div>
          <label class="field"><span>Motto (small italic line in the footer)</span><input name="motto" maxlength="60" value="${c.motto || ''}"></label>
          ${tg('mottoOn', c.mottoOn !== false, 'Show the motto', 'When off, the motto is kept here but students do not see it.')}
          <label class="field"><span>Hero headline</span><input name="heroTitle" maxlength="90" value="${c.heroTitle}"></label>
          <label class="field"><span>Hero text</span><textarea name="heroText" maxlength="300">${c.heroText}</textarea></label>
          <label class="field"><span>Footer text</span><input name="footerText" maxlength="120" value="${c.footerText}"></label>
          ${tg('footerOn', c.footerOn !== false, 'Show the footer text', 'When off, the text is kept here but students do not see it.')}</div>
        <div class="card" style="margin-top:16px"><h3>Access and features</h3>
          ${tg('registrationOpen', c.registrationOpen, 'Allow new registrations', 'Turn off to stop new accounts being created.')}
          ${tg('requireLogin', c.requireLogin, 'Require login for quizzes', 'When off, guests can take quizzes, but scores are stored per device.')}
          ${tg('chatEnabled', c.chatEnabled, 'Student chat rooms', 'Turns the chat rooms on or off for all students.')}
          ${tg('dmEnabled', c.dmEnabled !== false, 'Personal messages', 'Lets students chat one-to-one. Admins only see messages that a student reports.')}
          ${tg('contribEnabled', c.contribEnabled, 'Student uploads', 'Lets students share notes and past questions. Class reps or admins approve them first.')}
          <label class="field" style="margin-top:10px"><span>Points for each approved upload</span><input name="contribPoints" type="number" min="0" max="500" step="1" value="${c.contribPoints}" style="max-width:140px"></label>
          ${tg('leaderboardEnabled', c.leaderboardEnabled, 'Show the leaderboard', 'Hides rankings everywhere on the site.')}</div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Protecting paid notes</h3><p class="muted small" style="margin-bottom:12px">Every paid page already carries a faint mark with the student's name. These settings add more protection.</p>
          <label class="field"><span>Devices a student can be signed in on at once</span><input name="maxDevices" type="number" min="0" max="5" step="1" value="${c.maxDevices === undefined ? 2 : c.maxDevices}" style="max-width:140px"><small>2 lets a student use a phone and a laptop. A new login signs out the oldest device. 0 means no limit.</small></label>
          ${tg('appEnforce', c.appEnforce, 'Notes marked "App only" open only in the Android app', 'Leave this OFF until the Android app is released. When it is on, students on the website see "Open in the Altidian app" for those notes.')}
          <label class="field" style="margin-top:10px"><span>Link to get the Android app</span><input name="appLink" type="url" maxlength="300" placeholder="https://" value="${c.appLink || ''}"></label></div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Come-back reminders</h3><p class="muted small" style="margin-bottom:12px">Students who have stayed away get one short notification about their own classes: new resources or quizzes in their courses, a quiz to beat, or one they have not tried. Only students who allowed notifications receive it, and they can switch it off.</p>
          ${tg('habitOn', c.habitOn !== false, 'Send review and streak reminders', 'A morning reminder when 3 or more missed questions are due for review, and an evening one when a streak of 2 or more days is about to end. At most one a day per student, and never on top of another reminder.')}
          ${tg('winbackOn', c.winbackOn !== false, 'Send come-back reminders', 'Nobody is reminded until they have been away for the days below, counted from the day this is first turned on.')}
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:10px">
          <label class="field"><span>Days away before the first reminder</span><input name="winbackDays" type="number" min="2" max="30" value="${c.winbackDays || 4}"></label>
          <label class="field"><span>Days between reminders</span><input name="winbackGap" type="number" min="2" max="60" value="${c.winbackGap || 7}"></label>
          <label class="field"><span>Most reminders before they return</span><input name="winbackMax" type="number" min="1" max="10" value="${c.winbackMax || 3}"></label>
          <label class="field"><span>Hour sent (Nigeria time, 6 to 21)</span><input name="winbackHour" type="number" min="6" max="21" value="${c.winbackHour === undefined ? 17 : c.winbackHour}"></label></div>
          <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap"><button class="btn ghost" type="button" data-action="winback-preview">Preview who would get one</button><button class="btn ghost" type="button" data-action="winback-run">Send now</button></div></div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Exam season</h3><p class="muted small" style="margin-bottom:12px">When an exam or test on the timetable is close, students in that class get a reminder every evening about it, and two a day in the last 3 days. Each one names the paper and points to the quiz they should beat.</p>
          ${tg('examBoost', c.examBoost !== false, 'Send extra reminders in exam season', 'Students who turned off daily notifications are never sent these.')}
          <label class="field" style="margin-top:10px"><span>Start this many days before the exam (3 to 30)</span><input name="examWindow" type="number" min="3" max="30" value="${c.examWindow || 14}" style="max-width:140px"></label></div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Study groups</h3><p class="muted small" style="margin-bottom:12px">Every study group has a private chat where members can share pictures. Pictures are removed after 30 days.</p>
          <label class="field"><span>Most students in one study group</span><input name="groupMax" type="number" min="2" max="500" step="1" value="${c.groupMax || 300}" style="max-width:140px"></label></div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Christmas theme</h3><p class="muted small" style="margin-bottom:12px">The Christmas-hat logo, lights, snow, little tree decorations and a one-time “Merry Christmas” pop-up, on every page of the site and this panel.</p>
          ${tg('xmas', c.xmas !== false, 'Show the Christmas theme', 'It stays on until you switch it off here. Students can turn the snow off for themselves.')}</div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Move-over banner</h3><p class="muted small" style="margin-bottom:12px">The "Exam Warriors is now Altidian" banner with a countdown, a first-time welcome pop-up, and a ribbon on the login page. Turn it off when the move is done.</p>
          ${tg('moveOn', c.moveOn, 'Show the move-over banner', 'Stays visible until a week after the countdown day.')}
          ${tg('moveCount', c.moveCount !== false, 'Show the countdown', 'Turn this off to remove the “only on Altidian” countdown but keep the banner. Students still get resources on Telegram as before.')}
          <label class="field" style="margin-top:10px"><span>Countdown day (resources only on Altidian from this day)</span><input name="moveEnds" type="date" value="${c.moveEnds || ''}" style="max-width:200px"></label>
          <label class="field"><span>Banner headline (optional)</span><input name="moveTitle" maxlength="80" placeholder="Exam Warriors is now Altidian" value="${c.moveTitle || ''}"></label>
          <label class="field"><span>Banner text (optional)</span><textarea name="moveText" maxlength="240" placeholder="Same team, same quality. Everything now lives in one place.">${c.moveText || ''}</textarea></label></div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Pay online (Paystack)</h3><p class="muted small" style="margin-bottom:12px">Students pay by card or bank transfer on Paystack's secure page, and the item or semester pass unlocks by itself. The bank-transfer option below stays as a backup.</p>
          <p class="small" style="margin-bottom:10px">${ps.keyPresent ? html`<span class="chip ${ps.mode === 'live' ? 'brand' : 'grey'}">Paystack key found · ${ps.mode === 'live' ? 'LIVE mode (real money)' : 'TEST mode (practice, no real money)'}</span>` : html`<span class="chip grey">No Paystack key yet</span> Add <b>PAYSTACK_SECRET_KEY</b> under Render → Environment, then redeploy.`}</p>
          ${tg('paystackOn', c.paystackOn && ps.keyPresent, 'Let students pay online', ps.keyPresent ? 'Turn this on when you are ready. Students then see a “Pay online” button when they tap Unlock.' : 'Available once the Paystack key is added on Render.')}
          ${ps.webhookUrl ? html`<label class="field" style="margin-top:10px"><span>Webhook address (paste this in Paystack → Settings → API Keys &amp; Webhooks, in both the test and live boxes)</span><input readonly value="${ps.webhookUrl}"></label>` : ''}</div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Pay by bank transfer</h3><p class="muted small" style="margin-bottom:12px">Students see these details when they tap Unlock, transfer the money, then send you proof on WhatsApp (set your WhatsApp link below). You then give them access under Students.</p>
          <div class="grid2"><label class="field"><span>Bank name</span><input name="payBank" maxlength="60" placeholder="e.g. Opay, GTBank" value="${c.payBank || ''}"></label>
          <label class="field"><span>Account number (10 digits)</span><input name="payAccountNumber" inputmode="numeric" maxlength="10" value="${c.payAccountNumber || ''}"></label></div>
          <label class="field"><span>Account name</span><input name="payAccountName" maxlength="80" value="${c.payAccountName || ''}"></label>
          <label class="field"><span>Extra note for students (optional)</span><input name="payNote" maxlength="300" placeholder="e.g. Send proof within 24 hours" value="${c.payNote || ''}"></label></div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Semester pass</h3><p class="muted small" style="margin-bottom:12px">One payment that unlocks every paid note and quiz until the last day below. Mark items as paid, with their own prices, under Materials and Quizzes.</p>
          <div class="grid2"><label class="field"><span>Pass price (naira)</span><input name="passPrice" type="number" inputmode="numeric" min="0" step="1" placeholder="e.g. 2000" value="${c.passPrice || ''}"></label>
          <label class="field"><span>Pass lasts until</span><input name="passEnds" type="date" value="${c.passEnds || ''}"></label></div>
          <label class="field"><span>Offer the pass only to classes with at least this many paid items</span><input name="passMin" type="number" inputmode="numeric" min="1" max="200" step="1" value="${c.passMin || 6}"><small>Paid notes and quizzes in the student’s own department and level. Classes below this number see single notes and packs only.</small></label></div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:6px">Contact support: WhatsApp admins</h3><p class="muted small" style="margin-bottom:12px">Students see one WhatsApp button for each admin under “Contact support”, so either of you can reply. Type the phone number (like 0815 117 9933) or paste a WhatsApp link. Leave both blank to hide WhatsApp there.</p>
          <div class="grid2"><label class="field"><span>Admin 1 name</span><input name="support1Name" maxlength="40" placeholder="e.g. Samuel" value="${c.support1Name || ''}"></label><label class="field"><span>Admin 1 WhatsApp</span><input name="support1Wa" inputmode="tel" placeholder="0815 117 9933" value="${c.support1Wa || ''}"></label>
          <label class="field"><span>Admin 2 name</span><input name="support2Name" maxlength="40" placeholder="e.g. Glorious" value="${c.support2Name || ''}"></label><label class="field"><span>Admin 2 WhatsApp</span><input name="support2Wa" inputmode="tel" placeholder="0803 000 0000" value="${c.support2Wa || ''}"></label></div></div>
        <div class="card" style="margin-top:16px"><h3 style="margin-bottom:12px">Contact links</h3><p class="muted small" style="margin-bottom:12px">Shown in the “Our channels” window (every link you fill in gets a button) and “Contact support”. Leave blank to hide.</p>
          <div class="grid2"><label class="field"><span>WhatsApp channel link</span><input name="whatsapp" inputmode="url" placeholder="https://" value="${L.whatsapp}"></label><label class="field"><span>Telegram link</span><input name="telegram" inputmode="url" placeholder="https://" value="${L.telegram}"></label>
          <label class="field"><span>YouTube channel link</span><input name="youtube" inputmode="url" placeholder="https://www.youtube.com/@…" value="${L.youtube || ''}"></label><label class="field"><span>Instagram link</span><input name="instagram" inputmode="url" placeholder="https://" value="${L.instagram}"></label>
          <label class="field"><span>TikTok link</span><input name="tiktok" inputmode="url" placeholder="https://" value="${L.tiktok || ''}"></label><label class="field"><span>Facebook link</span><input name="facebook" inputmode="url" placeholder="https://" value="${L.facebook || ''}"></label>
          <label class="field"><span>X (Twitter) link</span><input name="x" inputmode="url" placeholder="https://" value="${L.x || ''}"></label><label class="field"><span>Website</span><input name="website" inputmode="url" placeholder="https://" value="${L.website}"></label></div>
          <label class="field"><span>Support email (leave blank to use support@altidian.com.ng)</span><input name="email" type="email" placeholder="support@altidian.com.ng" value="${L.email}"></label></div>
        <div style="margin-top:18px"><button class="btn primary" type="submit">Save settings</button></div></form>
      ${pk.card(pks.list, 'admin')}`;
  },
};

// The courses that match the department and level filters on the Academics page.
const shownCourses = (ac) => ac.courses.filter((c) => (!A.clevel || String(c.level) === String(A.clevel)) && (!A.cdept || !c.departmentIds.length || c.departmentIds.includes(A.cdept)));
function courseTable(ac, deps) {
  const rows = shownCourses(ac); const now = Number(A.acad.currentSemester) || 0;
  if (!rows.length) return empty('book', 'No courses here', 'Add a course, or change the filters.');
  deps = deps || ((c) => (c.departmentIds.length ? c.departmentIds.map(dName).join(', ') : 'All departments'));
  return html`<div class="tbl-wrap"><table><thead><tr><th>Code</th><th>Title</th><th class="num">Level</th><th>Semester</th><th>Taught to</th><th></th></tr></thead><tbody>${rows.map((c) => html`<tr><td><span class="chip">${c.code}</span></td><td>${c.name || '—'}</td><td class="num">${c.level}</td><td>${c.semester ? (c.semester === 1 ? 'First' : 'Second') : html`<span class="muted">Both</span>`}${now && c.semester && c.semester !== now ? html` <span class="chip" title="Not this semester, so it is left out of the question of the day">off for now</span>` : ''}</td><td>${deps(c)}</td>
    <td><div class="actions"><button class="btn ghost small icon" data-action="crs-edit" data-id="${c.id}" type="button" aria-label="Edit ${c.code}">${icon('edit', 16)}</button><button class="btn ghost small icon" data-action="crs-del" data-id="${c.id}" type="button" aria-label="Delete ${c.code}">${icon('trash', 16)}</button></div></td></tr>`)}</tbody></table></div>`;
}
function studentTable(list) {
  const q = A.search.trim().toLowerCase();
  const rows = list.filter((u) => (!q || u.username.toLowerCase().includes(q)) && (!A.dept || u.departmentId === A.dept) && (!A.level || String(u.level) === String(A.level)));
  if (!rows.length) return empty('users', q ? 'No match' : 'No students yet', q ? 'Try another name.' : 'Students show up here after they register.');
  return html`<div class="tbl-wrap"><table><thead><tr><th>Student</th><th>Department</th><th>Rank</th><th class="num">Points</th><th class="num">Quizzes</th><th>Last login</th><th>Access</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((u) => html`<tr>
    <td><div class="row gap-s">${avatar(u.username, u.avatarId, 'sm')}<span><b>${u.username}</b></span></div></td><td>${u.departmentId ? dName(u.departmentId) : html`<span class="muted">Not set</span>`}${u.level ? html`<br><span class="tiny muted">${u.level} level</span>` : ''}</td><td>${u.rank}</td><td class="num">${u.points}</td><td class="num">${u.done}</td><td>${ago(u.lastLoginAt)}</td>
    <td>${u.paidUntil ? html`<span class="chip good">Pass to ${u.paidUntil}</span>` : html`<span class="chip grey">No pass</span>`}${u.unlockedCount ? html`<br><span class="tiny muted">+ ${u.unlockedCount} item${u.unlockedCount === 1 ? '' : 's'}</span>` : ''}</td>
    <td>${u.disabled ? html`<span class="chip bad">Disabled</span>` : html`<span class="chip good">Active</span>`}</td>
    <td class="stu-act"><button class="btn ghost small icon" data-action="stu-menu" type="button" aria-haspopup="true" aria-label="Actions for ${u.username}">${icon('more', 18)}</button>
    <div class="stu-menu-src" hidden><button data-action="stu-view" data-id="${u.id}" type="button">View</button>
    ${isMaster() ? html`<button data-action="stu-access" data-id="${u.id}" type="button">Access</button>` : ''}
    ${isMaster() ? html`<button data-action="stu-edit" data-id="${u.id}" type="button">${icon('edit', 16)} Edit</button>` : ''}
    ${canDo('passwords') ? html`<button data-action="stu-pw" data-id="${u.id}" data-name="${u.username}" type="button">${icon('lock', 16)} Password</button>` : ''}
    ${isMaster() ? html`<button data-action="stu-rep" data-id="${u.id}" type="button">${u.rep ? 'Rep ✓ (remove)' : 'Make rep'}</button>` : ''}
    <button data-action="chat-mute" data-id="${u.id}" data-name="${u.username}" data-state="${u.chatMuted ? 1 : 0}" type="button">${u.chatMuted ? 'Unmute chat' : 'Mute chat'}</button>
    <button data-action="stu-disable" data-id="${u.id}" data-name="${u.username}" data-state="${u.disabled ? 1 : 0}" type="button">${u.disabled ? 'Enable account' : 'Disable account'}</button>
    ${isMaster() ? html`<button class="danger" data-action="stu-del" data-id="${u.id}" data-name="${u.username}" type="button">${icon('trash', 16)} Delete</button>` : ''}</div></td></tr>`)}</tbody></table></div>`;
}

/* ---------- router ---------- */
let token = 0;
async function route() {
  const sec = (location.hash.replace(/^#\/?/, '') || 'overview').split('?')[0];
  const id = views[sec] && allowed(sec) ? sec : firstAllowed();
  const my = ++token;
  mount(root, shell(id));
  const box = document.getElementById('content');
  try {
    const out = await views[id]();
    if (my !== token) return;
    mount(box, out);
  } catch (e) {
    if (my !== token) return;
    if (e instanceof ApiError && e.status === 401) return start();
    mount(box, html`<div class="alert bad">${e.message}</div><button class="btn ghost" data-action="reload" type="button">Try again</button>`);
  }
}
const reload = () => route();

/* ---------- dialogs: resources ---------- */
/* One item, many course codes: tick every course it serves. Students see it under their own class's code. */
const codesOfItem = (x) => (x && Array.isArray(x.courses) && x.courses.length ? x.courses : x && x.course ? [x.course] : []);
const codeTags = (x) => codesOfItem(x).map((c) => html`<span class="chip">${c}</span>`);
const coursePicker = (selected, name = 'courses') => {
  const sel = new Set(selected || []);
  const known = new Set(A.acad.courses.map((c) => c.code));
  const dn = (c) => (c.departmentIds && c.departmentIds.length ? c.departmentIds.map((id) => ((A.acad.departments.find((d) => d.id === id) || {}).name || '')).filter(Boolean).join(', ') : 'all departments');
  const rows = A.acad.courses.slice().sort((a, b) => (sel.has(b.code) - sel.has(a.code)) || a.code.localeCompare(b.code));
  return html`<div class="cpick" data-cpick><span class="lbl">Courses (tick every course this serves)</span>
    <input type="search" class="cpick-q" placeholder="Search by code or name" aria-label="Search courses" autocomplete="off">
    <div class="cpick-list">${[...sel].filter((c) => !known.has(c)).map((c) => html`<label class="check small"><input type="checkbox" name="${name}" value="${c}" checked> ${c} <span class="muted">(not in Academics yet)</span></label>`)}${rows.map((c) => html`<label class="check small" data-q="${(c.code + ' ' + (c.name || '') + ' ' + dn(c)).toLowerCase()}"><input type="checkbox" name="${name}" value="${c.code}" ${sel.has(c.code) ? raw('checked') : ''}> <span><b>${c.code}</b>${c.name ? ' · ' + c.name : ''}<span class="muted tiny"> ${c.level}L, ${dn(c)}</span></span></label>`)}</div>
    <div class="cpick-n tiny muted" aria-live="polite"></div></div>`;
};
const pickedCodes = (form) => [...form.querySelectorAll('input[name=courses]:checked')].map((i) => i.value);
function wirePicker(box) {
  box.querySelectorAll('[data-cpick]').forEach((pk) => {
    const n = pk.querySelector('.cpick-n'); const q = pk.querySelector('.cpick-q');
    const count = () => { const k = pk.querySelectorAll('input:checked').length; n.textContent = k ? k + ' course' + (k === 1 ? '' : 's') + ' ticked' + (k > 1 ? '. One file, one quiz, shown to each class under its own code.' : '.') : 'Tick at least one course.'; };
    pk.addEventListener('change', (e) => { if (e.target.checked && pk.querySelectorAll('input:checked').length > 8) { e.target.checked = false; toast('One item can serve at most 8 courses.', 'bad'); } count(); });
    q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); pk.querySelectorAll('label[data-q]').forEach((l) => { l.hidden = !!t && !l.dataset.q.includes(t); }); });
    count();
  });
}
const courseSelect = (sel) => html`<option value="">Choose a course</option>${A.acad.courses.map((c) => html`<option value="${c.code}" ${c.code === sel ? raw('selected') : ''}>${c.code}${c.name ? ' · ' + c.name : ''} (${c.level}${c.departmentIds.length ? '' : ', all depts'})</option>`)}${sel && !A.acad.courses.some((c) => c.code === sel) ? html`<option value="${sel}" selected>${sel} (not in Academics yet)</option>` : ''}`;
function materialDialog(m) {
  const edit = !!m; const sc = edit && m.scope ? m.scope : 'course';
  const { box, close } = dialog(html`<h3>${edit ? 'Edit resource' : 'Add resource'}</h3><div class="msg alert bad" hidden role="alert"></div>
    <form data-submit="mat-save" novalidate>
      <label class="field"><span>Title</span><input name="title" maxlength="120" required value="${edit ? m.title : ''}" autofocus></label>
      <label class="field"><span>Who is this for?</span><select name="scope" data-change="mat-scope"><option value="course" ${sc === 'course' ? raw('selected') : ''}>Students of one course</option><option value="department" ${sc === 'department' ? raw('selected') : ''}>A whole department (all levels)</option><option value="faculty" ${sc === 'faculty' ? raw('selected') : ''}>A whole faculty (all its departments)</option><option value="university" ${sc === 'university' ? raw('selected') : ''}>The whole university (all faculties)</option></select><small>Department, faculty and university documents appear in Campus documents and are always free.</small></label>
      <div data-sc="department" ${sc === 'department' ? '' : raw('hidden')}><label class="field"><span>Department</span><select name="departmentId"><option value="">Choose a department</option>${A.acad.departments.map((d) => html`<option value="${d.id}" ${edit && m.departmentId === d.id ? raw('selected') : ''}>${d.name} (${fName(d.facultyId)})</option>`)}</select></label></div>
      <div data-sc="faculty" ${sc === 'faculty' ? '' : raw('hidden')}><label class="field"><span>Faculty</span><select name="facultyId"><option value="">Choose a faculty</option>${A.acad.faculties.map((f) => html`<option value="${f.id}" ${edit && m.facultyId === f.id ? raw('selected') : ''}>${f.name}</option>`)}</select></label></div>
      <div class="grid2"><div data-sc="course" style="grid-column:1/-1" ${sc === 'course' ? '' : raw('hidden')}>${coursePicker(edit ? codesOfItem(m) : [])}</div>
      <label class="field"><span>Type</span><select name="kind">${Object.keys(kindLabel).map((k) => html`<option value="${k}" ${edit && m.kind === k ? raw('selected') : ''}>${kindLabel[k]}</option>`)}</select></label></div>
      <label class="field"><span>Notes (optional)</span><textarea name="note" maxlength="8000">${edit ? m.note || '' : ''}</textarea></label>
      <label class="field"><span>Link (optional)</span><input name="link" inputmode="url" placeholder="Paste a YouTube or Google Drive link, or any web link" value="${edit ? m.link || '' : ''}" data-input="mat-link"><small id="mat-link-hint"></small></label>
      <label class="field"><span>File (optional, up to 12 MB)</span><input type="file" name="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.webp,.csv,.txt"><small>${edit && m.fileName ? 'Current file: ' + m.fileName + '. Choose a new one to replace it.' : 'PDF, Word, PowerPoint, Excel, image, CSV or text.'}</small></label>
      ${edit && m.fileId ? html`<label class="check small" style="margin-bottom:14px"><input type="checkbox" name="removeFile"> Remove the current file</label>` : ''}
      ${A.me && !A.me.master ? html`<p class="small muted" style="margin-bottom:14px">Prices and paid status can only be changed by the main admin.</p>` : ''}
      <div class="paid-box" data-sc="course" ${sc === 'course' && (!A.me || A.me.master) ? '' : raw('hidden')} style="margin-bottom:16px"><label class="check"><input type="checkbox" name="paid" ${edit && m.paid ? raw('checked') : ''}> Paid (students must pay to open this)</label>
        <label class="check" style="margin-top:8px"><input type="checkbox" name="appOnly" ${edit && m.appOnly ? raw('checked') : ''}> App only: opens only in the Altidian Android app<small class="muted" style="display:block">Takes effect once you switch on "App only" in Site settings.</small></label>
        <label class="field" style="margin-top:8px"><span>Price in naira</span><input name="price" type="number" inputmode="numeric" min="1" step="1" placeholder="e.g. 500" value="${edit && m.paid ? m.price : ''}"><small>A file on a paid item must be a PDF or an image. Students can only view it, not download it.</small></label></div>
      <div class="row gap wrap-r" style="margin-bottom:16px"><label class="check"><input type="checkbox" name="pinned" ${edit && m.pinned ? raw('checked') : ''}> Pin to top</label><label class="check"><input type="checkbox" name="hidden" ${edit && m.hidden ? raw('checked') : ''}> Hidden from students</label></div>
      <label class="field" style="margin-bottom:16px"><span>Publish later (optional, Nigeria time)</span><input name="publishAt" type="datetime-local" value="${edit && m.publishAt ? lagosLocal(m.publishAt) : ''}"><small class="muted">Leave empty to publish now. It stays hidden until then, then appears and students are told.</small></label>
      ${edit ? '' : html`<label class="check small" style="margin-bottom:14px"><input type="checkbox" name="notify" checked> Send a notification to the students this is for</label>`}
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">${edit ? 'Save changes' : 'Add material'}</button></div></form>`, { wide: true });
  box.querySelector('form').dataset.id = edit ? m.id : '';
  box.querySelector('form').closeFn = close;
  const li = box.querySelector('[name=link]'); if (li) linkHint(li);
  wirePicker(box);
}


function sponsorDialog(x) {
  const edit = !!x; const v = (k, d = '') => (edit && x[k] !== undefined && x[k] !== null ? x[k] : d);
  const { box, close } = dialog(html`<h3>${edit ? 'Edit sponsor card' : 'Add sponsor card'}</h3><div class="msg alert bad" hidden role="alert"></div>
    <form data-submit="sp-save" novalidate>
      <div class="grid2"><label class="field"><span>Sponsor name</span><input name="name" maxlength="60" required value="${v('name')}" autofocus></label>
      <label class="field"><span>Button text</span><input name="buttonLabel" maxlength="24" placeholder="Learn more" value="${v('buttonLabel')}"></label></div>
      <label class="field"><span>Headline</span><input name="headline" maxlength="90" required value="${v('headline')}"></label>
      <label class="field"><span>Short line (optional)</span><textarea name="text" maxlength="220" style="min-height:64px">${v('text')}</textarea></label>
      <label class="field"><span>Link (optional)</span><input name="link" inputmode="url" placeholder="https://" value="${v('link')}"></label>
      <label class="field"><span>Logo (optional, PNG, JPG or WebP, up to 400 KB)</span><input type="file" name="image" accept=".png,.jpg,.jpeg,.webp"></label>
      ${edit && x.imageId ? html`<label class="check small" style="margin-bottom:14px"><input type="checkbox" name="removeImage"> Remove the current logo</label>` : ''}
      <div class="grid2"><label class="field"><span>Show to faculty</span><select name="facultyId"><option value="">Everyone</option>${A.acad.faculties.map((f) => html`<option value="${f.id}" ${v('facultyId') === f.id ? raw('selected') : ''}>${f.name}</option>`)}</select></label>
      <label class="field"><span>or one department</span><select name="departmentId"><option value="">Any department</option>${A.acad.departments.map((d) => html`<option value="${d.id}" ${v('departmentId') === d.id ? raw('selected') : ''}>${d.name}</option>`)}</select></label></div>
      <div class="grid2"><label class="field"><span>Level</span><select name="level"><option value="">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}" ${Number(v('level', 0)) === l ? raw('selected') : ''}>${l} level</option>`)}</select></label>
      <label class="field"><span>Where it shows</span><select name="placement">${[['both', 'Home and Library'], ['home', 'Home page only'], ['library', 'Library only']].map(([k, l]) => html`<option value="${k}" ${v('placement', 'both') === k ? raw('selected') : ''}>${l}</option>`)}</select></label></div>
      <div class="grid2"><label class="field"><span>Starts (optional)</span><input type="date" name="start" value="${v('start')}"></label><label class="field"><span>Ends (optional)</span><input type="date" name="end" value="${v('end')}"></label></div>
      <label class="check" style="margin-bottom:16px"><input type="checkbox" name="enabled" ${!edit || x.enabled ? raw('checked') : ''}> Switched on</label>
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">${edit ? 'Save changes' : 'Add card'}</button></div></form>`, { wide: true });
  box.querySelector('form').dataset.id = edit ? x.id : ''; box.querySelector('form').closeFn = close;
}

async function packDialog(x) {
  const edit = !!x; const v = (k, d = '') => (edit && x[k] !== undefined && x[k] !== null ? x[k] : d);
  const [mats, qzs] = await Promise.all([api('GET', '/api/admin/materials'), api('GET', '/api/admin/quizzes')]);
  const paid = mats.filter((m) => m.paid && !m.scope).map((m) => ({ id: m.id, title: m.title, course: codesOfItem(m).join(' / '), price: m.price, kind: 'Note' })).concat(qzs.filter((q) => q.paid).map((q) => ({ id: q.id, title: q.title, course: q.course, price: q.price, kind: 'Quiz' }))).sort((a, b) => (a.course + a.title).localeCompare(b.course + b.title));
  const have = new Set(v('itemIds', []));
  const { box, close } = dialog(html`<h3>${edit ? 'Edit pack' : 'New pack'}</h3><div class="msg alert bad" hidden role="alert"></div>
    <form data-submit="pk-save" novalidate>
      <label class="field"><span>Pack name</span><input name="name" maxlength="80" required value="${v('name')}" placeholder="200L First Semester Pack" autofocus></label>
      <label class="field"><span>Short line (optional)</span><input name="description" maxlength="240" value="${v('description')}" placeholder="Every premium note and quiz for the semester"></label>
      <div class="grid2"><label class="field"><span>Price in naira</span><input name="price" type="number" inputmode="numeric" min="1" step="1" value="${v('price')}"></label>
      <label class="field"><span>Level (optional)</span><select name="level"><option value="">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}" ${Number(v('level', 0)) === l ? raw('selected') : ''}>${l} level</option>`)}</select></label></div>
      <label class="field"><span>Department (optional)</span><select name="departmentId"><option value="">Everyone</option>${A.acad.departments.map((d) => html`<option value="${d.id}" ${v('departmentId') === d.id ? raw('selected') : ''}>${d.name}</option>`)}</select></label>
      <p class="small" style="margin:10px 0 6px"><b>Paid items in this pack</b> <span class="muted" id="pk-total"></span></p>
      ${paid.length ? html`<div style="max-height:260px;overflow:auto;margin-bottom:12px">${paid.map((i) => html`<label class="check small" style="display:flex;margin-bottom:6px"><input type="checkbox" name="itemIds" value="${i.id}" data-price="${i.price || 0}" ${have.has(i.id) ? raw('checked') : ''}> <span>${i.title} <span class="muted">· ${i.course || ''} · ${i.kind} · ₦${Number(i.price || 0).toLocaleString('en-NG')}</span></span></label>`)}</div>` : html`<p class="small muted">There are no paid items yet. Mark some resources or quizzes as paid first.</p>`}
      <label class="check" style="margin-bottom:16px"><input type="checkbox" name="enabled" ${!edit || x.enabled ? raw('checked') : ''}> On sale</label>
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">${edit ? 'Save changes' : 'Create pack'}</button></div></form>`, { wide: true });
  const form = box.querySelector('form'); form.dataset.id = edit ? x.id : ''; form.closeFn = close;
  const total = () => { const sel = [...form.querySelectorAll('[name=itemIds]:checked')]; const t = sel.reduce((a, c) => a + Number(c.dataset.price || 0), 0); box.querySelector('#pk-total').textContent = '· ' + sel.length + ' picked, ₦' + t.toLocaleString('en-NG') + ' if bought separately'; };
  form.addEventListener('change', total); total();
}

/* ---------- dialogs: quizzes ---------- */
let Q = null; // the quiz being edited
function qEditor() {
  return html`${Q.questions.map((q, i) => html`<div class="q-edit" data-qi="${i}"><div class="row between" style="margin-bottom:8px"><b>Question ${i + 1}</b><button class="btn ghost small" data-action="qz-rmq" data-i="${i}" type="button" ${Q.questions.length < 2 ? raw('disabled') : ''}>${icon('trash', 15)} Remove</button></div>
    <label class="field"><span class="sr">Question ${i + 1} text</span><textarea data-q="q" placeholder="Question text" maxlength="500" style="min-height:64px">${q.q}</textarea></label>
    ${q.o.map((o, k) => html`<div class="o"><input type="radio" name="ans${i}" data-q="a" value="${k}" ${q.a === k ? raw('checked') : ''} aria-label="Option ${'ABCD'[k]} is correct"><input data-q="o${k}" placeholder="Option ${'ABCD'[k]}" maxlength="250" value="${o}" aria-label="Option ${'ABCD'[k]}"></div>`)}
    <label class="field" style="margin:6px 0 0"><span class="sr">Explanation</span><input data-q="e" placeholder="Why is it right? (optional)" maxlength="800" value="${q.e || ''}"></label></div>`)}`;
}
function syncQ(form) {
  form.querySelectorAll('.q-edit').forEach((el) => {
    const i = Number(el.dataset.qi); const q = Q.questions[i]; if (!q) return;
    q.q = el.querySelector('[data-q=q]').value;
    q.o = [0, 1, 2, 3].map((k) => el.querySelector(`[data-q=o${k}]`).value);
    const a = el.querySelector('[data-q=a]:checked'); q.a = a ? Number(a.value) : -1;
    q.e = el.querySelector('[data-q=e]').value;
  });
}
function quizDialog(qz) {
  Q = qz ? JSON.parse(JSON.stringify(qz)) : { title: '', course: '', hidden: false, questions: [{ q: '', o: ['', '', '', ''], a: -1, e: '' }] };
  const { box, close } = dialog(html`<h3>${qz ? 'Edit quiz' : 'New quiz'}</h3><div class="msg alert bad" hidden role="alert"></div>
    <form data-submit="qz-save" novalidate>
      <div class="grid2"><label class="field"><span>Quiz title</span><input name="title" maxlength="120" required value="${Q.title}" autofocus></label>
      </div><div class="field" style="margin-bottom:12px">${coursePicker(codesOfItem(Q))}</div>
      <div class="paid-box" style="margin-bottom:16px"><label class="check"><input type="checkbox" name="paid" ${Q.paid ? raw('checked') : ''}> Paid (students must pay to open this)</label>
        <label class="field" style="margin-top:8px"><span>Price in naira</span><input name="price" type="number" inputmode="numeric" min="1" step="1" placeholder="e.g. 500" value="${Q.paid ? Q.price : ''}"></label></div>
      <label class="check" style="margin-bottom:16px"><input type="checkbox" name="hidden" ${Q.hidden ? raw('checked') : ''}> Hidden from students (draft)</label>
      <label class="field" style="margin-bottom:16px"><span>Publish later (optional, Nigeria time)</span><input name="publishAt" type="datetime-local" value="${Q.publishAt ? lagosLocal(Q.publishAt) : ''}"><small class="muted">Leave empty to publish now. It stays hidden until then, then appears and students are told.</small></label>
      <div id="q-list">${qEditor()}</div>
      <div class="row gap-s wrap-r" style="margin-bottom:18px"><button class="btn ghost small" data-action="qz-addq" type="button">${icon('plus', 15)} Add question</button><button class="btn ghost small" data-action="qz-bulk" type="button">${icon('upload', 15)} Paste many questions</button></div>
      ${qz ? '' : html`<label class="check small" style="margin-bottom:14px"><input type="checkbox" name="notify" checked> Send a notification to students of this course</label>`}
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">${qz ? 'Save quiz' : 'Create quiz'}</button></div></form>`, { wide: true });
  const f = box.querySelector('form'); f.dataset.id = qz ? qz.id : ''; f.closeFn = close; wirePicker(box);
}
function bulkDialog(form) {
  const { box, close } = dialog(html`<h3>Paste many questions</h3><p class="muted small" style="margin-bottom:10px">One question per block, blocks separated by a blank line. <span class="mono">Why:</span> is optional.</p>
    <pre class="mono card flat" style="white-space:pre-wrap;margin-bottom:12px;padding:12px">Q: Which organ makes insulin?
A) Liver
B) Pancreas
C) Kidney
D) Spleen
Answer: B
Why: Beta cells of the islets of Langerhans.</pre>
    <div class="msg alert bad" hidden role="alert"></div>
    <label class="field"><span class="sr">Questions</span><textarea class="code" name="bulk" autofocus style="min-height:220px"></textarea></label>
    <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" data-action="qz-bulk-go" type="button">Add questions</button></div>`, { wide: true });
  box.bulkTarget = form; box.closeFn = close;
}

/* ---------- dialogs: events ---------- */
function eventDialog(e) {
  const { box, close } = dialog(html`<h3>${e ? 'Edit event' : 'Add event'}</h3><div class="msg alert bad" hidden role="alert"></div>
    <form data-submit="ev-save" novalidate><label class="field"><span>Title</span><input name="title" maxlength="120" required value="${e ? e.title : ''}" autofocus></label>
      <div class="grid2"><label class="field"><span>Date</span><input type="date" name="date" required value="${e ? e.date : ''}"></label><label class="field"><span>Time (optional)</span><input type="time" name="time" value="${e ? e.time || '' : ''}"></label></div>
      <label class="field"><span>Location (optional)</span><input name="location" maxlength="120" value="${e ? e.location || '' : ''}"></label>
      <label class="field"><span>Details (optional)</span><textarea name="description" maxlength="1000">${e ? e.description || '' : ''}</textarea></label>
      <label class="field"><span>Link (optional)</span><input name="link" inputmode="url" placeholder="https://" value="${e ? e.link || '' : ''}"></label>
      <div class="grid2"><label class="field"><span>For which department?</span><select name="departmentId"><option value="">Everyone</option>${A.acad.departments.map((d) => html`<option value="${d.id}" ${e && e.departmentId === d.id ? raw('selected') : ''}>${d.name}</option>`)}</select></label>
      <label class="field"><span>For which level?</span><select name="level"><option value="">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}" ${e && e.level === l ? raw('selected') : ''}>${l} level</option>`)}</select></label></div>
      ${e ? '' : html`<label class="check small" style="margin-bottom:14px"><input type="checkbox" name="notify" checked> Send a notification to those students</label>`}
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">${e ? 'Save event' : 'Add event'}</button></div></form>`);
  const f = box.querySelector('form'); f.dataset.id = e ? e.id : ''; f.closeFn = close;
}

/* ---------- dialogs: election candidates ---------- */
function candidateDialog(c) {
  const { box, close } = dialog(html`<h3>${c ? 'Edit candidate' : 'Add candidate'}</h3><div class="msg alert bad" hidden role="alert"></div>
    <form data-submit="el-cand-save" novalidate>
      <label class="field"><span>Photo (optional)</span><input type="file" name="photo" accept="image/*"><small>Choose from your gallery. It is cropped to a square, so use a photo with the face in the middle.${c && c.photo ? ' Leave empty to keep the current photo.' : ''}</small></label>
      ${c && c.photo ? html`<label class="check small" style="margin-bottom:12px"><input type="checkbox" name="removePhoto"> Remove current photo</label>` : ''}
      <label class="field"><span>Full name</span><input name="name" maxlength="80" required value="${c ? c.name : ''}" autofocus></label>
      <div class="grid2"><label class="field"><span>Position</span><input name="position" list="el-positions" maxlength="60" required value="${c ? c.position : ''}"><datalist id="el-positions">${(A.cache.positions || []).map((p) => html`<option value="${p}"></option>`)}</datalist></label>
      <label class="field"><span>Level (optional)</span><select name="level"><option value="">Not shown</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}" ${c && c.level === l ? raw('selected') : ''}>${l} level</option>`)}</select></label></div>
      <label class="field"><span>Slogan (optional)</span><input name="slogan" maxlength="140" value="${c ? c.slogan : ''}"></label>
      <label class="field"><span>Manifesto (optional)</span><textarea name="manifesto" rows="6" maxlength="4000">${c ? c.manifesto : ''}</textarea></label>
      <label class="field"><span>Key promises (optional, one per line)</span><textarea name="promises" rows="4" maxlength="2400">${c ? (c.promises || []).join('\n') : ''}</textarea></label>
      <label class="field"><span>Link (optional)</span><input name="link" inputmode="url" placeholder="https://" value="${c ? c.link || '' : ''}"></label>
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">${c ? 'Save candidate' : 'Add candidate'}</button></div></form>`);
  const f = box.querySelector('form'); f.dataset.id = c ? c.id : ''; f.closeFn = close;
}

/* ---------- actions ---------- */
async function busy(form, work) {
  const btn = form.querySelector('button[type=submit]'); const label = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  try { await work(); } catch (e) { warn(form.closest('.modal') || form.parentElement, e.message); }
  finally { if (btn) { btn.disabled = false; btn.textContent = label; } }
}
const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
const lagosLocal = (ms) => (ms ? new Date(ms + 3600000).toISOString().slice(0, 16) : '');
const whenLabel = (ms) => new Date(ms).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const val = (f, n) => String(new FormData(f).get(n) || '').trim();
const chk = (f, n) => !!f.querySelector(`[name=${n}]`)?.checked;
const byId = (list, id) => (A.cache[list] || []).find((x) => x.id === id);
const sure = (title, text, yes, danger = true) => confirmBox({ title, text, yes, danger });

const linkHint = (el) => {
  const h = document.getElementById('mat-link-hint'); if (!h) return;
  const v = el.value.trim(); const e = v ? embedOf(v) : null;
  h.style.color = '';
  if (!v) { h.textContent = ''; return; }
  if (!e) { h.textContent = 'This link will open in a new tab. Only YouTube and Google Drive videos play inside Altidian.'; return; }
  h.textContent = e.kind === 'drive' ? '✓ Google Drive video recognised. Set its sharing to "Anyone with the link", or students will see "access denied".' : '✓ YouTube video recognised. It will play inside Altidian.';
  h.style.color = 'var(--good)';
};
const actions = {
  async 'winback-preview'() {
    try {
      const r = await api('GET', '/api/admin/winback/preview');
      const rows = r.sample.map((x) => html`<div class="card" style="margin-top:8px"><b>${x.title}</b><div class="small">${x.body}</div><div class="muted small">To ${x.name}, away ${x.idleDays} days</div></div>`.s).join('');
      const { box, close } = dialog(html`<h3>Come-back reminders</h3><p>${r.count ? r.count + ' student' + (r.count === 1 ? '' : 's') + ' would get a reminder now. Examples:' : 'No student qualifies right now.'}</p>${raw(rows)}<div class="row" style="margin-top:12px"><button class="btn primary" type="button" data-x>Close</button></div>`);
      box.querySelector('[data-x]').onclick = close;
    } catch (e) { toast(e.message, 'bad'); }
  },
  async 'winback-run'() {
    try { const r = await api('POST', '/api/admin/winback/run'); toast(r.sent + ' reminder' + (r.sent === 1 ? '' : 's') + ' sent.', 'ok'); } catch (e) { toast(e.message, 'bad'); }
  },
  'staff-gen'(el) { const f = el.closest('form'); const c = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); f.querySelector('[name=code]').value = c; toast('Code made: ' + c + '. Copy it now; it cannot be shown again.'); },
  'act-clear'() { Object.assign(ACT, { uid: '', from: '', to: '', q: '', skip: 0 }); reload(); },
  'act-page'(el) { ACT.skip = Number(el.dataset.skip) || 0; reload(); },
  'staff-all'(el) { el.closest('form').querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = true; }); },
  async 'staff-del'(el) {
    if (!(await confirmBox({ title: 'Remove ' + el.dataset.name + ' as an admin?', text: 'They go back to being an ordinary student straight away.', yes: 'Remove', danger: true }))) return;
    try { await api('DELETE', '/api/admin/staff/' + el.dataset.id); toast('Admin removed.'); reload(); } catch (e) { toast(e.message, 'bad'); }
  },
  async 'pk-admin-login'(el) { try { await pk.signIn('admin'); start(); } catch (e) { warn(el.closest('.login-box'), e.message); } },
  async 'pk-admin-add'() { await pk.addFlow('admin'); reload(); },
  async 'pk-admin-remove'(el) { if (await pk.removeFlow('admin', el.dataset.id)) reload(); },
  'nav-toggle'() { setMenu(!document.querySelector('.adm.open')); },
  'nav-close'() { setMenu(false); },
  'mat-link': linkHint,
  theme: toggleTheme, reload,
  async logout() { try { await api('POST', '/api/admin/logout'); if (A.me && !A.me.master) await api('POST', '/api/logout'); } catch (e) { /* ignore */ } start(); },
  'search-students': debounce((el) => { A.search = el.value; saveFilters(); const t = document.getElementById('stu-table'); if (t) t.innerHTML = studentTable(A.cache.students || []).s; }, 120),

  /* reports */
  async 'pay-check'(el) {
    try { const r = await api('POST', '/api/admin/payments/' + el.dataset.id + '/check'); toast(r.state === 'ok' ? 'Paid. Access unlocked.' : r.state === 'pending' ? 'Still waiting for the student to pay.' : 'This payment did not go through.'); reload(); } catch (e) { toast(e.message); }
  },
  async 'rp-resolve'(el) {
    const { box, close } = dialog(html`<h3>Mark as fixed</h3><label class="field"><span>Short note for the student (optional)</span><input name="note" maxlength="200" placeholder="e.g. Corrected the answer, thanks" autofocus></label><div class="row end gap-s" style="margin-top:14px"><button class="btn ghost" type="button" data-close>Cancel</button><button class="btn primary" type="button" data-yes>Mark fixed</button></div>`);
    box.querySelector('[data-yes]').addEventListener('click', async () => { try { await api('POST', `/api/admin/reports/${el.dataset.id}/resolve`, { note: box.querySelector('[name=note]').value }); close(); toast('Marked as fixed.'); reload(); } catch (e) { toast(e.message, 'bad'); } });
  },
  async 'ask-fb-del'(el) { await api('DELETE', '/api/admin/ai/feedback/' + encodeURIComponent(el.dataset.id)); reload(); },
  async 'rp-del'(el) { await api('DELETE', `/api/admin/reports/${el.dataset.id}`); reload(); },

  /* uploads, timetable, reps, push */
  async 'up-approve'(el) { await api('POST', `/api/admin/uploads/${el.dataset.id}/review`, { action: 'approve' }); toast('Approved and published.'); reload(); },
  'up-reject'(el) {
    const { box, close } = dialog(html`<h3>Reject "${el.dataset.title}"?</h3><label class="field"><span>Reason the student will see</span><input name="reason" maxlength="200" autofocus></label>
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn danger" data-yes type="button">Reject</button></div>`);
    box.querySelector('[data-yes]').addEventListener('click', async () => { try { await api('POST', `/api/admin/uploads/${el.dataset.id}/review`, { action: 'reject', reason: box.querySelector('[name=reason]').value }); close(); toast('Rejected.'); reload(); } catch (e) { toast(e.message, 'bad'); } });
  },
  'tt-add'() {
    const lv = [100, 200, 300, 400, 500, 600];
    const { box, close } = dialog(html`<h3>Add to the timetable</h3><div class="msg alert bad" hidden role="alert"></div><form data-submit="tt-save" novalidate>
      <div class="grid2"><label class="field"><span>What is it?</span><select name="kind" data-change="tt-kind"><option value="class">Weekly class</option><option value="exam">Exam</option><option value="test">Test or quiz</option><option value="other">Other</option></select></label>
        <label class="field"><span>Course (optional)</span><input name="course" maxlength="10" placeholder="e.g. MBH222" style="text-transform:uppercase"></label></div>
      <label class="field"><span>Title</span><input name="title" maxlength="80" required autofocus></label>
      <div class="grid2"><label class="field tt-day"><span>Day</span><select name="day">${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d, i) => html`<option value="${i + 1}">${d}</option>`)}</select></label>
        <label class="field tt-date" hidden><span>Date</span><input name="date" type="date"></label><label class="field"><span>Venue (optional)</span><input name="venue" maxlength="80"></label></div>
      <div class="grid2"><label class="field"><span>Starts</span><input name="start" type="time"></label><label class="field"><span>Ends (optional)</span><input name="end" type="time"></label></div>
      <div class="grid2"><label class="field"><span>Department</span><select name="departmentId"><option value="">Everyone</option>${A.acad.departments.map((d) => html`<option value="${d.id}">${d.name}</option>`)}</select></label>
        <label class="field"><span>Level</span><select name="level"><option value="">All levels</option>${lv.map((l) => html`<option value="${l}">${l} level</option>`)}</select></label></div>
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    box.querySelector('form').closeFn = close;
  },
  'tt-kind'(el) { const f = el.closest('form'); const c = el.value === 'class'; f.querySelector('.tt-day').hidden = !c; f.querySelector('.tt-date').hidden = c; },
  async 'tt-del'(el) { if (!(await sure('Delete this entry?', 'It disappears for the whole class. It goes to the recycle bin for 30 days, so you can put it back.', 'Delete'))) return; await api('DELETE', '/api/admin/timetable/' + el.dataset.id); reload(); },
  'stu-rep'(el) {
    const u = (A.cache.students || []).find((x) => x.id === el.dataset.id); if (!u) return;
    const r = u.rep || {};
    const { box, close } = dialog(html`<h3>Class rep: ${u.username}</h3><p class="muted small" style="margin-bottom:10px">A class rep can approve notes, post resources, events, timetable entries and short updates for one class.</p><div class="msg alert bad" hidden role="alert"></div>
      <form data-submit="rep-save" data-id="${u.id}" novalidate><div class="grid2"><label class="field"><span>Department</span><select name="departmentId" required><option value="">Choose</option>${A.acad.departments.map((d) => html`<option value="${d.id}" ${(r.departmentId || u.departmentId) === d.id ? raw('selected') : ''}>${d.name}</option>`)}</select></label>
        <label class="field"><span>Level</span><select name="level"><option value="0">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}" ${(r.level || u.level) === l ? raw('selected') : ''}>${l} level</option>`)}</select></label></div>
      <div class="row end gap wrap-r">${u.rep ? html`<button class="btn ghost" data-action="rep-remove" data-id="${u.id}" type="button">Remove as rep</button>` : ''}<button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">${u.rep ? 'Save' : 'Make class rep'}</button></div></form>`);
    box.querySelector('form').closeFn = close;
  },
  async 'rep-remove'(el) { await api('POST', `/api/admin/users/${el.dataset.id}/rep`, { remove: true }); document.querySelector('.modal-back')?.remove(); document.body.classList.remove('noscroll'); toast('No longer a class rep.'); reload(); },

  /* chat */
  'chat-room'(el) { A.chatRoom = el.value; reload(); },
  async 'chat-del'(el) {
    if (!(await sure('Delete this message?', 'It disappears for everyone straight away.', 'Delete'))) return;
    await api('POST', '/api/admin/chat/delete', { room: el.dataset.room || A.chatRoom, id: el.dataset.id }); toast('Message deleted.'); reload();
  },
  async 'chat-dismiss'(el) { await api('POST', '/api/admin/chat/dismiss', { room: el.dataset.room || A.chatRoom, id: el.dataset.id }); toast('Reports cleared.'); reload(); },
  async 'chat-mute'(el) {
    const on = el.dataset.state === '1';
    if (!on && !(await sure('Mute ' + el.dataset.name + '?', 'They can still read the rooms but cannot post until you unmute them.', 'Mute'))) return;
    await api('POST', `/api/admin/users/${el.dataset.id}/mute`, { muted: !on }); toast(on ? 'Unmuted.' : 'Muted.'); reload();
  },
  async 'chat-clear'() {
    const r = (A.cache.chatRooms || []).find((x) => x.id === A.chatRoom);
    if (!(await confirmBox({ title: 'Clear ' + (r ? r.name : 'this room') + '?', text: 'Every message in this room is removed for good.', yes: 'Clear room', danger: true, typed: 'CLEAR' }))) return;
    await api('POST', '/api/admin/chat/clear', { room: A.chatRoom, confirm: 'CLEAR' }); toast('Room cleared.'); reload();
  },
  'chat-new'() { chatRoomDialog(null); },
  'chat-edit'(el) { const r = (A.cache.chatRooms || []).find((x) => x.customId === el.dataset.id); if (r) chatRoomDialog(r); },
  async 'chat-rmroom'(el) {
    if (!(await sure('Delete ' + el.dataset.name + '?', 'The room and all its messages are removed.', 'Delete room'))) return;
    await api('DELETE', '/api/admin/chat/custom/' + el.dataset.id); A.chatRoom = 'general'; toast('Room deleted.'); reload();
  },

  /* students */
  async 'sum-copy'() { const t = A.cache.summary && A.cache.summary.text; if (!t) return; try { await navigator.clipboard.writeText(t); toast('Copied. Paste it in WhatsApp or anywhere.'); } catch (e) { const { box } = dialog(html`<h3>Copy this</h3><textarea rows="9" style="width:100%" readonly>${t}</textarea><div class="row end" style="margin-top:12px"><button class="btn primary" data-close type="button">Close</button></div>`); box.querySelector('textarea').select(); } },
  async 'trash-restore'(el) { try { await api('POST', `/api/admin/trash/${el.dataset.id}/restore`); toast('Put back.'); } catch (e) { toast(e.message, 'bad'); } reload(); },
  async 'trash-purge'(el) { if (!(await sure('Delete ' + el.dataset.name + ' for good?', 'It cannot be put back after this.', 'Delete for good'))) return; await api('DELETE', `/api/admin/trash/${el.dataset.id}`); toast('Removed for good.'); reload(); },
  // The "•••" button on a student row: opens a small menu with every action for that student.
  'stu-menu'(el) {
    const was = document.querySelector('.stu-menu'); const same = was && was._for === el; closeStuMenu();
    if (same) return;
    const src = el.parentElement.querySelector('.stu-menu-src'); if (!src) return;
    const m = document.createElement('div'); m.className = 'stu-menu'; m.setAttribute('role', 'menu'); m._for = el; m._at = Date.now(); m.innerHTML = src.innerHTML;
    document.body.appendChild(m);
    const r = el.getBoundingClientRect(); const h = m.offsetHeight; const w = m.offsetWidth;
    const below = innerHeight - r.bottom, up = r.top > below && below < h + 12;
    m.style.top = Math.max(8, up ? r.top - h - 6 : r.bottom + 6) + 'px';
    m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
    el.setAttribute('aria-expanded', 'true');
  },
  async 'stu-view'(el) {
    const p = await api('GET', '/api/admin/users/' + el.dataset.id);
    dialog(html`<div class="row gap">${avatar(p.user.username, p.user.avatarId, 'md')}<div><h3 style="margin:0">${p.user.username}</h3><p class="muted small">${p.user.departmentId ? dName(p.user.departmentId) + ', ' + p.user.level + ' level' : 'department not set'}</p><p class="muted small">Joined ${fmtDate(p.user.createdAt)} · last login ${ago(p.user.lastLoginAt)}</p>
      <p style="margin-top:4px"><span class="chip brand">${p.rank.title}</span> ${p.user.disabled ? html`<span class="chip grey">Disabled</span>` : ''} ${p.user.hasRecovery ? '' : html`<span class="chip grey">No recovery phrase</span>`}</p></div></div>
      <div class="kpis" style="margin:16px 0"><div class="kpi"><b>${p.points}</b><span>Points</span></div><div class="kpi"><b>${p.done}</b><span>Quizzes</span></div><div class="kpi"><b>${p.accuracy === null ? '—' : p.accuracy + '%'}</b><span>Accuracy</span></div><div class="kpi"><b>${p.streak.longest}</b><span>Best streak</span></div></div>
      ${p.quizzes.some((q) => q.best) ? html`<div class="tbl-wrap"><table><thead><tr><th>Quiz</th><th class="num">Best</th><th class="num">Tries</th></tr></thead><tbody>${p.quizzes.filter((q) => q.best).map((q) => html`<tr><td>${q.title} <span class="chip">${q.course}</span></td><td class="num">${q.best.correct}/${q.best.total}</td><td class="num">${q.attempts}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">No quiz scores yet.</p>`}
      <div class="row end gap" style="margin-top:18px">${isMaster() ? html`<button class="btn ghost small" data-action="stu-clear" data-id="${el.dataset.id}" data-name="${p.user.username}" type="button">Clear scores</button>` : ''}<button class="btn primary" data-close type="button">Close</button></div>`, { wide: true });
  },
  async 'stu-pw'(el) {
    const m = isMaster();
    const { box, close } = dialog(html`<h3>Reset password</h3><p class="muted">For <b>${el.dataset.name}</b>. They will be signed out everywhere. ${m ? 'Type a password, or leave it empty and the app makes a temporary one.' : 'The app makes a temporary password. You will see it once.'} They must choose their own the first time they sign in with a temporary one.</p><div class="msg alert bad" hidden role="alert"></div>
      <form data-submit="stu-pw-save" data-id="${el.dataset.id}" data-name="${el.dataset.name}" novalidate>${m ? html`<label class="field"><span>New password (optional, 6+ characters)</span><input name="pw" type="text" minlength="6" autocomplete="off"></label>` : ''}
      <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">${m ? 'Reset password' : 'Make temporary password'}</button></div></form>`);
    box.querySelector('form').closeFn = close;
  },
  async 'stu-disable'(el) {
    const on = el.dataset.state === '1';
    if (!on && !(await sure('Disable ' + el.dataset.name + '?', 'They will be signed out and will not be able to log in or appear on the leaderboard.', 'Disable'))) return;
    await api('POST', `/api/admin/users/${el.dataset.id}/disable`, { disabled: !on }); toast(on ? 'Account enabled.' : 'Account disabled.'); reload();
  },
  async 'stu-clear'(el) {
    if (!(await sure('Clear scores for ' + el.dataset.name + '?', 'All their quiz scores and history will be removed. This cannot be undone.', 'Clear scores'))) return;
    await api('POST', `/api/admin/users/${el.dataset.id}/clear-scores`); document.querySelector('.modal-back')?.remove(); document.body.classList.remove('noscroll'); toast('Scores cleared.'); reload();
  },
  async 'stu-del'(el) {
    if (!(await confirmBox({ title: 'Delete ' + el.dataset.name + '?', text: 'The account and all of its scores will be permanently removed.', yes: 'Delete account', danger: true, typed: 'DELETE' }))) return;
    await api('DELETE', '/api/admin/users/' + el.dataset.id); toast('Account deleted.'); reload();
  },

  /* materials */
  'mat-new': () => materialDialog(null),
  'pk-new': () => packDialog(null),
  'pk-edit': (el) => packDialog(byId('packs', el.dataset.id)),
  async 'pk-toggle'(el) { const x = byId('packs', el.dataset.id); await api('PUT', '/api/admin/packs/' + x.id, { ...x, enabled: !x.enabled }); toast(x.enabled ? 'Taken off sale.' : 'On sale.'); reload(); },
  async 'pk-del'(el) { const x = byId('packs', el.dataset.id); if (!(await sure('Delete ' + x.name + '?', 'Students who already bought it keep their items.', 'Delete'))) return; await api('DELETE', '/api/admin/packs/' + x.id); toast('Deleted.'); reload(); },
  'sp-new': () => sponsorDialog(null),
  'sp-edit': (el) => sponsorDialog(byId('sponsors', el.dataset.id)),
  async 'sp-toggle'(el) { const x = byId('sponsors', el.dataset.id); await api('PUT', '/api/admin/sponsors/' + x.id, { ...x, enabled: !x.enabled }); toast(x.enabled ? 'Switched off.' : 'Switched on.'); reload(); },
  async 'sp-master'(el) { await api('PUT', '/api/admin/sponsors-master', { on: el.dataset.on === '1' }); toast(el.dataset.on === '1' ? 'Sponsor cards are on.' : 'All sponsor cards are off.'); reload(); },
  async 'sp-del'(el) { const x = byId('sponsors', el.dataset.id); if (!(await sure('Delete ' + x.name + '?', 'The card and its view and click counts are removed.', 'Delete'))) return; await api('DELETE', '/api/admin/sponsors/' + x.id); toast('Deleted.'); reload(); },
  'mat-edit': (el) => materialDialog(byId('materials', el.dataset.id)),
  async 'mat-pin'(el) { const m = byId('materials', el.dataset.id); await api('PUT', '/api/admin/materials/' + m.id, { ...m, pinned: !m.pinned }); reload(); },
  async 'mat-hide'(el) { const m = byId('materials', el.dataset.id); await api('PUT', '/api/admin/materials/' + m.id, { ...m, hidden: !m.hidden, publishAt: '' }); toast(m.hidden ? 'Now visible to students.' : 'Hidden from students.'); reload(); },
  async 'mat-del'(el) {
    const m = byId('materials', el.dataset.id);
    if (!(await sure('Delete “' + m.title + '”?', 'It goes to the recycle bin for 30 days, so you can put it back.', 'Delete'))) return;
    await api('DELETE', '/api/admin/materials/' + m.id); reload();
  },

  /* quizzes */
  'qz-new': () => quizDialog(null),
  'qz-edit': (el) => quizDialog(byId('quizzes', el.dataset.id)),
  'qz-addq'(el) { const f = el.closest('form'); syncQ(f); if (Q.questions.length >= 150) return toast('A quiz can have up to 150 questions.', 'bad'); Q.questions.push({ q: '', o: ['', '', '', ''], a: -1, e: '' }); document.getElementById('q-list').innerHTML = qEditor().s; const t = f.querySelectorAll('.q-edit'); t[t.length - 1].scrollIntoView({ block: 'center' }); },
  'qz-rmq'(el) { const f = el.closest('form'); syncQ(f); Q.questions.splice(Number(el.dataset.i), 1); document.getElementById('q-list').innerHTML = qEditor().s; },
  'qz-bulk'(el) { const f = el.closest('form'); syncQ(f); bulkDialog(f); },
  'qz-bulk-go'(el) {
    const box = el.closest('.modal'); const { questions, errors } = parseBulk(box.querySelector('[name=bulk]').value);
    if (errors.length) return warn(box, errors.slice(0, 3).join(' '));
    if (!questions.length) return warn(box, 'Nothing to add yet. Paste at least one question.');
    const f = box.bulkTarget;
    Q.questions = Q.questions.filter((q) => q.q.trim() || q.o.some((o) => o.trim())).concat(questions).slice(0, 150);
    if (!Q.questions.length) Q.questions = questions;
    document.getElementById('q-list').innerHTML = qEditor().s;
    box.closeFn(); toast(plural(questions.length, 'question') + ' added. Check them, then save.');
  },
  async 'qz-hide'(el) { const q = byId('quizzes', el.dataset.id); await api('PUT', '/api/admin/quizzes/' + q.id, { ...q, hidden: !q.hidden, publishAt: '' }); reload(); },
  async 'qz-del'(el) {
    const q = byId('quizzes', el.dataset.id);
    if (!(await sure('Delete “' + q.title + '”?', 'It goes to the recycle bin for 30 days, so you can put it back. While it is there, points from it do not count.', 'Delete'))) return;
    await api('DELETE', '/api/admin/quizzes/' + q.id); reload();
  },

  /* events */
  'ev-new': () => eventDialog(null),
  'ev-edit': (el) => eventDialog(byId('events', el.dataset.id)),
  async 'ev-del'(el) {
    const e = byId('events', el.dataset.id);
    if (!(await sure('Delete “' + e.title + '”?', 'It goes to the recycle bin for 30 days, so you can put it back.', 'Delete'))) return;
    await api('DELETE', '/api/admin/events/' + e.id); reload();
  },

  /* student elections */
  'el-cand-new': () => candidateDialog(null),
  'el-cand-edit': (el) => candidateDialog(byId('cands', el.dataset.id)),
  async 'el-cand-del'(el) {
    const c = byId('cands', el.dataset.id);
    if (!(await sure('Delete ' + c.name + '?', 'Their campaign page will be removed.', 'Delete'))) return;
    await api('DELETE', '/api/admin/election/candidates/' + c.id); toast('Deleted.'); reload();
  },
  /* notice and board */
  async 'notice-clear'() { await api('PUT', '/api/admin/notice', { text: '' }); toast('Banner removed.'); reload(); },
  async 'board-del'(el) {
    if (!(await sure('Clear scores for ' + el.dataset.name + '?', 'They will disappear from the leaderboard and lose their quiz history.', 'Clear scores'))) return;
    await api('DELETE', '/api/admin/board/' + el.dataset.id); toast('Cleared.'); reload();
  },
  async 'board-reset'() {
    if (!(await confirmBox({ title: 'Reset the whole leaderboard?', text: 'Every student’s and guest’s quiz scores will be erased. Accounts stay. This cannot be undone.', yes: 'Erase all scores', danger: true, typed: 'RESET' }))) return;
    const r = await api('POST', '/api/admin/board/reset', { confirm: 'RESET' }); toast('Cleared ' + r.cleared + ' score records.'); reload();
  },
};

const submits = {
  'act-filter'(form) { ACT.uid = val(form, 'uid'); ACT.from = val(form, 'from'); ACT.to = val(form, 'to'); ACT.q = val(form, 'q'); ACT.skip = 0; reload(); },
  async 'staff-unlock'(form) { await busy(form, async () => { await api('POST', '/api/admin/unlock', { code: new FormData(form).get('code') }); start(); }); },
  async 'staff-save'(form) {
    await busy(form, async () => {
      const perms = [...form.querySelectorAll('input[name=perm]:checked')].map((x) => x.value);
      const code = val(form, 'code'); const who = val(form, 'username');
      await api('POST', '/api/admin/staff', { username: who, title: val(form, 'title'), perms, code });
      toast('Admin saved.'); reload();
      if (code) dialog(html`<div class="sheet"><h3>Admin code for ${who}</h3><p class="mono" style="font-size:1.6rem;letter-spacing:.12em;margin:10px 0">${code}</p><p class="small muted">Give it to them privately. It is stored scrambled, so you cannot see it again. If it is lost, set a new one.</p><div class="row end"><button class="btn primary" data-close type="button">Done</button></div></div>`);
    });
  },
  async 'push-send'(form) {
    await busy(form, async () => { const r = await api('POST', '/api/admin/push/send', { title: val(form, 'title'), body: val(form, 'body'), departmentId: val(form, 'departmentId'), level: val(form, 'level') }); toast('Sent to ' + plural(r.devices, 'phone') + '.'); form.reset(); });
  },
  async 'tt-save'(form) {
    await busy(form, async () => {
      const b = {}; ['kind', 'title', 'course', 'day', 'date', 'venue', 'start', 'end', 'departmentId', 'level'].forEach((k) => { b[k] = val(form, k); });
      if (b.kind === 'class') b.date = ''; else b.day = '';
      await api('POST', '/api/admin/timetable', b); form.closeFn(); toast('Added.'); reload();
    });
  },
  async 'rep-save'(form) {
    await busy(form, async () => { await api('POST', `/api/admin/users/${form.dataset.id}/rep`, { departmentId: val(form, 'departmentId'), level: Number(val(form, 'level')) }); form.closeFn(); toast('Saved. They get a notification.'); reload(); });
  },

  async 'chat-post'(form) {
    await busy(form, async () => { await api('POST', '/api/admin/chat/send', { room: A.chatRoom, text: val(form, 'text') }); toast('Posted.'); reload(); });
  },
  async 'chat-room-save'(form) {
    await busy(form, async () => {
      const body = { name: val(form, 'name'), description: val(form, 'description'), readOnly: chk(form, 'readOnly') };
      if (form.dataset.id) await api('PUT', '/api/admin/chat/custom/' + form.dataset.id, body);
      else { const r = await api('POST', '/api/admin/chat/custom', body); A.chatRoom = 'custom-' + r.id; }
      form.closeFn && form.closeFn(); toast('Room saved.'); reload();
    });
  },

  async 'staff-login'(form) {
    await busy(form, async () => {
      await api('POST', '/api/login', { username: val(form, 'username'), password: new FormData(form).get('password') });
      const me = await api('GET', '/api/admin/me');
      if (!me.admin) { await api('POST', '/api/logout').catch(() => {}); throw new Error('This account has not been given any admin permissions.'); }
      start();
    });
  },
  async login(form) {
    await busy(form, async () => { await api('POST', '/api/admin/login', { password: new FormData(form).get('password') }); start(); });
  },
  async 'stu-pw-save'(form) {
    await busy(form, async () => {
      const r = await api('POST', `/api/admin/users/${form.dataset.id}/password`, { newPassword: isMaster() ? val(form, 'pw') : '' }); const who = form.dataset.name; form.closeFn();
      if (r.temp) dialog(html`<div class="sheet"><h3>Temporary password for ${who}</h3><p class="mono" style="font-size:1.6rem;letter-spacing:.1em;margin:10px 0">${r.temp}</p><p class="small muted">Tell ${who} privately. It cannot be shown again. They will be asked to choose their own password when they sign in. This reset is recorded in Admin activity.</p><div class="row end"><button class="btn primary" data-close type="button">Done</button></div></div>`);
      else toast('Password updated.');
    });
  },
  async 'pk-save'(form) {
    await busy(form, async () => {
      const body = { name: val(form, 'name'), description: val(form, 'description'), price: val(form, 'price'), level: val(form, 'level'), departmentId: val(form, 'departmentId'), enabled: chk(form, 'enabled'), itemIds: Array.from(form.querySelectorAll('[name=itemIds]:checked')).map((c) => c.value) };
      const id = form.dataset.id;
      await api(id ? 'PUT' : 'POST', '/api/admin/packs' + (id ? '/' + id : ''), body);
      form.closeFn(); toast(id ? 'Saved.' : 'Pack created.'); reload();
    });
  },
  async 'sp-save'(form) {
    await busy(form, async () => {
      const body = { name: val(form, 'name'), headline: val(form, 'headline'), text: val(form, 'text'), buttonLabel: val(form, 'buttonLabel'), link: val(form, 'link'), facultyId: val(form, 'facultyId'), departmentId: val(form, 'departmentId'), level: val(form, 'level'), placement: val(form, 'placement'), start: val(form, 'start'), end: val(form, 'end'), enabled: chk(form, 'enabled'), removeImage: chk(form, 'removeImage') };
      const file = form.querySelector('[name=image]').files[0];
      if (file) { if (file.size > 400 * 1024) throw new Error('The picture is over 400 KB. Use a smaller logo.'); body.image = await readFile(file); }
      const id = form.dataset.id;
      await api(id ? 'PUT' : 'POST', '/api/admin/sponsors' + (id ? '/' + id : ''), body);
      form.closeFn(); toast(id ? 'Saved.' : 'Sponsor card added.'); reload();
    });
  },
  async 'mat-save'(form) {
    await busy(form, async () => {
      const body = { title: val(form, 'title'), scope: val(form, 'scope'), departmentId: val(form, 'departmentId'), facultyId: val(form, 'facultyId'), courses: pickedCodes(form), kind: val(form, 'kind'), note: val(form, 'note'), link: val(form, 'link'), paid: chk(form, 'paid'), appOnly: chk(form, 'appOnly'), price: val(form, 'price'), pinned: chk(form, 'pinned'), hidden: chk(form, 'hidden') || !!val(form, 'publishAt'), publishAt: val(form, 'publishAt'), notify: chk(form, 'notify'), removeFile: chk(form, 'removeFile') };
      const file = form.querySelector('[name=file]').files[0];
      if (file) { if (file.size > 12 * 1024 * 1024) throw new Error('That file is over 12 MB.'); body.file = await readFile(file); }
      const id = form.dataset.id;
      await api(id ? 'PUT' : 'POST', '/api/admin/materials' + (id ? '/' + id : ''), body);
      form.closeFn(); toast(id ? 'Saved.' : 'Resource added.'); reload();
    });
  },
  async 'qz-save'(form) {
    syncQ(form);
    await busy(form, async () => {
      const body = { title: val(form, 'title'), courses: pickedCodes(form), paid: chk(form, 'paid'), price: val(form, 'price'), hidden: chk(form, 'hidden') || !!val(form, 'publishAt'), publishAt: val(form, 'publishAt'), notify: chk(form, 'notify'), questions: Q.questions };
      const id = form.dataset.id;
      await api(id ? 'PUT' : 'POST', '/api/admin/quizzes' + (id ? '/' + id : ''), body);
      form.closeFn(); toast(id ? 'Quiz saved.' : 'Quiz created.'); reload();
    });
  },
  async 'ev-save'(form) {
    await busy(form, async () => {
      const body = { title: val(form, 'title'), date: val(form, 'date'), time: val(form, 'time'), location: val(form, 'location'), description: val(form, 'description'), link: val(form, 'link'), departmentId: val(form, 'departmentId'), level: val(form, 'level'), notify: chk(form, 'notify') };
      const id = form.dataset.id;
      await api(id ? 'PUT' : 'POST', '/api/admin/events' + (id ? '/' + id : ''), body);
      form.closeFn(); toast(id ? 'Event saved.' : 'Event added.'); reload();
    });
  },
  async 'el-cand-save'(form) {
    await busy(form, async () => {
      const body = { name: val(form, 'name'), position: val(form, 'position'), level: val(form, 'level'), slogan: val(form, 'slogan'), manifesto: val(form, 'manifesto'), promises: val(form, 'promises'), link: val(form, 'link'), removePhoto: chk(form, 'removePhoto') };
      const file = form.querySelector('[name=photo]').files[0];
      if (file) body.photo = await squarePhoto(file);
      const id = form.dataset.id;
      await api(id ? 'PUT' : 'POST', '/api/admin/election/candidates' + (id ? '/' + id : ''), body);
      form.closeFn(); toast(id ? 'Saved.' : 'Candidate added.'); reload();
    });
  },
  async 'el-save'(form) {
    await busy(form, async () => { await api('PUT', '/api/admin/election', { on: chk(form, 'on'), title: val(form, 'title'), departmentId: val(form, 'departmentId'), votingDate: val(form, 'votingDate'), note: val(form, 'note') }); toast('Saved.'); });
  },

  async 'ask-save'(form) {
    await busy(form, async () => { await api('PUT', '/api/admin/ai', { enabled: chk(form, 'enabled'), name: val(form, 'name'), provider: val(form, 'provider'), passDaily: Number(val(form, 'passDaily')), buyerDaily: Number(val(form, 'buyerDaily')), freeDaily: Number(val(form, 'freeDaily')), capUsd: Number(val(form, 'capUsd')), paidNotes: chk(form, 'paidNotes') }); toast('Saved.'); reload(); });
  },
  async 'units-save'(form) {
    const packs = []; for (let n = 0; n < 6; n++) { if (!form.querySelector('[name=name' + n + ']')) break; packs.push({ id: val(form, 'id' + n), name: val(form, 'name' + n), units: Number(val(form, 'units' + n)), price: Number(val(form, 'price' + n)) }); }
    await busy(form, async () => { await api('PUT', '/api/admin/units', { packs, callCost: Number(val(form, 'callCost')), callOn: val(form, 'callOn') === '1' }); toast('Saved.'); reload(); });
  },
  async 'units-find'(form) { A.unitUser = val(form, 'username'); reload(); },
  async 'units-grant'(form) {
    await busy(form, async () => { const r = await api('POST', '/api/admin/units/grant', { username: val(form, 'username'), units: Number(val(form, 'units')), note: val(form, 'note') }); toast(r.username + ' now has ' + r.balance + ' units.'); reload(); });
  },
  async 'notice-save'(form) {
    await busy(form, async () => { await api('PUT', '/api/admin/notice', { text: val(form, 'text'), level: val(form, 'level'), push: chk(form, 'push') }); toast('Announcement published.'); });
  },
  async 'backup-pick'() {
    const f = document.getElementById('bk-file').files[0];
    if (!f) return toast('Choose a backup file first.');
    if (f.size > 15 * 1024 * 1024) return toast('That file is too large to restore here.');
    let data; try { data = JSON.parse(await f.text()); } catch (e) { return toast('That is not a valid backup file.'); }
    if (!data || data.app !== 'altidian-backup' || !data.collections) return toast('That is not an Altidian data backup.');
    A.pendingBackup = data;
    const n = Object.values(data.counts || {}).reduce((a, x) => a + x, 0);
    const dlg = simpleDialog('Restore this backup?', html`<p class="small" style="margin-bottom:10px">Backup made ${new Date(data.createdAt).toLocaleString('en-NG')} with ${n} records.</p>
      <p class="small" style="margin-bottom:10px">Records in the file are added back. Any record that exists on the site too is replaced by the backup version, so newer changes to those records are lost. Nothing is deleted.</p>
      <label class="field"><span>Type RESTORE to confirm</span><input name="confirm" autocomplete="off"></label>`, 'backup-restore-go');
    dlg.querySelector('button[type=submit]').textContent = 'Restore';
  },
  async 'backup-restore-go'(form) {
    await busy(form, async () => {
      if (val(form, 'confirm') !== 'RESTORE') throw new Error('Type RESTORE exactly, in capital letters.');
      const r = await api('POST', '/api/admin/backup/restore', { backup: A.pendingBackup, confirm: 'RESTORE' });
      A.pendingBackup = null; form.closeFn(); toast('Restored ' + r.total + ' records.'); reload();
    });
  },
  async 'settings-save'(form) {
    await busy(form, async () => {
      const body = { siteName: val(form, 'siteName'), tagline: val(form, 'tagline'), motto: val(form, 'motto'), heroTitle: val(form, 'heroTitle'), heroText: val(form, 'heroText'), footerText: val(form, 'footerText'), footerOn: chk(form, 'footerOn'), mottoOn: chk(form, 'mottoOn'),
        registrationOpen: chk(form, 'registrationOpen'), xmas: chk(form, 'xmas'), habitOn: chk(form, 'habitOn'), requireLogin: chk(form, 'requireLogin'), leaderboardEnabled: chk(form, 'leaderboardEnabled'), chatEnabled: chk(form, 'chatEnabled'), dmEnabled: chk(form, 'dmEnabled'), contribEnabled: chk(form, 'contribEnabled'), contribPoints: val(form, 'contribPoints'), maxDevices: val(form, 'maxDevices'), examBoost: chk(form, 'examBoost'), examWindow: val(form, 'examWindow'), winbackOn: chk(form, 'winbackOn'), winbackDays: val(form, 'winbackDays'), winbackGap: val(form, 'winbackGap'), winbackMax: val(form, 'winbackMax'), winbackHour: val(form, 'winbackHour'), appEnforce: chk(form, 'appEnforce'), appLink: val(form, 'appLink'), groupMax: val(form, 'groupMax'), moveOn: chk(form, 'moveOn'), paystackOn: chk(form, 'paystackOn'), moveCount: chk(form, 'moveCount'), moveEnds: val(form, 'moveEnds'), moveTitle: val(form, 'moveTitle'), moveText: val(form, 'moveText'), payBank: val(form, 'payBank'), payAccountNumber: val(form, 'payAccountNumber'), payAccountName: val(form, 'payAccountName'), payNote: val(form, 'payNote'), passPrice: val(form, 'passPrice'), passMin: val(form, 'passMin'), passEnds: val(form, 'passEnds'),
        support1Name: val(form, 'support1Name'), support1Wa: val(form, 'support1Wa'), support2Name: val(form, 'support2Name'), support2Wa: val(form, 'support2Wa'),
        links: { whatsapp: val(form, 'whatsapp'), telegram: val(form, 'telegram'), youtube: val(form, 'youtube'), instagram: val(form, 'instagram'), tiktok: val(form, 'tiktok'), facebook: val(form, 'facebook'), x: val(form, 'x'), website: val(form, 'website'), email: val(form, 'email') } };
      A.config = await api('PUT', '/api/admin/config', body); if (window.Xmas) window.Xmas.set(A.config.xmas !== false); toast('Settings saved. The site is updated.');
    });
  },
};


/* ---------- academics, student edit ---------- */
const lvlOpts = (sel) => [100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}" ${Number(sel) === l ? raw('selected') : ''}>${l} level</option>`);
function chatRoomDialog(r) {
  simpleDialog(r ? 'Edit room' : 'New chat room', html`<label class="field"><span>Room name</span><input name="name" maxlength="40" required value="${r ? r.name : ''}" placeholder="e.g. Announcements" autofocus></label>
    <label class="field"><span>Short description (optional)</span><input name="description" maxlength="90" value="${r ? r.desc : ''}" placeholder="What is this room for?"></label>
    <label class="toggle-row"><input type="checkbox" name="readOnly" ${r && r.readOnly ? raw('checked') : ''}><span><b>Only admins can post</b><small>Students can read the room but not write in it.</small></span></label>`, 'chat-room-save', r ? r.customId : '');
}

function simpleDialog(title, body, formId, id) {
  const { box, close } = dialog(html`<h3>${title}</h3><div class="msg alert bad" hidden role="alert"></div><form data-submit="${formId}" data-id="${id || ''}" novalidate>${body}
    <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
  box.querySelector('form').closeFn = close; return box;
}
const acadByCache = (k, id) => A.acad[k].find((x) => x.id === id);
const acadReload = async () => { await loadAcad(); reload(); };
Object.assign(actions, {
  'place-fac': (el) => placeChange(fakeS(), el),
  'place-dep': (el) => placeChange(fakeS(), el),
  'mat-scope': (el) => { const f = el.closest('form'); f.querySelectorAll('[data-sc]').forEach((n) => { n.hidden = n.dataset.sc !== el.value; }); },
  'stu-dept': (el) => { A.dept = el.value; saveFilters(); const t = document.getElementById('stu-table'); if (t) t.innerHTML = studentTable(A.cache.students || []).s; },
  'stu-level': (el) => { A.level = el.value; saveFilters(); const t = document.getElementById('stu-table'); if (t) t.innerHTML = studentTable(A.cache.students || []).s; },
  'sem-set': async (el) => {
    try { const r = await api('PUT', '/api/admin/semester', { currentSemester: Number(el.value) }); A.acad.currentSemester = r.currentSemester; toast(r.currentSemester ? 'Saved. The ' + (r.currentSemester === 1 ? 'first' : 'second') + ' semester is now current.' : 'Saved. Every course counts.'); document.getElementById('crs-table').innerHTML = courseTable(A.acad).s; }
    catch (e) { toast(e.message || 'Could not save.', 'bad'); }
  },
  'crs-dept': (el) => { A.cdept = el.value; saveFilters(); document.getElementById('crs-table').innerHTML = courseTable(A.acad).s; },
  'crs-level': (el) => { A.clevel = el.value; saveFilters(); document.getElementById('crs-table').innerHTML = courseTable(A.acad).s; },

  'fac-new': () => simpleDialog('Add faculty', html`<label class="field"><span>Faculty name</span><input name="name" maxlength="90" required autofocus placeholder="e.g. Basic Medical Sciences"></label>`, 'fac-save'),
  'fac-edit'(el) { const f = acadByCache('faculties', el.dataset.id); simpleDialog('Edit faculty', html`<label class="field"><span>Faculty name</span><input name="name" maxlength="90" required autofocus value="${f.name}"></label>`, 'fac-save', f.id); },
  async 'fac-del'(el) { const f = acadByCache('faculties', el.dataset.id); if (!(await sure('Delete ' + f.name + '?', 'Only possible when it has no departments or students.', 'Delete'))) return; await api('DELETE', '/api/admin/faculties/' + f.id); toast('Deleted.'); acadReload(); },

  'dep-new': () => depDialog(null),
  'dep-edit': (el) => depDialog(acadByCache('departments', el.dataset.id)),
  async 'dep-del'(el) { const d = acadByCache('departments', el.dataset.id); if (!(await sure('Delete ' + d.name + '?', 'Only possible when no students are registered in it. It is removed from its courses.', 'Delete'))) return; await api('DELETE', '/api/admin/departments/' + d.id); toast('Deleted.'); acadReload(); },

  'crs-new': () => crsDialog(null),
  'crs-edit': (el) => crsDialog(acadByCache('courses', el.dataset.id)),
  async 'crs-del'(el) { const c = acadByCache('courses', el.dataset.id); if (!(await sure('Delete ' + c.code + '?', 'Only possible when no materials or quizzes use it.', 'Delete'))) return; await api('DELETE', '/api/admin/courses/' + c.id); toast('Deleted.'); acadReload(); },
  async 'crs-bulk-sem'() {
    const v = document.getElementById('crs-bulk-sem').value; if (v === '') return toast('Choose a semester first.', 'bad');
    const list = shownCourses(A.acad); if (!list.length) return toast('There are no courses shown.', 'bad');
    const word = v === '1' ? 'the first semester' : v === '2' ? 'the second semester' : 'both semesters';
    if (!(await sure('Set ' + list.length + ' course' + (list.length === 1 ? '' : 's') + ' to ' + word + '?', 'Only the courses shown now are changed. Use the department and level filters to pick which ones.', 'Apply'))) return;
    await api('POST', '/api/admin/courses/semester', { ids: list.map((c) => c.id), semester: Number(v) }); toast('Saved.'); acadReload();
  },
  'crs-all'(el) { el.closest('form').querySelectorAll('[name=departmentIds]').forEach((c) => { c.disabled = el.checked; if (el.checked) c.checked = false; }); },

  'stu-edit'(el) {
    const u = (A.cache.students || []).find((x) => x.id === el.dataset.id); if (!u) return;
    simpleDialog('Edit ' + u.username, html`${placeFields(fakeS(), u)}
      ${u.avatarId ? html`<p class="small"><button class="btn ghost small" data-action="stu-avatar-del" data-id="${u.id}" type="button">${icon('trash', 15)} Remove profile picture</button></p>` : ''}`, 'stu-edit-save', u.id);
  },
  async 'stu-access'(el) {
    const u = (A.cache.students || []).find((x) => x.id === el.dataset.id); if (!u) return;
    const [mats, qzs, packs] = await Promise.all([api('GET', '/api/admin/materials'), api('GET', '/api/admin/quizzes'), api('GET', '/api/admin/packs')]);
    A.cache.packsForAccess = packs;
    const paid = mats.map((m) => ({ id: m.id, title: m.title, course: codesOfItem(m).join(' / '), price: m.price, paid: m.paid, kind: 'Note' })).concat(qzs.map((q) => ({ id: q.id, title: q.title, course: q.course, price: q.price, paid: q.paid, kind: 'Quiz' }))).filter((x) => x.paid);
    const have = new Set(u.unlocked || []);
    const end = (A.config && A.config.passEnds) || '';
    simpleDialog('Access for ' + u.username, html`<label class="field"><span>Semester pass valid until</span><input name="paidUntil" type="date" value="${u.paidUntil || ''}"><small>Leave empty for no pass. ${end ? 'This semester ends ' + end + '.' : 'Set the semester end date under Site settings.'}</small></label>
      ${end ? html`<p class="small"><button class="btn ghost small" data-action="stu-pass-fill" data-end="${end}" type="button">Give pass until ${end}</button> <button class="btn ghost small" data-action="stu-pass-clear" type="button">Remove pass</button></p>` : ''}
      ${packs.length ? html`<label class="field" style="margin-top:12px"><span>Paid for a pack? Tick all its items</span><select data-change="stu-pack"><option value="">Choose a pack…</option>${packs.map((k) => html`<option value="${k.id}">${k.name}</option>`)}</select></label>` : ''}
      <p class="small" style="margin:14px 0 6px"><b>Single items this student has paid for</b></p>
      ${paid.length ? html`<div style="max-height:220px;overflow:auto">${paid.map((x) => html`<label class="check small" style="display:flex;margin-bottom:6px"><input type="checkbox" name="unlocked" value="${x.id}" ${have.has(x.id) ? raw('checked') : ''}> <span>${x.title} <span class="tiny muted">${x.kind} · ${x.course} · ${naira(x.price)}</span></span></label>`)}</div>` : html`<p class="muted small">No paid items yet. Mark a note or quiz as paid first.</p>`}`, 'stu-access-save', u.id);
  },
  'stu-pack'(el) { const k = (A.cache.packsForAccess || []).find((x) => x.id === el.value); if (!k) return; const f = el.closest('form'); f.querySelectorAll('[name=unlocked]').forEach((c) => { if (k.itemIds.includes(c.value)) c.checked = true; }); toast('Ticked the items in this pack. Save to unlock them.'); },
  'stu-pass-fill'(el) { el.closest('form').querySelector('[name=paidUntil]').value = el.dataset.end; },
  'stu-pass-clear'(el) { el.closest('form').querySelector('[name=paidUntil]').value = ''; },
  async 'stu-avatar-del'(el) { await api('DELETE', `/api/admin/users/${el.dataset.id}/avatar`); toast('Picture removed.'); el.remove(); reload(); },
});
function depDialog(d) {
  simpleDialog(d ? 'Edit department' : 'Add department', html`<label class="field"><span>Department or programme name</span><input name="name" maxlength="90" required autofocus value="${d ? d.name : ''}" placeholder="e.g. Medical Laboratory Science"></label>
    <div class="grid2"><label class="field"><span>Faculty</span><select name="facultyId" required>${A.acad.faculties.map((f) => html`<option value="${f.id}" ${d && d.facultyId === f.id ? raw('selected') : ''}>${f.name}</option>`)}</select></label>
    <label class="field"><span>Highest level</span><select name="maxLevel">${lvlOpts(d ? d.maxLevel : 400)}</select><small>Students can pick 100 up to this level.</small></label></div>`, 'dep-save', d && d.id);
}
function crsDialog(c) {
  const all = !c || !c.departmentIds.length;
  simpleDialog(c ? 'Edit course' : 'Add course', html`<div class="grid2"><label class="field"><span>Course code</span><input name="code" maxlength="10" required value="${c ? c.code : ''}" placeholder="MBH222" style="text-transform:uppercase" autofocus></label>
    <label class="field"><span>Level</span><select name="level">${lvlOpts(c ? c.level : 200)}</select></label></div>
    <label class="field"><span>Course title</span><input name="name" maxlength="90" value="${c ? c.name : ''}"></label>
    <label class="field"><span>Semester</span><select name="semester"><option value="">Both semesters</option><option value="1" ${c && c.semester === 1 ? raw('selected') : ''}>First semester</option><option value="2" ${c && c.semester === 2 ? raw('selected') : ''}>Second semester</option></select></label>
    <fieldset class="field" style="border:0;padding:0;margin:0 0 16px"><legend style="font-weight:700;font-size:14.5px;margin-bottom:6px">Taught to</legend>
      <label class="check" style="margin-bottom:8px"><input type="checkbox" name="all" data-change="crs-all" ${all ? raw('checked') : ''}> All departments (for example GST courses)</label>
      ${A.acad.departments.map((d) => html`<label class="check small" style="margin:4px 0 4px 6px"><input type="checkbox" name="departmentIds" value="${d.id}" ${!all && c.departmentIds.includes(d.id) ? raw('checked') : ''} ${all ? raw('disabled') : ''}> ${d.name} <span class="muted">· ${fName(d.facultyId)}</span></label>`)}</fieldset>`, 'crs-save', c && c.id);
}
Object.assign(actions, { 'crs-all': (el) => { el.closest('form').querySelectorAll('[name=departmentIds]').forEach((c) => { c.disabled = el.checked; if (el.checked) c.checked = false; }); } });
Object.assign(submits, {
  async 'fac-save'(form) { await busy(form, async () => { const id = form.dataset.id; await api(id ? 'PUT' : 'POST', '/api/admin/faculties' + (id ? '/' + id : ''), { name: val(form, 'name') }); form.closeFn(); toast('Saved.'); acadReload(); }); },
  async 'dep-save'(form) { await busy(form, async () => { const id = form.dataset.id; await api(id ? 'PUT' : 'POST', '/api/admin/departments' + (id ? '/' + id : ''), { name: val(form, 'name'), facultyId: val(form, 'facultyId'), maxLevel: Number(val(form, 'maxLevel')) }); form.closeFn(); toast('Saved.'); acadReload(); }); },
  async 'crs-save'(form) {
    await busy(form, async () => {
      const id = form.dataset.id; const all = chk(form, 'all');
      const departmentIds = all ? [] : [...form.querySelectorAll('[name=departmentIds]:checked')].map((x) => x.value);
      await api(id ? 'PUT' : 'POST', '/api/admin/courses' + (id ? '/' + id : ''), { code: val(form, 'code').toUpperCase(), name: val(form, 'name'), level: Number(val(form, 'level')), semester: val(form, 'semester'), departmentIds });
      form.closeFn(); toast('Saved.'); acadReload();
    });
  },
  async 'stu-access-save'(form) {
    await busy(form, async () => {
      const unlocked = Array.from(form.querySelectorAll('[name=unlocked]:checked')).map((c) => c.value);
      await api('POST', '/api/admin/users/' + form.dataset.id + '/access', { paidUntil: val(form, 'paidUntil'), unlocked });
      form.closeFn(); toast('Access updated.'); reload();
    });
  },
  async 'stu-edit-save'(form) {
    await busy(form, async () => {
      if (!val(form, 'facultyId') || !val(form, 'departmentId') || !val(form, 'level')) throw new Error('Choose faculty, department and level.');
      await api('PUT', '/api/admin/users/' + form.dataset.id, { facultyId: val(form, 'facultyId'), departmentId: val(form, 'departmentId'), level: Number(val(form, 'level')) });
      form.closeFn(); toast('Student updated.'); reload();
    });
  },
});
document.addEventListener('change', async (ev) => {
  const el = ev.target.closest('[data-change]'); if (!el || !actions[el.dataset.change]) return;
  try { await actions[el.dataset.change](el, ev); } catch (e) { toast(e.message, 'bad'); }
});

function closeStuMenu() { const m = document.querySelector('.stu-menu'); if (m) { if (m._for) m._for.removeAttribute('aria-expanded'); m.remove(); } }
document.addEventListener('click', (ev) => { const m = document.querySelector('.stu-menu'); if (!m) return; if (ev.target.closest('[data-action="stu-menu"]')) return; closeStuMenu(); }, true);
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeStuMenu(); });
window.addEventListener('scroll', (ev) => { const m = document.querySelector('.stu-menu'); if (!m || (m._at && Date.now() - m._at < 400) || (ev.target.closest && ev.target.closest('.stu-menu'))) return; closeStuMenu(); }, true); window.addEventListener('resize', closeStuMenu); window.addEventListener('hashchange', closeStuMenu);
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-action]'); if (!el || !actions[el.dataset.action]) return;
  try { await actions[el.dataset.action](el, ev); } catch (e) { if (e instanceof ApiError && e.status === 401) return start(); toast(e.message, 'bad'); }
});
document.addEventListener('submit', (ev) => {
  const f = ev.target.closest('form[data-submit]'); if (!f) return; ev.preventDefault();
  if (submits[f.dataset.submit]) submits[f.dataset.submit](f);
});
document.addEventListener('input', (ev) => { const el = ev.target.closest('[data-input]'); if (el && actions[el.dataset.input]) actions[el.dataset.input](el, ev); });
window.addEventListener('hashchange', () => { if (A.me && A.me.admin) route(); });
initTools({ A, isMaster, canDo, coursePicker, wirePicker, pickedCodes, renderView: () => route() });

async function start() {
  try { A.me = await api('GET', '/api/admin/me'); } catch (e) { root.textContent = e.message; return; }
  if (!A.me.admin) return loginView(A.me.configured);
  if (A.me.staff && A.me.staff.locked) return codeView(A.me);
  try { A.config = await api('GET', '/api/admin/config'); await loadAcad(); } catch (e) { /* loaded later */ }
  idle.ensure(); route();
}
// Same rule as the student side: 20 minutes without activity signs the admin out.
idle.watch(async () => {
  if (!A.me || !A.me.admin || !idle.expired()) return;
  const helper = A.me && !A.me.master; A.me = null; try { await api('POST', '/api/admin/logout'); if (helper) await api('POST', '/api/logout'); } catch (e) { /* ignore */ }
  toast('Signed out after 20 minutes without activity.', 'bad'); start();
});
start();

/* ---------- sign-ups, analytics, transfers, scheduled posts, bulk upload, timetable scan ---------- */
Object.assign(actions, scanActions, importActions, {
  'crs-import'() { openCourseImport({ acad: A.acad, done: reload }); },
  'dep-import'() { openDeptImport({ acad: A.acad, done: reload }); },
  'tt-scan'() {
    openScan({ target: 'admin', courses: ((A.acad && A.acad.courses) || []).map((c) => c.code), done: reload,
      scopeHtml: html`<div class="grid2"><label class="field"><span>Department</span><select name="scope-dept"><option value="">Everyone</option>${A.acad.departments.map((d) => html`<option value="${d.id}">${d.name}</option>`)}</select></label>
        <label class="field"><span>Level</span><select name="scope-level"><option value="">All levels</option>${[100, 200, 300, 400, 500, 600].map((l) => html`<option value="${l}">${l} level</option>`)}</select></label></div>`,
      scope: (box) => { const o = {}; const d = box.querySelector('[name=scope-dept]').value; const l = box.querySelector('[name=scope-level]').value; if (d) o.departmentId = d; if (l) o.level = Number(l); return o; } });
  },
  'sched-kind'(el) { const f = el.closest('form'); f.querySelector('[data-k=notice]').hidden = el.value !== 'notice'; f.querySelector('[data-k=push]').hidden = el.value !== 'push'; },
  async 'sched-del'(el) { await api('DELETE', '/api/admin/schedule/' + el.dataset.id); toast('Cancelled.'); reload(); },
  'mat-bulk'() {
    const { box, close } = dialog(html`<h3>Bulk upload resources</h3><p class="muted small">Pick many files at once. Each becomes a resource, titled from its file name. You can also paste a list of links.</p>
      <div class="msg alert bad" hidden role="alert"></div>
      <form data-submit="mat-bulk-go" novalidate>
        <div style="margin-bottom:10px">${coursePicker([])}</div><div class="grid2"><label class="field"><span>Type</span><select name="kind">${Object.keys(kindLabel).map((k) => html`<option value="${k}">${kindLabel[k]}</option>`)}</select></label></div>
        <label class="field"><span>Files (PDF, Word, PowerPoint or pictures)</span><input name="files" type="file" multiple accept=".pdf,.docx,.pptx,image/png,image/jpeg,image/webp"></label>
        <label class="field"><span>Links (optional): one per line as <span class="mono">Title | link</span></span><textarea name="links" class="code" rows="4" placeholder="Glycolysis explained | https://www.youtube.com/watch?v=…"></textarea></label>
        <label class="check small" style="margin-bottom:12px"><input type="checkbox" name="notify"> Notify students (sends one notification per upload)</label>
        <div id="bulk-log" class="small muted" style="margin-bottom:8px"></div>
        <div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="submit">Upload</button></div></form>`);
    box.querySelector('form').closeFn = close; wirePicker(box);
  },
  async 'lvl-close'() { await api('POST', '/api/admin/level-window', { open: false }); toast('Level window closed.'); reload(); },
  async 'tr-preview'(el) {
    const f = el.closest('form'); const out = f.querySelector('#tr-preview'); const text = val(f, 'text'); if (!text) { out.textContent = 'Paste the list first.'; return; }
    const r = await api('POST', '/api/admin/transfers/preview', { text });
    out.innerHTML = html`<b>${r.rows}</b> readable lines · <b>${r.willMove}</b> students who applied will be moved now${r.bad.length ? html` · <span style="color:#c0392b">${r.bad.length} unreadable</span><ul class="small">${r.bad.slice(0, 6).map((b) => html`<li>Line ${b.line}: ${b.why} <span class="mono">${b.text}</span></li>`)}</ul>` : ''}`.s;
  },
  async 'tr-listout'(el) { await api('POST', '/api/admin/transfers/list-out', { open: el.dataset.open === '1' }); toast('Updated.'); reload(); },
  async 'tr-approve'(el) { if (!(await sure('Approve this move?', 'The student is moved to the new department straight away.', 'Approve', false))) return; await api('POST', `/api/admin/transfers/requests/${el.dataset.id}/resolve`, { action: 'approve' }); toast('Moved.'); reload(); },
  'tr-reject'(el) {
    const { box, close } = dialog(html`<h3>Decline this request</h3><label class="field"><span>Note for the student (optional)</span><input name="note" maxlength="200" autofocus></label><div class="row end gap"><button class="btn ghost" data-close type="button">Cancel</button><button class="btn primary" type="button" data-yes>Decline</button></div>`);
    box.querySelector('[data-yes]').addEventListener('click', async () => { try { await api('POST', `/api/admin/transfers/requests/${el.dataset.id}/resolve`, { action: 'reject', note: box.querySelector('[name=note]').value }); close(); toast('Declined.'); reload(); } catch (e) { toast(e.message, 'bad'); } });
  },
  async 'tr-del'(el) { await api('DELETE', '/api/admin/transfers/' + el.dataset.id); reload(); },
});
Object.assign(submits, {
  async 'sched-save'(form) {
    await busy(form, async () => {
      const at = new Date(val(form, 'at')).getTime(); if (!Number.isFinite(at)) throw new Error('Pick the date and time.');
      const kind = val(form, 'kind');
      await api('POST', '/api/admin/schedule', kind === 'notice' ? { kind, at, text: val(form, 'text'), push: chk(form, 'push') } : { kind, at, title: val(form, 'title'), body: val(form, 'body'), departmentId: val(form, 'departmentId'), level: Number(val(form, 'slevel')) || 0 });
      toast('Scheduled.'); reload();
    });
  },
  async 'lvl-save'(form) { await busy(form, async () => { await api('POST', '/api/admin/level-window', { open: true, ends: val(form, 'ends'), notify: chk(form, 'notify') }); toast('Level window is open.'); reload(); }); },
  async 'tr-publish'(form) {
    await busy(form, async () => {
      const text = val(form, 'text'); if (!text) throw new Error('Paste the transfer list first.');
      if (!(await sure('Publish this list?', 'Students on it are moved to their new department now.', 'Publish', false))) return;
      const r = await api('POST', '/api/admin/transfers/publish', { text, ignoreBad: chk(form, 'ignoreBad') });
      toast(r.moved + ' moved, ' + r.notListed + ' not on the list.'); reload();
    });
  },
  async 'mat-bulk-go'(form) { await busy(form, () => bulkRun(form)); },
});
async function bulkRun(form) {
    const courses = pickedCodes(form); if (!courses.length) throw new Error('Tick at least one course first.');
    const kind = val(form, 'kind'); const notify = chk(form, 'notify'); const files = [...form.querySelector('[name=files]').files];
    const links = val(form, 'links').split(/\r?\n/).map((l) => l.split('|').map((x) => x.trim())).filter((p) => p.length >= 2 && /^https?:\/\//i.test(p[1]));
    if (!files.length && !links.length) throw new Error('Pick some files or paste some links.');
    const log = form.querySelector('#bulk-log'); const msg = form.parentElement.querySelector('.msg'); msg.hidden = true;
    let ok = 0; const failed = []; const total = files.length + links.length; let n = 0;
    const nice = (name) => name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';
    for (const f of files) {
      log.textContent = 'Uploading ' + (++n) + ' of ' + total + ': ' + f.name;
      try { if (f.size > 12 * 1024 * 1024) throw new Error('over 12 MB'); await api('POST', '/api/admin/materials', { title: nice(f.name), courses, kind, notify, file: await readFile(f) }); ok++; } catch (e) { failed.push(f.name + ' (' + e.message + ')'); }
    }
    for (const [title, link] of links) {
      log.textContent = 'Adding ' + (++n) + ' of ' + total + ': ' + title;
      try { await api('POST', '/api/admin/materials', { title: title.slice(0, 120), courses, kind: /youtu|drive\.google/i.test(link) && kind === 'notes' ? 'video' : kind, notify, link }); ok++; } catch (e) { failed.push(title + ' (' + e.message + ')'); }
    }
    if (failed.length) { msg.textContent = ok + ' added. These failed: ' + failed.join('; '); msg.hidden = false; log.textContent = ''; reload(); return; }
    form.closeFn(); toast(ok + ' resource' + (ok === 1 ? '' : 's') + ' added.'); reload();
}
