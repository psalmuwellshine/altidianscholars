'use strict';
/* Exam season: once an exam or test is close, reminders get more frequent and more personal.
   - Every student whose class has an exam or test inside the window gets a daily nudge (evening).
   - In the last 3 days they also get a morning one.
   - The message names the nearest paper, counts down, and points to the weakest quiz in that course
     (or one they have not tried, or a note to read). */
const Ac = require('./academics');
const DAY = 86400000;
const firstName = (u) => String(u.username || '').trim().split(/\s+/)[0] || 'there';

const applies = (t, u) => {
  if (t.uid) return t.uid === u.id;
  if (t.departmentId && t.departmentId !== u.departmentId) return false;
  if (t.level && Number(t.level) !== Number(u.level)) return false;
  return true;
};
const when = (d) => (d <= 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days');
const tone = (d) => (d <= 1 ? 'Last push' : d <= 3 ? 'Final stretch' : d <= 7 ? 'Exam week' : 'Exams are coming');

// One message for one student, or null when none of their papers is inside the window.
function messageFor(u, papers, ctx, slot) {
  const mine = papers.filter((t) => applies(t, u)).sort((a, b) => a.d - b.d); if (!mine.length) return null;
  const t = mine[0]; const code = t.course || '';
  const quizzes = ctx.quizzes.filter((q) => !q.hidden && !q.publishAt && q.course === code);
  const best = (ctx.scores.get(u.id) || {}).best || {};
  const pct = (q) => best[q.id].correct / best[q.id].total;
  const weak = quizzes.filter((q) => best[q.id] && best[q.id].total && pct(q) < 0.7).sort((a, b) => pct(a) - pct(b))[0];
  const fresh = quizzes.filter((q) => !best[q.id])[0];
  const mats = ctx.materials.filter((m) => !m.hidden && !m.publishAt && m.course === code);
  let tip; let url = '/#/quizzes';
  if (weak) tip = 'You got ' + best[weak.id].correct + '/' + best[weak.id].total + ' on "' + weak.title + '". Beat it today.';
  else if (fresh) tip = 'Try "' + fresh.title + '", you have not done it yet.';
  else if (mats.length) { tip = 'Read "' + mats[(Math.floor(ctx.now / DAY) + (u.id.charCodeAt(0) || 0)) % mats.length].title + '" once more.'; url = '/#/library'; }
  else tip = 'Take a few quizzes and go through your notes.';
  const more = mine.length > 1 ? ' (+' + (mine.length - 1) + ' more paper' + (mine.length > 2 ? 's' : '') + ')' : '';
  const title = (slot === 'am' && t.d <= 3 ? 'Good morning. ' : '') + tone(t.d) + ': ' + (code || t.title) + ' ' + t.kind + ' ' + when(t.d);
  return { title, body: firstName(u) + ', ' + tip + more, url };
}

// cfg: { examBoost, examWindow }; slot 'am' | 'pm'. today = Lagos date string.
async function plan(store, cfg, now, today, slot) {
  if (cfg.examBoost === false) return [];
  const win = cfg.examWindow || 14;
  const tt = await store.list('timetable');
  const papers = tt.filter((t) => t.date && (t.kind === 'exam' || t.kind === 'test')).map((t) => ({ ...t, d: Math.round((Date.parse(t.date + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / DAY) })).filter((t) => t.d >= 0 && t.d <= win);
  if (!papers.length) return [];
  if (slot === 'am' && !papers.some((t) => t.d <= 3)) return [];
  const [users, quizzes, materials, scoreDocs, subs] = await Promise.all([store.list('users'), store.list('quizzes'), store.list('materials'), store.list('scores'), store.list('push')]);
  const hasPush = new Set(subs.filter((s) => (s.prefs || {}).daily !== false).map((s) => s.uid));
  const ctx = { quizzes, materials, scores: new Map(scoreDocs.map((s) => [s.id, s])), now };
  const out = [];
  for (const u of users) {
    if (u.disabled || !hasPush.has(u.id)) continue;
    const ex = u.examNudge || {}; if (ex.date === today && (ex.slots || []).includes(slot)) continue;
    const mine = papers.filter((t) => applies(t, u)); if (slot === 'am' && !mine.some((t) => t.d <= 3)) continue;
    const m = messageFor(u, papers, ctx, slot); if (m) out.push({ uid: u.id, name: u.username, ...m });
  }
  return out;
}
module.exports = { plan, messageFor, applies };
