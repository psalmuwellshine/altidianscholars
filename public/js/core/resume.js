/* "Continue where you left off": the quiz a student stopped halfway and the last note they opened.
   Both are remembered on the phone itself (nothing new on the server), and only for a few days. */
const NOTE = 'alt-last-note:';
const QUIZ_DAYS = 3; // same as the quiz's own saved-run lifetime
const NOTE_DAYS = 14;
const DAY = 86400000;
const uidOf = (u) => (u && u.id) || 'guest';

export function noteOpened(u, m) {
  if (!m || !m.id) return;
  try { localStorage.setItem(NOTE + uidOf(u), JSON.stringify({ id: m.id, t: Date.now() })); } catch (e) { /* storage blocked: the card simply will not show */ }
}
export function lastNote(u, materials) {
  try {
    const d = JSON.parse(localStorage.getItem(NOTE + uidOf(u)) || 'null');
    if (!d || Date.now() - d.t > NOTE_DAYS * DAY) return null;
    const m = (materials || []).find((x) => x.id === d.id && !x.locked);
    return m ? { m, t: d.t } : null;
  } catch (e) { return null; }
}
// Quizzes with a saved, unfinished run (the quiz page keeps these under alt-run:<student>:<quiz>:<mode>).
export function unfinishedQuizzes(u, quizzes) {
  const out = []; const prefix = 'alt-run:' + uidOf(u) + ':';
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); if (!k || k.indexOf(prefix) !== 0) continue;
      const [quizId, mode] = k.slice(prefix.length).split(':');
      const q = (quizzes || []).find((x) => x.id === quizId); if (!q || q.locked) continue;
      const d = JSON.parse(localStorage.getItem(k) || 'null');
      if (!d || d.v !== 1 || Date.now() - d.t > QUIZ_DAYS * DAY || !Array.isArray(d.list)) continue;
      out.push({ q, mode: mode || 'full', at: d.t, i: Math.min(d.i + 1, d.list.length), of: d.list.length });
    }
  } catch (e) { /* ignore */ }
  return out.sort((a, b) => b.at - a.at);
}
