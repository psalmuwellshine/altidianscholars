/* The voice call screen, used by the AI tab and by the note helper. The caller says how a question is answered
   (ask) and what to do when the call ends (onEnd), so the same screen works for both. */
import { icon, toast, aiName } from './ui.js';
import * as V from './voice.js';
import { el, micHelp } from './aitools.js';

// opts: ask(text) -> the server's answer ({ answer, units, ... }); info() -> { units, callCost }; onTurn(text, out);
//       hasHistory; onEnd(message); greeting (optional)
export function startCall(opts) {
  const cs = { active: true, paused: false, muted: false, silent: 0, turns: 0, rec: null, heard: '', t0: Date.now(), state: '' };
  const info = () => opts.info();
  const ov = el('div', 'call'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Voice call with ' + aiName() + '');
  ov.innerHTML = '<div class="call-top"><b>' + aiName() + '</b><span class="call-time">0:00</span></div>'
    + '<button class="call-orb" type="button" aria-label="Tap to interrupt or to speak"><img src="/logo.png" alt="" width="64" height="72"></button>'
    + '<p class="call-status" aria-live="polite"></p><div class="call-cap" aria-live="polite"></div>'
    + '<p class="call-cost"></p>'
    + '<div class="call-btns"><button class="call-btn mute" type="button" aria-label="Mute microphone">' + icon('mic', 24).toString() + '</button><button class="call-btn end" type="button" aria-label="End call">' + icon('phone', 24).toString() + '</button></div>'
    + '<p class="call-help">Tap the circle to interrupt or to speak.</p>';
  document.body.appendChild(ov); document.body.classList.add('call-open');
  const $ = (q) => ov.querySelector(q); const orb = $('.call-orb'); const statusEl = $('.call-status'); const cap = $('.call-cap'); const muteBtn = $('.mute');
  const label = { listening: 'Listening… speak now', thinking: 'Thinking…', speaking: 'Speaking…', muted: 'Microphone is off. Tap the circle to speak.' };
  const setState = (st) => { cs.state = st; ov.dataset.state = st; statusEl.textContent = label[st] || ''; };
  const caption = (txt, who) => { cap.textContent = txt; cap.dataset.who = who; cap.scrollTop = 0; };
  const costLine = () => { const i = info(); $('.call-cost').textContent = i.callCost + ' unit' + (i.callCost === 1 ? '' : 's') + ' per reply · ' + i.units + ' unit' + (i.units === 1 ? '' : 's') + ' left'; };
  costLine();
  const timer = setInterval(() => { const sec = Math.floor((Date.now() - cs.t0) / 1000); $('.call-time').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); if (sec > 30 * 60) endCall('The call reached the 30 minute limit. Start another when you are ready.'); }, 1000);

  function endCall(msg, mic) {
    if (!cs.active) return; cs.active = false; clearInterval(timer);
    if (cs.rec) { cs.rec.stop(); cs.rec = null; } V.stop();
    window.removeEventListener('pagehide', pause); document.removeEventListener('visibilitychange', onVis); document.removeEventListener('keydown', onKey);
    if (lock) { try { lock.release(); } catch (e) { /* already released */ } lock = null; }
    ov.remove(); document.body.classList.remove('call-open');
    if (mic) micHelp(() => toast('Microphone is on. Start the call again.')); else toast(msg || 'Call ended. It is saved in your chat history.');
    if (opts.onEnd) opts.onEnd(msg);
  }
  // Keeps the screen on while the call is open, so it does not go dark in the middle of a conversation.
  let lock = null;
  const keepAwake = async () => {
    try {
      if (!('wakeLock' in navigator) || lock || !cs.active || document.hidden) return;
      const l = await navigator.wakeLock.request('screen'); lock = l;
      l.addEventListener('release', () => { if (lock === l) lock = null; });
    } catch (e) { lock = null; /* not supported, or the phone refused (battery saver) */ }
  };
  keepAwake();
  // If the student leaves the page or presses the power button, the call waits instead of ending. Chrome cannot listen while the
  // screen is off, so listening stops, and it carries on by itself when they come back. After 3 minutes away the call ends.
  // Some phones tell the page the screen went off AFTER the microphone has already stopped, so a stopped microphone or an error
  // while the page is hidden is never treated as the end of the call: it only pauses it.
  let away = 0; cs.pending = '';
  const pause = () => { if (!cs.active) return; if (!away) away = Date.now(); cs.paused = true; if (cs.rec) { try { cs.rec.stop(); } catch (e) { /* ignore */ } cs.rec = null; } V.stop(); };
  const onVis = () => {
    if (!cs.active) return;
    if (document.hidden) { pause(); return; }
    if (away && Date.now() - away > 3 * 60 * 1000) return endCall('The call ended because you were away for a while.');
    away = 0; cs.paused = false; cs.silent = 0; keepAwake();
    if (cs.pending) { const t = cs.pending; cs.pending = ''; say(t, hear); return; } // an answer that came while the screen was off is read now
    if (cs.state === 'thinking') return; // the answer is still on its way and will be read when it arrives
    if (!cs.muted && (cs.state === 'listening' || cs.state === 'speaking')) hear();
  };
  const onKey = (ev) => { if (ev.key === 'Escape') endCall(); };
  document.addEventListener('visibilitychange', onVis); document.addEventListener('keydown', onKey); window.addEventListener('pagehide', pause);

  function say(text, then) { caption(V.plain(text), 'ai'); setState('speaking'); V.speak(text, 'call', then ? () => { if (cs.active) then(); } : null); }
  function hear() {
    if (!cs.active || cs.paused) return;
    if (cs.muted) { setState('muted'); return; }
    setState('listening'); cs.heard = '';
    cs.rec = V.listen({
      lang: 'en-NG',
      onInterim: (t) => caption(t, 'you'),
      onFinal: (t) => { cs.heard = t; },
      onEnd: () => {
        cs.rec = null; if (!cs.active || cs.paused || cs.state !== 'listening') return;
        if (document.hidden) { pause(); return; }
        if (cs.heard) { const t = cs.heard; cs.heard = ''; cs.silent = 0; ask(t); return; }
        cs.silent++;
        if (cs.silent >= 4) return endCall('Nobody spoke for a while, so the call ended.');
        if (cs.silent === 2) say('Are you still there?', hear); else hear();
      },
      onError: (e) => {
        if (cs.paused || e === 'no-speech' || e === 'aborted') return;
        // wait a moment: if the screen is going off, the phone reports these errors first and the page is told about it a little later
        setTimeout(() => {
          if (!cs.active) return;
          if (document.hidden || cs.paused) { pause(); return; }
          if (e === 'not-allowed' || e === 'service-not-allowed') endCall('', true);
          else if (e === 'network') endCall('Voice calls need an internet connection. Check your data and call again.');
          else if (e === 'audio-capture') endCall('No microphone was found on this phone.');
        }, 700);
      },
    });
  }
  async function ask(text) {
    setState('thinking'); caption(text, 'you');
    try {
      const out = await opts.ask(text);
      if (!cs.active) return;
      cs.turns++; if (opts.onTurn) opts.onTurn(text, out); costLine();
      if (cs.paused || document.hidden) { caption(V.plain(out.answer), 'ai'); cs.pending = out.answer; setState('speaking'); return; } // read when they come back
      if (out.units < out.callCost) { say(out.answer, () => endCall('You have used all your units for calls. Get more units to keep talking.')); return; }
      if (cs.turns >= 60) { say(out.answer, () => endCall('That was a long call, so it ended. Start another any time.')); return; }
      say(out.answer, hear);
    } catch (e) {
      if (!cs.active) return;
      if (e.status === 429 && e.data && e.data.reason === 'units') { if (opts.onTurn) opts.onTurn(null, e.data); return endCall('You are out of units for calls. Get more units to keep talking.'); }
      if (e.status === 403 || (e.status === 503 && /resting/i.test(e.message))) return endCall(e.message);
      say('Sorry, something went wrong. Please say that again.', hear);
    }
  }
  orb.addEventListener('click', () => {
    if (cs.state === 'speaking') { V.stop(); hear(); }
    else if (cs.state === 'muted') { cs.muted = false; muteBtn.classList.remove('on'); muteBtn.innerHTML = icon('mic', 24).toString(); hear(); }
  });
  muteBtn.addEventListener('click', () => {
    cs.muted = !cs.muted; muteBtn.classList.toggle('on', cs.muted); muteBtn.innerHTML = icon(cs.muted ? 'micoff' : 'mic', 24).toString(); muteBtn.setAttribute('aria-pressed', cs.muted ? 'true' : 'false');
    if (cs.muted) { if (cs.rec) { cs.rec.stop(); cs.rec = null; } if (cs.state === 'listening') setState('muted'); } else if (cs.state === 'muted') hear();
  });
  $('.end').addEventListener('click', () => endCall());
  $('.end').focus();
  say(opts.greeting || (opts.hasHistory ? 'Welcome back. Tell me what you want to continue with.' : 'Hello, this is ' + aiName() + '. What would you like to learn today?'), hear);
}
