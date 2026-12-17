/* Voice for the AI tab and the note helper: read an answer aloud, and listen to the student during a call.
   Both use the phone's own browser (no extra service, no cost). The voices on offer and how well they understand accents
   depend on the phone; Chrome on Android works best. In Chrome the speech-to-text is done by Google's servers.
   The student picks a voice once (it is remembered on that phone). Voices are shown with Ijaw names. */
import * as SP from './speech.js';
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
const Rec = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
export const canSpeak = () => !!(synth && typeof window.SpeechSynthesisUtterance === 'function');
export const canListen = () => !!Rec;


// Takes the markdown-ish answer text and makes it sound natural when read out.
export function plain(text) {
  return String(text || '')
    .replace(/\*\*/g, '').replace(/\*/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/^\s*\(?([A-D])[.)]\s+/gm, '$1, ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s*\n+\s*/g, '. ').replace(/([.!?:])\s*\./g, '$1').replace(/\s{2,}/g, ' ').trim();
}
function chunks(text) { // short pieces: long ones get cut off by some phones
  const out = []; let cur = '';
  plain(text).split(/(?<=[.!?])\s+/).forEach((s) => { if ((cur + ' ' + s).length > 170 && cur) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s; });
  if (cur) out.push(cur); return out;
}

/* ---- which voice: the choice and the speed are kept by speech.js, so the Listen buttons in notes, quizzes and the AI all agree ---- */
const norm = (l) => String(l || '').replace('_', '-').toLowerCase();
export const onVoices = (f) => { if (!synth) return () => {}; const h = () => f(); synth.addEventListener('voiceschanged', h); return () => synth.removeEventListener('voiceschanged', h); };
export const rate = () => SP.getRate();
export const setRate = (r) => SP.setRate(r);
export const chosen = () => SP.voiceId() || '';
export const choose = (uri) => SP.chooseVoice(uri || null);

/* Ijaw names for the voices, so a student picks "Ebiere" or "Tari" instead of "Google UK English Female". The phone does not
   say who is speaking, so the name is only a label: it is matched to a female or male sounding voice when the phone says which. */
const FEMALE = ['Ebiere', 'Woyengi', 'Doubra', 'Ere', 'Fiye', 'Seiyefa'];
const MALE = ['Tari', 'Timi', 'Tonye', 'Dikio', 'Opuene', 'Ebi'];
const MIXED = ['Preye', 'Biriyai', 'Tubo', 'Ayibatonye', 'Ogere', 'Ebikebina'];
const ACCENT = { 'en-ng': 'Nigerian accent', 'en-gb': 'British accent', 'en-us': 'American accent', 'en-za': 'South African accent', 'en-au': 'Australian accent', 'en-in': 'Indian accent', 'en-ie': 'Irish accent', 'en-ca': 'Canadian accent', 'en-ke': 'Kenyan accent', 'en-gh': 'Ghanaian accent' };
const looksFemale = (n) => /female|woman|zira|samantha|susan|hazel|libby|sonia|aria|jenny|karen|moira|fiona|tessa|victoria|serena|kate|emily/i.test(n);
const looksMale = (n) => !looksFemale(n) && /\bmale\b|\bman\b|david|mark|george|ryan|daniel|alex\b|fred|guy|james|ethan|thomas|oliver|arthur/i.test(n);
const RANK = ['en-ng', 'en-gb', 'en-za', 'en-us'];

export function voiceList() {
  if (!synth) return [];
  const seen = new Set();
  const all = SP.listVoices().filter((v) => !seen.has(v.voiceURI + '|' + v.lang) && seen.add(v.voiceURI + '|' + v.lang));
  const rank = (v) => { const i = RANK.indexOf(norm(v.lang)); return i < 0 ? 9 : i; };
  all.sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)) || String(a.voiceURI).localeCompare(String(b.voiceURI)));
  const used = new Set(); const pools = { f: FEMALE, m: MALE, x: MIXED };
  const nextName = (kind) => {
    for (const pool of [pools[kind], MIXED, FEMALE, MALE]) { const n = pool.find((x) => !used.has(x)); if (n) { used.add(n); return n; } }
    let k = 2; const base = pools[kind][0]; while (used.has(base + ' ' + k)) k++; used.add(base + ' ' + k); return base + ' ' + k;
  };
  return all.slice(0, 14).map((v) => {
    const kind = looksFemale(v.name) ? 'f' : looksMale(v.name) ? 'm' : 'x';
    return { uri: v.voiceURI, name: nextName(kind), accent: ACCENT[norm(v.lang)] || v.lang, lang: v.lang };
  });
}

let gen = 0; let playing = ''; const subs = new Set();
const tell = () => subs.forEach((f) => { try { f(playing); } catch (e) { /* ignore */ } });
export const onChange = (f) => { subs.add(f); return () => subs.delete(f); };
export const nowPlaying = () => playing;

// Reads text aloud. key says which message it is, so its button can show "stop". Calls done() when it finishes or is stopped.
// opts.uri speaks with one particular voice without choosing it (used to let a student hear a voice first).
export function speak(text, key, done, opts) {
  if (!canSpeak()) { if (done) done(false); return; }
  stop(); const my = ++gen; const parts = chunks(text);
  if (!parts.length) { if (done) done(true); return; }
  playing = key || 'x'; tell(); let i = 0;
  const next = () => {
    if (my !== gen) return;
    if (i >= parts.length) { playing = ''; tell(); if (done) done(true); return; }
    const u = new SpeechSynthesisUtterance(parts[i++]);
    let v = null;
    if (opts && opts.uri) v = (synth.getVoices() || []).find((x) => x.voiceURI === opts.uri) || null;
    if (!v) v = SP.currentVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
    u.rate = SP.getRate(); u.pitch = 1;
    u.onend = next; u.onerror = () => { if (my === gen) { playing = ''; tell(); if (done) done(false); } };
    try { synth.speak(u); } catch (e) { if (my === gen) { playing = ''; tell(); if (done) done(false); } } // never leave a call hanging if the phone refuses to speak
  };
  setTimeout(next, 60); // a short pause after cancel() makes phones more reliable
}
export function stop() {
  gen++; if (synth) { try { synth.cancel(); } catch (e) { /* ignore */ } }
  if (playing) { playing = ''; tell(); }
}

// Listens once. The call ends the listening by itself when the student stops talking.
export function listen({ lang, onInterim, onFinal, onEnd, onError }) {
  if (!Rec) { if (onError) onError('unsupported'); return { stop() {} }; }
  const r = new Rec(); r.lang = lang || 'en-NG'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let got = false; let ended = false;
  r.onresult = (e) => {
    let interim = ''; let fin = '';
    for (let i = e.resultIndex; i < e.results.length; i++) { const res = e.results[i]; if (res.isFinal) fin += res[0].transcript; else interim += res[0].transcript; }
    if (interim && onInterim) onInterim(interim.trim());
    if (fin.trim()) { got = true; if (onFinal) onFinal(fin.trim()); }
  };
  r.onerror = (e) => { if (onError) onError(e.error || 'error'); };
  r.onend = () => { if (ended) return; ended = true; if (onEnd) onEnd(got); };
  try { r.start(); } catch (e) { ended = true; if (onError) onError('start'); }
  return { stop() { ended = true; try { r.abort(); } catch (e) { /* ignore */ } } };
}
