/* Downloads: notes and quizzes saved on this phone. This page, and the PIN card on the login screen, work with no internet. */
import { html, icon, dialog, toast, kindLabel, ago } from '../core/ui.js';
import { list } from '../core/offline.js';
import * as pack from '../core/offlinepack.js';
import * as idle from '../core/idle.js';
import { loadSnapshot } from '../core/offline.js';
import { emptyState } from './shared.js';

// Asks the student to choose the offline PIN. Resolves true once it is saved, false if they skip.
export function askPin(user, change) {
  return new Promise((resolve) => {
    let done = false;
    const { box, close } = dialog(html`<h3>${icon('lock', 20)} ${change ? 'Change your offline PIN' : 'Choose an offline PIN'}</h3>
      <p style="margin:10px 0">If the app logs you out and you have no internet, this PIN opens your downloads, and only your downloads. Pick 4 to 6 digits you will remember.</p>
      <div id="pin-msg" class="alert bad" hidden role="alert"></div>
      <form id="pin-form"><label class="field"><span>New PIN</span><input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="6" autocomplete="off" required autofocus></label>
      <label class="field"><span>Type it again</span><input name="pin2" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="6" autocomplete="off" required></label>
      <div class="row gap-s wrap-r"><button class="btn primary" type="submit">Save PIN</button><button class="btn ghost" data-close type="button">Not now</button></div></form>`, { onClose: () => { if (!done) resolve(false); } });
    box.querySelector('#pin-form').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = ev.currentTarget; const msg = box.querySelector('#pin-msg');
      const a = f.pin.value.trim(); const b = f.pin2.value.trim();
      const fail = (t) => { msg.textContent = t; msg.hidden = false; };
      if (!pack.validPin(a)) return fail('Use 4 to 6 digits, numbers only.');
      if (a !== b) return fail('The two PINs are not the same.');
      try { await pack.setPin(user, a); done = true; close(); resolve(true); toast('Offline PIN saved.'); } catch (e) { fail(e.message); }
    });
  });
}

// Shown on the login screen when there is no internet and this phone has downloads behind a PIN.
export function card(S) {
  const rec = (S.offline || navigator.onLine === false) && pack.lastPin();
  if (!rec) return '';
  return html`<div class="card auth" style="margin-bottom:14px"><h3>${icon('download', 20)} No internet?</h3>
    <p class="small muted" style="margin:6px 0 12px">Open the notes and quizzes you downloaded, as <b>${rec.user.username}</b>, with your offline PIN. Your account stays locked until you log in with data.</p>
    <div id="off-msg" class="alert bad" hidden role="alert"></div>
    <form data-submit="offline-open"><label class="field"><span>Offline PIN</span><input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" required></label>
    <button class="btn gold block" type="submit">Open my downloads</button></form></div>`;
}

export const page = {
  needsLogin: true,
  async render({ S, user }) {
    const u = user(); const quizzes = pack.quizMeta(u.id); const notes = list(); const waiting = pack.queue(u.id).length;
    return html`<div class="sec-head"><div><h2>Downloads</h2><p>Notes and quizzes saved on this phone. They open with no data.</p></div></div>
      ${waiting ? html`<div class="alert info">${icon('refresh', 18)} <b>${waiting}</b> quiz score${waiting === 1 ? '' : 's'} taken offline ${waiting === 1 ? 'is' : 'are'} waiting. ${waiting === 1 ? 'It' : 'They'} will count on Ranks when you are online and logged in.</div>` : ''}
      <section class="sec"><h3>Quizzes</h3>
      ${quizzes.length ? html`<div class="card flat"><ol class="lb">${quizzes.map((m) => html`<li><span class="ico-box">${icon('quiz', 20)}</span><span class="grow"><b>${m.title}</b><br><span class="tiny muted">${m.course} · ${m.count} questions · saved ${ago(m.savedAt)}</span></span>
        <a class="btn primary small" href="#/quiz/${m.id}">Start</a>
        <button class="icon-btn small-ic" data-action="offline-quiz-del" data-id="${m.id}" type="button" aria-label="Remove ${m.title} from downloads">${icon('trash', 15)}</button></li>`)}</ol></div>`
        : emptyState('download', 'No quizzes downloaded', 'On the Quizzes page, tap ••• on a quiz and choose "Download for offline".')}</section>
      <section class="sec"><h3>Notes</h3>
      ${notes.length ? html`<p class="muted small">You have ${notes.length} note${notes.length === 1 ? '' : 's'} saved for offline reading.</p><a class="btn ghost small" href="#/saved">Open saved notes</a>` : html`<p class="muted small">Nothing saved yet. Tap "Save offline" on a note in the library.</p>`}</section>
      <section class="sec"><div class="row gap-s wrap-r"><button class="btn ghost small" data-action="offline-pin" type="button">${icon('lock', 15)} ${pack.hasPin(u.id) ? 'Change offline PIN' : 'Set offline PIN'}</button>
        ${S.pinMode ? html`<button class="btn ghost small" data-action="offline-lock" type="button">${icon('logout', 15)} Lock</button>` : ''}</div></section>`;
  },
};

export const actions = {
  async 'offline-open'(form, ev, { S, go }) {
    const msg = document.getElementById('off-msg'); const fail = (t) => { if (msg) { msg.textContent = t; msg.hidden = false; } };
    let u = null;
    try { u = await pack.checkPin(form.pin.value.trim()); } catch (e) { return fail(e.message); }
    if (!u) return fail('That PIN is not right.');
    const snap = loadSnapshot(); if (!snap) return fail('Open Altidian once with data first, so there is something to show.');
    const quizzes = (await pack.loadQuizzes(u.id)).map((q) => Object.assign({}, q, { count: q.questions.length }));
    S.state = Object.assign({}, snap, { user: u, me: { points: 0, done: 0, best: {}, missed: {}, nick: '', position: null, rank: { title: '' }, review: { due: 0, later: 0 }, weak: [] }, quizzes, materials: [], notice: null });
    S.offline = true; S.pinMode = true; S.cutOff = false; S.profile = null; idle.touch(true);
    go('/offline');
    if (location.hash === '#/offline') window.dispatchEvent(new HashChangeEvent('hashchange'));
  },
  'offline-lock'(el, ev, { S, go }) {
    S.pinMode = false; idle.forget(); S.state = Object.assign({}, S.state, { user: null, me: null, notice: null }); S.cutOff = false; go('/login');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  },
  async 'offline-pin'(el, ev, { user, renderView }) { const u = user(); if (u && await askPin(u, pack.hasPin(u.id))) renderView(); },
  async 'offline-quiz-del'(el, ev, { user, renderView }) { const u = user(); await pack.removeQuiz(el.dataset.id, u.id); toast('Removed from downloads.'); renderView(); },
  async 'quiz-download'(el, ev, { S, user }) {
    const u = user(); const q = S.state.quizzes.find((x) => x.id === el.dataset.id); if (!u || !q) return;
    if (pack.quizSaved(q.id, u.id)) { await pack.removeQuiz(q.id, u.id); toast('Removed from downloads.'); return; }
    if (!pack.hasPin(u.id) && !(await askPin(u, false))) { toast('Quiz not downloaded. Set an offline PIN first, so it can be opened with no internet.'); return; }
    try { await pack.saveQuiz(q, u.id); toast('Downloaded. Open it from Saved offline, even with no data.'); } catch (e) { toast(e.message, 'bad'); }
  },
};
