// "Discuss in chat": send one quiz question to a chat room or a personal chat so classmates can talk about it.
import { html, icon, api, toast, dialog } from '../core/ui.js';

const L = ['A', 'B', 'C', 'D', 'E', 'F'];
export const discussButton = (quizId, qi) => html`<button class="btn ghost small" data-action="q-discuss" data-quiz="${quizId}" data-qi="${qi}" type="button">${icon('chat', 15)} Discuss</button>`;

let target = null; // { quizId, qi }
let closeBox = null;

// The question as it appears inside a chat message. The answer stays hidden until someone taps Show answer.
export function questionCard(m) {
  const q = m.question; const note = String(m.text || '').split('\n').slice(1).join('\n').trim();
  return html`<div class="qcard"><div class="qc-h">${icon('quiz', 15)} <b>Question ${q.n}</b> <span>${q.title}${q.course ? ' · ' + q.course : ''}</span></div>
    <p class="qc-q">${q.q}</p>
    <ol class="qc-o">${q.o.map((o, i) => html`<li><b>${L[i]}</b> ${o}</li>`)}</ol>
    ${note ? html`<p class="qc-note">${note}</p>` : ''}
    <div class="qc-a" data-quiz="${q.quizId}" data-qi="${q.qi}"><button type="button" class="btn ghost small" data-action="q-card-answer" data-quiz="${q.quizId}" data-qi="${q.qi}">Show answer</button> <a class="btn ghost small" href="#/quizzes">Open quizzes</a></div></div>`;
}

export const actions = {
  async 'q-discuss'(el, ev, { user }) {
    if (!user()) { location.hash = '#/login'; return; }
    target = { quizId: el.dataset.quiz, qi: Number(el.dataset.qi) };
    let data;
    try { data = await api('GET', '/api/chat/rooms'); } catch (e) { toast(e.message || 'Chat is not available right now.', 'bad'); return; }
    const rooms = data.rooms || []; const dms = data.dms || [];
    if (data.muted) { toast('An admin has muted you in chat.', 'bad'); return; }
    const postable = rooms.filter((r) => !r.readOnly);
    const { box, close } = dialog(html`<h3>${icon('chat', 20)} Discuss this question</h3>
      <p class="small muted" style="margin:6px 0 10px">Pick where to send it. Classmates see the question and its options. The answer stays hidden until they tap Show answer.</p>
      <label class="field"><span>Add a message (optional)</span><textarea id="qd-note" rows="2" maxlength="300" placeholder="Why is it B? I thought it was C."></textarea></label>
      <div class="qd-list">${postable.length ? postable.map((r) => html`<button type="button" class="qd-i" data-action="q-discuss-send" data-room="${r.id}"><b>${r.name}</b><span>${r.desc || 'Chat room'}</span></button>`) : html`<p class="muted small">No chat room is open for you yet. Set your department and level in Profile.</p>`}
      ${dms.slice(0, 6).map((d) => html`<button type="button" class="qd-i" data-action="q-discuss-send" data-room="${d.id}"><b>${d.other.name}</b><span>Personal chat</span></button>`)}</div>
      <div class="row end" style="margin-top:12px"><button class="btn ghost" type="button" data-close>Cancel</button></div>`);
    closeBox = close; box.dataset.qd = '1';
  },
  async 'q-discuss-send'(el) {
    if (!target) return; const room = el.dataset.room; const note = (document.getElementById('qd-note') || {}).value || '';
    document.querySelectorAll('.qd-i').forEach((b) => { b.disabled = true; });
    try {
      await api('POST', '/api/chat/share-question', { room, quizId: target.quizId, qi: target.qi, note });
      toast('Sent to chat.'); if (closeBox) closeBox();
      const name = el.querySelector('b') ? el.querySelector('b').textContent : 'chat';
      toast('Open Chat to see it in ' + name + '.');
    } catch (e) { document.querySelectorAll('.qd-i').forEach((b) => { b.disabled = false; }); toast(e.message, 'bad'); }
  },
  async 'q-card-answer'(el) {
    const wrap = el.closest('.qc-a'); el.disabled = true;
    try {
      const r = await api('GET', '/api/chat/question-answer?quiz=' + encodeURIComponent(el.dataset.quiz) + '&qi=' + encodeURIComponent(el.dataset.qi));
      const box = document.createElement('div'); box.className = 'qc-ans';
      const b = document.createElement('b'); b.textContent = 'Answer: ' + L[r.index] + '. ' + r.answer; box.appendChild(b);
      if (r.why) { const p = document.createElement('p'); p.textContent = r.why; box.appendChild(p); }
      wrap.replaceChildren(box);
    } catch (e) { el.disabled = false; toast(e.message, 'bad'); }
  },
};
