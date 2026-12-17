/* Downloaded quizzes, the offline PIN, and scores taken with no internet.
   - Quizzes are saved in Cache Storage (no 5 MB limit like localStorage), next to the notes saved for offline reading.
   - The PIN opens ONLY the downloads when the app has logged the student out and there is no internet. Only a salted hash is kept.
   - A score taken offline waits in a queue and is sent when the student is back online and logged in. The server marks the answers again. */
import { CACHE } from './offline.js';

const META = 'alt-offline-quizzes'; const PINS = 'alt-offline-pins'; const QUEUE = 'alt-offline-queue'; const TRIES = 'alt-offline-tries';
const rd = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const qUrl = (id) => '/__offline/quiz/' + id;

/* ---------- the PIN ---------- */
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function derive(pin, saltHex) {
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' }, key, 256));
}
export const validPin = (p) => /^\d{4,6}$/.test(String(p || ''));
export const pinFor = (uid) => (rd(PINS, {}) || {})[uid] || null;
export const hasPin = (uid) => !!pinFor(uid);
// The most recent student who set a PIN on this phone: the one the offline button opens for.
export function lastPin() { const all = rd(PINS, {}); const rows = Object.values(all).sort((a, b) => b.at - a.at); return rows[0] || null; }
export async function setPin(user, pin) {
  if (!validPin(pin)) throw new Error('Use 4 to 6 digits for the PIN.');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const all = rd(PINS, {}); all[user.id] = { uid: user.id, user: { id: user.id, username: user.username, avatarId: user.avatarId || '', facultyId: user.facultyId, departmentId: user.departmentId, level: user.level }, salt, hash: await derive(pin, salt), at: Date.now() };
  if (!wr(PINS, all)) throw new Error('Your phone has no room left to save this.');
}
// Returns the saved student when the PIN is right, null when it is wrong; throws when too many wrong tries.
export async function checkPin(pin) {
  const t = rd(TRIES, { n: 0, until: 0 });
  if (t.until > Date.now()) throw new Error('Too many wrong tries. Wait ' + Math.ceil((t.until - Date.now()) / 1000) + ' seconds, or log in with your password when you have data.');
  const rec = lastPin(); if (!rec || !validPin(pin)) return null;
  if ((await derive(String(pin), rec.salt)) === rec.hash) { wr(TRIES, { n: 0, until: 0 }); return rec.user; }
  const n = (t.n || 0) + 1; wr(TRIES, { n: n >= 5 ? 0 : n, until: n >= 5 ? Date.now() + 60000 : 0 });
  return null;
}
export const clearPin = (uid) => { const all = rd(PINS, {}); delete all[uid]; wr(PINS, all); };

/* ---------- downloaded quizzes ---------- */
export const quizMeta = (uid) => rd(META, []).filter((m) => !uid || m.uid === uid).sort((a, b) => b.savedAt - a.savedAt);
export const quizSaved = (id, uid) => quizMeta(uid).some((m) => m.id === id);
export const canDownload = (q) => !!q && !q.locked && Array.isArray(q.questions) && q.questions.length > 0;
export async function saveQuiz(q, uid) {
  if (!canDownload(q)) throw new Error('This quiz cannot be downloaded.');
  if (!('caches' in window)) throw new Error('This browser cannot save quizzes for offline use.');
  try { await (await caches.open(CACHE)).put(qUrl(q.id), new Response(JSON.stringify(q), { headers: { 'content-type': 'application/json' } })); }
  catch (e) { throw new Error('Your phone has no room left to save this.'); }
  const all = rd(META, []).filter((m) => !(m.id === q.id && m.uid === uid));
  all.push({ id: q.id, uid, title: q.title, course: q.course, count: q.questions.length, paid: !!q.paid, savedAt: Date.now() });
  wr(META, all);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* optional */ }
}
export async function removeQuiz(id, uid) {
  const all = rd(META, []); const rest = all.filter((m) => !(m.id === id && m.uid === uid)); wr(META, rest);
  if (!rest.some((m) => m.id === id) && 'caches' in window) { try { await (await caches.open(CACHE)).delete(qUrl(id)); } catch (e) { /* ignore */ } }
}
export async function loadQuizzes(uid) {
  const out = []; if (!('caches' in window)) return out;
  const c = await caches.open(CACHE);
  for (const m of quizMeta(uid)) { try { const r = await c.match(qUrl(m.id)); if (r) out.push(await r.json()); } catch (e) { /* skip a damaged one */ } }
  return out;
}

/* ---------- scores taken with no internet ---------- */
export const queue = (uid) => rd(QUEUE, []).filter((x) => !uid || x.uid === uid);
export function enqueue(uid, quizId, answers) { const all = rd(QUEUE, []); all.push({ uid, quizId, answers, at: Date.now() }); return wr(QUEUE, all.slice(-100)); }
// Sends the waiting scores for this student. A score the server refuses for good (quiz removed or changed) is dropped; a network failure keeps it.
export async function sync(uid, api) {
  const mine = queue(uid); if (!mine.length) return 0; let sent = 0;
  for (const it of mine) {
    try { await api('POST', '/api/scores', { quizId: it.quizId, answers: it.answers }); sent++; drop(it); }
    catch (e) { if (e && (e.status === 0 || e.status === 401 || e.status === 429 || e.status >= 500)) break; drop(it); } // keep it when the network, the login or the server is the problem
  }
  return sent;
}
function drop(it) { wr(QUEUE, rd(QUEUE, []).filter((x) => !(x.uid === it.uid && x.quizId === it.quizId && x.at === it.at))); }
