'use strict';
/* Habit reminders, two small kinds, each at most once a day per student and never on top of another reminder that day:
   - "rev"    (morning): questions the student got wrong are due for their spaced review.
   - "streak" (evening): a study streak of 2 days or more that will end tonight unless they do one thing today. */
const D = require('./domain');
const Rv = require('./review');
const H = require('./helpers');
const qHash = (q) => H.sha(String(q.q)).slice(0, 10); // same fingerprint the quiz pages use

const MIN_DUE = 3; // do not buzz a phone for one or two questions
const MIN_STREAK = 2;
const firstName = (u) => String(u.username || '').trim().split(/\s+/)[0] || 'there';

// Already reminded today by something else (exam season, come-back) or by this module?
function busyToday(u, today) {
  if (u.habitNudge && u.habitNudge.date === today) return true;
  if (u.examNudge && u.examNudge.date === today) return true;
  if (u.winback && u.winback.at && D.lagosDate(u.winback.at) === today) return true;
  return false;
}
function messageFor(kind, u, rec, quizzes, now) {
  const today = D.lagosDate(now);
  if (kind === 'rev') {
    const s = Rv.summary(JSON.parse(JSON.stringify(rec || {})), quizzes, qHash, u);
    if (s.due < MIN_DUE) return null;
    return { title: s.due + ' question' + (s.due === 1 ? '' : 's') + ' to review', body: firstName(u) + ', the ones you missed are due. Ten minutes now helps them stick.', url: '/#/review' };
  }
  const history = Array.isArray(rec && rec.history) ? rec.history : [];
  const st = D.streaks(history, now);
  const doneToday = st.activeToday || (rec && rec.qotd && rec.qotd.date === today);
  if (doneToday || st.current < MIN_STREAK) return null;
  return { title: 'Keep your ' + st.current + '-day streak', body: firstName(u) + ', one quick quiz or the question of the day today keeps it alive.', url: '/' };
}
// kind: 'rev' | 'streak'. Returns [{ uid, name, title, body, url }]
async function plan(store, kind, now) {
  const today = D.lagosDate(now);
  const [users, subs, scoreDocs, quizzes] = await Promise.all([store.list('users'), store.list('push'), store.list('scores'), store.list('quizzes')]);
  const hasPush = new Set(subs.filter((s) => (s.prefs || {}).daily !== false).map((s) => s.uid));
  const recs = new Map(scoreDocs.map((s) => [s.id, s]));
  const out = [];
  for (const u of users) {
    if (u.disabled || !hasPush.has(u.id) || busyToday(u, today)) continue;
    const m = messageFor(kind, u, recs.get(u.id), quizzes, now); if (m) out.push(Object.assign({ uid: u.id, name: u.username }, m));
  }
  return out;
}
module.exports = { plan, messageFor, MIN_DUE, MIN_STREAK };
