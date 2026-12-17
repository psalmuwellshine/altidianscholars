/* Small pieces shared by the AI tab and the note helper: the ••• menu, choosing a voice, asking for the microphone,
   the voice-call start check, and the saved chat list. */
import { html, icon, toast, dialog, aiName, aiVendor } from './ui.js';
import * as V from './voice.js';

export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export async function call(method, url, body) {
  let res;
  try { res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' }); }
  catch (e) { const err = new Error('Could not reach the server. Check your connection and try again.'); err.status = 0; throw err; }
  let data = null; try { data = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok) { const err = new Error((data && data.error) || 'Something went wrong. Please try again.'); err.status = res.status; err.data = data || {}; throw err; }
  return data;
}

export const newChatId = () => { const a = new Uint8Array(8); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach((_, i) => { a[i] = Math.floor(Math.random() * 256); }); return 'c' + Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('').slice(0, 14); };

export const autoOn = () => { try { return localStorage.getItem('alt-tutor-auto') === '1'; } catch (e) { return false; } };
export const setAuto = (v) => { try { localStorage.setItem('alt-tutor-auto', v ? '1' : '0'); } catch (e) { /* private mode */ } };

/* ---------- the ••• menu ---------- */
let openMenuEl = null;
export function closeMenu() { if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; } }
// items: { ic, label, sub, on, fn } or 'line'. `on` puts a tick beside the item.
export function openMenu(anchor, items) {
  closeMenu();
  const back = el('div', 'aim-back'); const m = el('div', 'aim'); m.setAttribute('role', 'menu');
  items.forEach((it) => {
    if (it === 'line') { m.appendChild(el('div', 'aim-line')); return; }
    const b = el('button', 'aim-item' + (it.danger ? ' danger' : '')); b.type = 'button'; b.setAttribute('role', 'menuitem');
    b.innerHTML = '<span class="aim-ic">' + icon(it.ic || 'star', 18).toString() + '</span>';
    const t = el('span', 'aim-t'); t.appendChild(el('b', '', it.label)); if (it.sub) t.appendChild(el('small', '', it.sub)); b.appendChild(t);
    if (it.on !== undefined) b.appendChild(el('span', 'aim-tick' + (it.on ? ' on' : ''), it.on ? '✓' : ''));
    b.addEventListener('click', () => { closeMenu(); setTimeout(() => it.fn && it.fn(), 0); });
    m.appendChild(b);
  });
  back.appendChild(m); document.body.appendChild(back); openMenuEl = back;
  const r = anchor.getBoundingClientRect(); const h = m.offsetHeight; const w = m.offsetWidth;
  const top = r.bottom + 8 + h > window.innerHeight - 12 ? Math.max(12, r.top - 8 - h) : r.bottom + 8;
  m.style.top = top + 'px'; m.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w)) + 'px';
  back.addEventListener('click', (e) => { if (e.target === back) closeMenu(); });
  back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); anchor.focus(); } });
  const first = m.querySelector('button'); if (first) first.focus();
}
export function moreButton(label) { const b = el('button', 'ask-x aim-more'); b.type = 'button'; b.setAttribute('aria-label', label || 'More'); b.setAttribute('aria-haspopup', 'menu'); b.title = label || 'More'; b.innerHTML = icon('more', 18).toString(); return b; }

/* ---------- choose a voice ---------- */
export function voiceDialog() {
  if (!V.canSpeak()) { dialog(html`<h3>${icon('volume', 20)} Voice</h3><p style="margin:12px 0">This browser cannot read aloud. Chrome on an Android phone works best.</p><div class="row end"><button class="btn ghost" data-close type="button">Close</button></div>`); return; }
  const { box } = dialog(html`<h3>${icon('volume', 20)} Choose ${aiName()}'s voice</h3>
    <p class="small muted" style="margin:6px 0 10px">Tap a name to hear it. Your choice is kept on this phone.</p>
    <div class="vc-list" role="radiogroup" aria-label="Voices"></div>
    <div class="vc-speed"><span>Speed</span><div class="ask-modes vc-modes"></div></div>
    <details style="margin-top:12px"><summary class="small">Want better voices?</summary><p class="small muted" style="margin-top:6px"><b>Android:</b> Settings, then Text-to-speech output, choose Google, then Install voice data and pick an English voice (UK, US or Nigerian).<br><b>iPhone:</b> Settings, then Accessibility, then Spoken Content, then Voices.</p></details>
    <div class="row end" style="margin-top:14px"><button class="btn ghost" data-close type="button">Done</button></div>`);
  const listEl = box.querySelector('.vc-list'); const modes = box.querySelector('.vc-modes');
  const draw = () => {
    listEl.textContent = '';
    const rows = [{ uri: '', name: 'Automatic', accent: 'Best match on this phone' }].concat(V.voiceList());
    if (rows.length === 1 && !V.voiceList().length) { listEl.appendChild(el('p', 'small muted', 'Voices are still loading on your phone. Wait a moment and open this again.')); }
    const cur = V.chosen();
    rows.forEach((v) => {
      const b = el('button', 'vc-row' + (v.uri === cur ? ' on' : '')); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', v.uri === cur ? 'true' : 'false');
      const t = el('span', 'vc-t'); t.appendChild(el('b', '', v.name)); t.appendChild(el('small', '', v.accent)); b.appendChild(t);
      b.appendChild(el('span', 'vc-hear', v.uri === cur ? 'Selected' : 'Hear'));
      b.addEventListener('click', () => {
        V.choose(v.uri); draw();
        V.speak(v.uri ? 'Hello, I am ' + v.name + '. Let us study together.' : 'Hello, I am ' + aiName() + '. Let us study together.', 'sample');
      });
      listEl.appendChild(b);
    });
  };
  draw(); const off = V.onVoices(() => { if (!listEl.isConnected) { off(); return; } draw(); });
  const SPEEDS = [['Slower', 0.8], ['Normal', 1], ['Faster', 1.2]];
  const drawSpeed = () => { modes.textContent = ''; SPEEDS.forEach(([t, r]) => { const on = Math.abs(V.rate() - r) < 0.05; const b = el('button', on ? 'on' : '', t); b.type = 'button'; b.addEventListener('click', () => { V.setRate(r); drawSpeed(); V.speak('This is how fast I will speak.', 'sample'); }); modes.appendChild(b); }); };
  drawSpeed();
  box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) V.stop(); });
}

/* ---------- the microphone ---------- */
export async function micState() { try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch (e) { return 'unknown'; } }

// Shows the few taps that turn a blocked microphone back on, and carries on by itself once it is allowed.
export function micHelp(onAllowed) {
  let off = null; let status = null;
  const { box, close } = dialog(html`<h3>${icon('micoff', 20)} Turn on the microphone</h3>
    <p style="margin:10px 0">Your phone has the microphone blocked for Altidian, so ${aiName()} cannot hear you. It takes about 20 seconds to fix:</p>
    <ol class="mic-steps"><li>Tap the <b>⋮</b> menu (three dots) at the top right of Chrome, then <b>Settings</b>.</li><li>Tap <b>Site settings</b>, then <b>Microphone</b>.</li><li>Make sure Microphone is on. If <b>altidian.com.ng</b> is listed under Blocked, tap it and choose <b>Allow</b>. Then come back here.</li></ol>
    <p class="small muted">Using the installed app? Go to your phone's <b>Settings → Apps → Altidian</b> (or <b>Chrome</b>) <b>→ Permissions → Microphone → Allow</b>.</p>
    <div class="row gap-s wrap-r" style="margin-top:12px"><button class="btn primary" data-retry type="button">${icon('mic', 17)} I have allowed it</button><button class="btn ghost" data-close type="button">Not now</button></div>`, { onClose: () => { if (status) status.onchange = null; if (off) off = null; } });
  const proceed = () => { close(); if (onAllowed) onAllowed(); };
  const retry = async () => {
    if ((await micState()) === 'granted') return proceed();
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); proceed(); }
    catch (e) { toast('The microphone is still blocked. Follow the steps, then tap this again.', 'bad'); }
  };
  box.querySelector('[data-retry]').addEventListener('click', retry);
  try { navigator.permissions.query({ name: 'microphone' }).then((p) => { status = p; p.onchange = () => { if (p.state === 'granted') proceed(); }; }); } catch (e) { /* not supported */ }
}

// Asks the phone for the microphone while the student's tap is still fresh. Resolves true when it is allowed.
export async function askMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return true; // let the speech service ask by itself
  const st = await micState();
  if (st === 'granted') return true;
  if (st === 'denied') return false;
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); return true; }
  catch (e) { if (e && e.name === 'NotFoundError') { toast('No microphone was found on this phone.', 'bad'); return null; } return false; }
}

/* ---------- starting a voice call: can this phone, has the student units, is the microphone on ---------- */
// info(): the live balance. onGetUnits(): opens the "Get units" screen. start(): opens the call. Nothing opens until all checks pass.
export async function callGate({ info, onGetUnits, start }) {
  const i = info(); V.stop();
  if (i.callOn === false) { toast('Voice calls are switched off for now.'); return; }
  if (!V.canListen() || !V.canSpeak()) {
    dialog(html`<h3>${icon('phone', 20)} Voice call</h3><p style="margin:12px 0">This browser cannot do voice calls. Chrome on an Android phone works best. You can still tap the speaker icon under any answer to hear it read aloud.</p><div class="row end"><button class="btn ghost" data-close type="button">Close</button></div>`); return;
  }
  if (i.units < i.callCost) {
    const { box } = dialog(html`<h3>${icon('phone', 20)} Voice call</h3><p style="margin:12px 0">A voice call uses <b>${i.callCost} unit${i.callCost === 1 ? '' : 's'}</b> for each reply, and you have <b>${i.units}</b>. Free daily turns do not cover calls. Units never expire.</p><div class="row gap-s wrap-r"><button class="btn gold" data-units type="button">${icon('plus', 16)} Get units</button><button class="btn ghost" data-close type="button">Close</button></div>`);
    box.querySelector('[data-units]').addEventListener('click', () => { box.querySelector('[data-close]').click(); onGetUnits(); }); return;
  }
  // Already allowed: no explaining screen, the call simply opens. Blocked: go straight to the steps. Only a first-timer sees the explanation.
  const ms = await micState();
  if (ms === 'granted') { start(); return; }
  if (ms === 'denied') { micHelp(start); return; }
  const { box, close } = dialog(html`<h3>${icon('phone', 20)} Call ${aiName()}</h3>
    <p style="margin:12px 0">Talk and it talks back, like a phone call. Each reply from ${aiName()} uses <b>${i.callCost} unit${i.callCost === 1 ? '' : 's'}</b> (you have ${i.units}).</p>
    <div class="mic-ask">${icon('mic', 20)}<span>${aiName()} needs your <b>microphone</b> to hear you. When your phone asks, tap <b>Allow</b>.</span></div>
    <p class="small muted">Your phone turns your voice into text (in Chrome this is done by Google), and the text is sent to ${aiVendor()} to get the answer. Nothing is recorded by Altidian.</p>
    <div class="row gap-s wrap-r" style="margin-top:14px"><button class="btn primary" data-go type="button">${icon('mic', 17)} Allow microphone and call</button><button class="btn ghost" data-close type="button">Not now</button></div>`);
  box.querySelector('[data-go]').addEventListener('click', async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    const ok = await askMic(); close();
    if (ok === true) start(); else if (ok === false) micHelp(start);
  });
}

/* ---------- saved chats ---------- */
const when = (t) => {
  const d = new Date(t); const now = new Date(); const day = (x) => Math.floor((new Date(x).setHours(0, 0, 0, 0)) / 86400000);
  const diff = day(now) - day(d);
  if (diff <= 0) return 'Today'; if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
};
const KIND = { teach: 'Teach me', ask: 'Question', call: 'Voice call' };
// file: only the chats of one note. onOpen(chat) gets the whole chat when the student taps one.
export async function historyDialog({ file, onOpen }) {
  const { box, close } = dialog(html`<h3>${icon('clock', 20)} Chat history</h3>
    <p class="small muted hx-note" style="margin:6px 0 10px">Only you can see these. The last 15 chats are kept for 60 days.</p>
    <div class="hx-list" aria-live="polite"><p class="small muted">Loading…</p></div>
    <div class="row gap-s wrap-r" style="margin-top:14px"><button class="btn ghost danger-t" data-clear type="button" hidden>${icon('trash', 16)} Delete all</button><button class="btn ghost" data-close type="button">Close</button></div>`);
  const listEl = box.querySelector('.hx-list'); const clr = box.querySelector('[data-clear]');
  async function load() {
    let out; try { out = await call('GET', '/api/ai/chats' + (file ? '?file=' + encodeURIComponent(file) : '')); } catch (e) { listEl.textContent = ''; listEl.appendChild(el('p', 'small muted', e.message)); return; }
    listEl.textContent = ''; clr.hidden = !out.chats.length;
    if (!out.chats.length) { listEl.appendChild(el('p', 'hx-empty', file ? 'No saved chats for this note yet.' : 'No saved chats yet. Your chats appear here after your first question.')); return; }
    out.chats.forEach((c) => {
      const row = el('div', 'hx-row'); const open = el('button', 'hx-open'); open.type = 'button';
      open.appendChild(el('b', '', c.title)); open.appendChild(el('small', '', (c.kind === 'note' ? 'Note' : KIND[c.mode] || 'Chat') + ' · ' + c.n + (c.n === 1 ? ' turn' : ' turns') + ' · ' + when(c.at)));
      open.addEventListener('click', async () => { try { const full = await call('GET', '/api/ai/chats/' + c.id); close(); if (onOpen) onOpen(full); } catch (e) { toast(e.message, 'bad'); } });
      const del = el('button', 'hx-del'); del.type = 'button'; del.setAttribute('aria-label', 'Delete this chat'); del.innerHTML = icon('trash', 16).toString();
      del.addEventListener('click', async () => { del.disabled = true; try { await call('DELETE', '/api/ai/chats/' + c.id); row.remove(); if (!listEl.querySelector('.hx-row')) load(); } catch (e) { del.disabled = false; toast(e.message, 'bad'); } });
      row.appendChild(open); row.appendChild(del); listEl.appendChild(row);
    });
  }
  clr.addEventListener('click', async () => {
    if (clr.dataset.sure !== '1') { clr.dataset.sure = '1'; clr.lastChild.textContent = ' Tap again to delete all'; setTimeout(() => { clr.dataset.sure = ''; clr.lastChild.textContent = ' Delete all'; }, 3500); return; }
    try { await call('DELETE', '/api/ai/chats'); load(); } catch (e) { toast(e.message, 'bad'); }
  });
  load();
}
