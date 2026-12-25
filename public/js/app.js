/* Altidian student site: shell, state, router. Pages live in /js/pages. */
import { html, raw, mount, icon, api, toast, initTheme, toggleTheme, initial, avatar, ApiError, siteOrigin, ai } from './core/ui.js';
import * as home from './pages/home.js';
import * as library from './pages/library.js';
import * as quizzes from './pages/quizzes.js';
import * as board from './pages/board.js';
import * as events from './pages/events.js';
import * as election from './pages/election.js';
import * as account from './pages/account.js';
import * as viewer from './pages/viewer.js';
import * as pay from './pages/pay.js';
import * as chat from './pages/chat.js';
import { tutor } from './pages/tutor.js';
import * as reviewPg from './pages/review.js';
import * as timetable from './pages/timetable.js';
import * as share from './pages/share.js';
import * as pushask from './pages/pushask.js';
import * as saved from './pages/saved.js';
import * as rep from './pages/rep.js';
import * as notify from './pages/notify.js';
import * as cgpa from './pages/cgpa.js';
import * as report from './pages/report.js';
import { saveSnapshot, loadSnapshot } from './core/offline.js';
import * as push from './core/push.js';
import * as idle from './core/idle.js';
import * as dismissMod from './core/dismiss.js';
import * as offpack from './core/offlinepack.js';
import * as offlinePg from './pages/offlinepage.js';
import * as guard from './pages/guard.js';
import * as chatPics from './pages/chatpics.js';
import * as more from './pages/more.js';
import * as discuss from './pages/discuss.js';
import * as channels from './pages/channels.js';
import { paid } from './pages/paid.js';
import * as scan from './pages/scan.js';
import * as campus from './pages/campus.js';
import * as verify from './pages/verify.js';
import { sponsorActions } from './pages/shared.js';
import { watchOpens } from './core/track.js';

function setAi() { try { const c = S.state && S.state.config; if (c && c.aiName) ai.name = c.aiName; if (c && c.aiVendor) ai.vendor = c.aiVendor; } catch (e) { /* keep the default name */ } }
initTheme();
watchOpens();

/* ---------- shared state ---------- */
export const S = { state: null, device: '', profile: null };
try {
  S.device = localStorage.getItem('ew-device') || '';
  if (!/^[a-z0-9]{16,40}$/.test(S.device)) {
    S.device = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24).replace(/[^a-z0-9]/g, 'a');
    localStorage.setItem('ew-device', S.device);
  }
} catch (e) { S.device = 'guest' + Math.random().toString(36).slice(2, 12) + 'abcdef'; }

let lastUid = '';
export async function load() {
  try {
    S.state = await api('GET', '/api/state?device=' + encodeURIComponent(S.device)); setAi();
    // No activity for 20 minutes (even if the tab stayed open): log out and ask for a fresh login.
    if (S.state.user && idle.expired()) {
      try { await api('POST', '/api/logout'); } catch (e) { /* the session cookie is cleared next time */ }
      S.state = await api('GET', '/api/state?device=' + encodeURIComponent(S.device)); setAi(); S.cutOff = true;
    }
    S.offline = false; S.pinMode = false;
    window.__altUser = S.state.user;
    if (S.state.user && S.state.user.staff) guard.tellAdmin(S.state.user);
    if (S.state.user && S.state.user.mustChange) guard.forceNewPassword(S.state.user);
    if (S.state.kicked) { S.cutOff = true; setTimeout(() => toast('You were signed out because your account was opened on more devices than allowed. Log in again, or sign out your other devices from your profile.', 'bad'), 400); }
    saveSnapshot(S.state);
  } catch (e) {
    // No connection: open with the last copy of the data, so saved notes and the timetable still work.
    const snap = e.status === 0 ? (S.pinMode ? S.state : loadSnapshot()) : null; // in the PIN-opened mode the downloads stay as they are
    if (!snap) throw e;
    S.state = snap; S.offline = true; setAi();
    if (idle.expired()) { S.pinMode = false; S.state = Object.assign({}, snap, { user: null, me: null, notice: null }); S.cutOff = true; }
  }
  S.profile = null;
  if (S.state.user) { idle.ensure(); S.cutOff = false; if (lastUid !== S.state.user.id) { more.resetMarks(); lastUid = S.state.user.id; } if (!S.offline) more.prime(); }
  renderChrome();
  if (S.state.user && !S.offline) { push.sync(); offpack.sync(S.state.user.id, api).then((n) => { if (n) toast(n + ' quiz score' + (n === 1 ? '' : 's') + ' taken offline ' + (n === 1 ? 'is' : 'are') + ' now counted.'); }).catch(() => {}); }
  return S.state;
}
export const user = () => S.state && S.state.user;
export const config = () => S.state.config;
export function go(path) { location.hash = '#' + path; }

/* ---------- pages ---------- */
const PAGES = [
  { id: 'home', path: '/', label: 'Home', icon: 'home', mod: home },
  { id: 'library', path: '/library', label: 'Library', icon: 'book', mod: library },
  { id: 'quizzes', path: '/quizzes', label: 'Quizzes', icon: 'quiz', mod: quizzes },
  { id: 'board', path: '/board', label: 'Ranks', icon: 'trophy', mod: board },
  { id: 'events', path: '/events', label: 'Events', icon: 'calendar', mod: events },
  { id: 'ask', path: '/ask', label: 'AI', icon: 'spark', mod: tutor },
  { id: 'chat', path: '/chat', label: 'Chat', icon: 'chat', mod: chat },
];
const OFFLINE_PAGE = { id: 'offline', path: '/offline', label: 'Downloads', icon: 'download', mod: offlinePg };
const visiblePages = () => S.pinMode ? [OFFLINE_PAGE] : PAGES.filter((p) => p.id === 'chat' ? !!(S.state && S.state.config.chatEnabled) : p.id === 'ask' ? !!(S.state && S.state.config.aiOn) : true);
const ctxApi = { S, load, user, config, go, renderView: () => route() };
const modules = [offlinePg, guard, chatPics, dismissMod, reviewPg, home, library, quizzes, board, events, election, account, viewer, pay, chat, timetable, share, pushask, saved, rep, notify, cgpa, report, more, discuss, channels, scan, campus, verify];
const actions = Object.assign({}, ...modules.map((m) => m.actions || {}), sponsorActions);

/* ---------- chrome (header, notice, tabs, footer) ---------- */
function renderChrome() {
  const c = S.state.config; const u = user(); const L = c.links || {};
  const shell = document.getElementById('shell');
  const cur = currentId();
  const oldView = document.getElementById('view');
  // Each footer line is shown only when the admin has it switched on and it has some text.
  const motto = c.mottoOn !== false ? c.motto : ''; const foot = c.footerOn !== false ? c.footerText : '';
  mount(shell, html`
    <header class="topbar"><div class="wrap in">
      <a class="brand" href="#/"><img src="/logo.png" alt=""><span class="name-wrap"><span class="name">${c.siteName}</span>${/^altidian$/i.test(c.siteName) ? html`<span class="was">formerly Exam Warriors</span>` : ''}</span></a>
      ${u ? html`<nav class="nav" aria-label="Main">${visiblePages().map((p) => html`<a href="#${p.path}" class="${cur === p.id ? 'on' : ''}" ${cur === p.id ? raw('aria-current="page"') : ''}>${icon(p.icon, 18)}${p.label}</a>`)}</nav>` : html`<span></span>`}
      <div class="top-end">
        ${u && u.staff ? html`<a class="icon-btn admin-btn" href="/admin" aria-label="Admin tools" title="Admin tools">${icon('shield', 19)}</a>` : ''}
        <button class="icon-btn" data-action="theme" type="button" aria-label="Switch light and dark mode">${icon('moon', 19)}</button>
        ${u ? html`<a class="avatar-link" href="#/profile" aria-label="Your profile (${u.username})">${avatar(u.username, u.avatarId)}</a>` : ''}
      </div>
    </div></header>
    ${S.offline && u ? html`<div class="notice info" role="status"><div class="wrap">${icon("refresh", 19)}<span>You are offline. Saved notes and your timetable still work. <a href="#/saved">Open saved notes</a></span></div></div>` : ''}
    ${S.state.notice && u ? html`<div class="notice ${S.state.notice.level}" role="status"><div class="wrap">${icon('bell', 19)}<span>${S.state.notice.text}</span></div></div>` : ''}
    <main id="view" class="wrap" tabindex="-1"></main>
    ${motto || foot ? html`<footer class="foot"><div class="wrap in">${foot ? html`<span>${foot}</span>` : ''}${motto ? html`<span class="motto">${motto}</span>` : ''}</div></footer>` : ''}
    <button class="fab-support" data-action="support-open" type="button" aria-label="Contact support">${icon('help', 22)}<span>Support</span></button>
    ${u ? html`<nav class="tabbar" aria-label="Main">${visiblePages().map((p) => html`<a class="tab ${cur === p.id ? 'on' : ''}" href="#${p.path}">${icon(p.icon, 22)}<span>${p.label}</span></a>`)}</nav>` : ''}`);
  if (oldView) document.getElementById('view').replaceWith(oldView); // keep the page the student is on
  document.body.classList.toggle('has-tabs', !!u);
  document.title = c.siteName + (cur === 'home' ? ' · ' + (c.tagline || 'Study smarter') : '');
}

function parse() {
  const raw0 = location.hash.replace(/^#/, '') || '/';
  const [p, q] = raw0.split('?');
  return { path: p.replace(/\/+$/, '') || '/', query: new URLSearchParams(q || ''), full: raw0 };
}
function currentId() {
  const { path } = parse();
  if (path === '/') return 'home';
  if (path === '/offline') return 'offline';
  const hit = PAGES.find((p) => p.path !== '/' && path.startsWith(p.path));
  if (hit) return hit.id;
  if (path.startsWith('/quiz/')) return 'quizzes';
  if (path === '/timetable') return 'events';
  if (path === '/share' || path === '/saved' || path === '/campus') return 'library';
  if (path === '/cgpa' || path === '/election' || path === '/bookmarks' || path === '/groups' || path.startsWith('/group/') || path === '/receipts' || path === '/paid' || path === '/review') return 'home';
  return '';
}

/* ---------- router ---------- */
let token = 0;
async function route() {
  if (!S.state) return;
  const my = ++token;
  const { path, query, full } = parse();
  let page;
  let params = {};
  if (path === '/') page = home;
  else if (path === '/library') page = library;
  else if (path === '/quizzes') page = quizzes;
  else if (path.startsWith('/quiz/')) { page = quizzes.runner; params = { id: path.slice(6) }; }
  else if (path === '/board') page = board;
  else if (path === '/events') page = events;
  else if (path === '/election') page = election;
  else if (path === '/timetable') page = timetable;
  else if (path === '/share') page = share;
  else if (path === '/saved') page = saved;
  else if (path === '/offline') page = offlinePg.page;
  else if (path === '/rules') page = guard.rules;
  else if (path === '/campus') page = campus;
  else if (path === '/verify' || path.startsWith('/verify/')) { page = verify; params = { code: path.slice(8) }; }
  else if (path === '/rep') page = rep;
  else if (path === '/cgpa') page = cgpa;
  else if (path === '/bookmarks') page = more.bookmarks;
  else if (path === '/groups') page = more.groups;
  else if (path.startsWith('/group/')) { page = more.group; params = { id: path.slice(7) }; }
  else if (path === '/receipts') page = more.receipts;
  else if (path === '/paid') page = paid;
  else if (path === '/ask') page = tutor;
  else if (path === '/review') page = reviewPg.review;
  else if (path === '/chat' || path.startsWith('/chat/')) { page = chat; params = { room: path.slice(6) }; }
  else if (path === '/profile') page = account.profile;
  else if (['/login', '/register', '/forgot'].includes(path)) { page = account.auth; params = { mode: path.slice(1) }; }
  else page = null;

  const isAuthPage = ['/login', '/register', '/forgot'].includes(path);
  // Opened with the offline PIN: only the downloads are reachable.
  if (S.pinMode && user() && !(path === '/offline' || path === '/saved' || path.startsWith('/quiz/'))) { go('/offline'); return; }
  // Everyone agrees to the student rules once (and again when the rules change) before using the app.
  if (user() && !S.offline && !S.pinMode && (user().rulesV || 0) < guard.RULES_V && path !== '/rules') { go('/rules'); return; }
  const isPublic = path === '/verify' || path.startsWith('/verify/'); // anyone may check a receipt
  if (!user() && !isAuthPage && !isPublic) { // logged-out visitors always land on the login page first
    go(path === '/' ? '/login' : '/login?next=' + encodeURIComponent(full));
    return;
  }

  renderChrome();
  const view = document.getElementById('view');
  if (!page) { mount(view, html`<div class="page"><div class="empty">${icon('search', 34)}<h2>Page not found</h2><p>That page does not exist.</p><p style="margin-top:14px"><a class="btn primary" href="#/">Go home</a></p></div></div>`); return; }
  if ((typeof page.needsLogin === 'function' ? page.needsLogin(ctxApi) : page.needsLogin) && !user()) { go('/login?next=' + encodeURIComponent(full)); return; }
  mount(view, html`<div class="page"><div class="skeleton"></div></div>`);
  try {
    const out = await page.render(ctxApi, params, query);
    if (my !== token) return;
    mount(view, html`<div class="page">${out}</div>`);
    if (page.after) page.after(ctxApi, view, params);
    pushask.maybe(ctxApi, path);
  } catch (e) {
    if (my !== token) return;
    if (e instanceof ApiError && e.status === 401) { await load(); go('/login?next=' + encodeURIComponent(full)); return; }
    mount(view, html`<div class="page"><div class="alert bad">${e.message}</div><button class="btn ghost" data-action="retry" type="button">Try again</button></div>`);
  }
  window.scrollTo(0, 0);
  const inQuiz = path.startsWith('/quiz/');
  document.body.classList.toggle('has-tabs', !inQuiz && !!user());
  document.body.classList.toggle('no-fab', inQuiz || path.startsWith('/chat/') || path === '/ask'); // keep the support button off quizzes and chat rooms, where it would cover buttons
}

/* ---------- global events ---------- */
actions.theme = () => toggleTheme();
actions.retry = () => route();
actions.share = async (el, ev) => {
  ev.preventDefault();
  const data = { title: config().siteName, text: config().tagline || 'Study with Altidian', url: siteOrigin() };
  try { if (navigator.share) { await navigator.share(data); return; } } catch (e) { return; }
  try { await navigator.clipboard.writeText(siteOrigin()); toast('Link copied. Paste it in your group.'); } catch (e) { toast(siteOrigin()); }
};
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) fn(el, ev, ctxApi);
});
document.addEventListener('submit', (ev) => {
  const f = ev.target.closest('form[data-submit]');
  if (!f) return;
  ev.preventDefault();
  const fn = actions[f.dataset.submit];
  if (fn) fn(f, ev, ctxApi);
});
document.addEventListener('input', (ev) => {
  const el = ev.target.closest('[data-input]');
  if (el && actions[el.dataset.input]) actions[el.dataset.input](el, ev, ctxApi);
});
document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-change]');
  if (el && actions[el.dataset.change]) actions[el.dataset.change](el, ev, ctxApi);
});
window.addEventListener('hashchange', route);
window.addEventListener('online', () => { if (S.offline) load().then(route).catch(() => {}); });
// Checks every 30 seconds. No activity for 20 minutes means logged out; one minute before that a warning shows.
let warned = false;
async function idleCheck() {
  if (!S.state || !S.state.user) { warned = false; return; }
  if (idle.expired()) {
    warned = false;
    // Log out on screen straight away. The server may be asleep (free hosting) and slow to answer, so the cookie is cleared in the background.
    S.pinMode = false; S.cutOff = true; S.state = Object.assign({}, S.state, { user: null, me: null, notice: null }); S.profile = null;
    renderChrome(); go('/login');
    api('POST', '/api/logout').catch(() => { /* offline: the cookie is cleared the next time the app loads */ });
    return;
  }
  if (idle.warning() && !warned) { warned = true; toast('You will be logged out in about a minute because of no activity. Tap anywhere to stay logged in.', 'bad'); }
  if (!idle.warning()) warned = false;
}
idle.watch(idleCheck);
// A quiet ping once a minute keeps the offline banner honest; it does not count as activity.
async function heartbeat() {
  if (!S.state || !S.state.user) return;
  try {
    await api('GET', '/api/ping'); if (S.offline) { load().then(route).catch(() => {}); return; }
    // Signed out from another place (too many devices, or an admin signed the account out)? Show it now, not at the next tap.
    const me = await api('GET', '/api/me'); if (!me.user && S.state && S.state.user) { await load(); route(); }
  }
  catch (e) { if (e.status === 0 && !S.offline) { S.offline = true; renderChrome(); if (/^#\/login/.test(location.hash)) route(); } }
}
setInterval(heartbeat, 60000);
window.addEventListener('online', () => { idleCheck(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat(); });

/* ---------- start ---------- */
(async function start() {
  try { await load(); } catch (e) {
    document.getElementById('shell').innerHTML = '<div class="wrap" style="padding-top:80px"><div class="alert bad">Could not load Altidian. Check your connection and refresh.</div></div>';
    return;
  }
  route();
})();

/* ---------- installable app (PWA) ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* app still works as a normal site */ }); });
}
