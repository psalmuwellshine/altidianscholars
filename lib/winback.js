'use strict';
/* Come-back reminders: a short, personal push for students who have been away. It talks about THEIR classes:
   new resources and quizzes in their courses first, then a quiz they have not tried, then one to beat. */
const Ac = require('./academics');
const D = require('./domain');
const DAY = 86400000;

const firstName = (u) => String(u.username || '').trim().split(/\s+/)[0] || 'there';
const lastActive = (u, since) => Math.max(u.lastSeenAt || 0, u.lastLoginAt || 0, u.createdAt || 0, since || 0);

// Builds one message for one student, or null when there is nothing good to say.
function messageFor(u, ctx, now) {
  const mine = ctx.courses.filter((c) => Ac.courseApplies(c, u) && Ac.courseActive(c, ctx.sem)); if (!mine.length) return generic(u);
  const codes = new Set(mine.map((c) => c.code));
  const away = lastActive(u, ctx.since);
  const show = (x) => ({ ...x, course: D.courseFor(x, u, mine) }); // an item that serves several courses is named by this student's own code
  const quizzes = ctx.quizzes.filter((q) => !q.hidden && D.hasAnyCode(q, codes)).map(show);
  const mats = ctx.materials.filter((m) => !m.hidden && !m.scope && D.hasAnyCode(m, codes)).map(show);
  const best = (ctx.scores.get(u.id) || {}).best || {};
  // 1. something new since they left
  const newQ = quizzes.filter((q) => (q.addedAt || 0) > away).sort((a, b) => b.addedAt - a.addedAt)[0];
  const newM = mats.filter((m) => (m.addedAt || 0) > away).sort((a, b) => b.addedAt - a.addedAt)[0];
  if (newQ) return { title: 'New ' + newQ.course + ' quiz', body: firstName(u) + ', "' + newQ.title + '" was added while you were away. Give it a go.', url: '/#/quizzes' };
  if (newM) return { title: 'New in ' + newM.course, body: firstName(u) + ', "' + newM.title + '" is up for your class.', url: '/#/library' };
  // 2. a quiz they could do better at (under 60%), the one furthest from full marks
  const weak = quizzes.filter((q) => best[q.id] && best[q.id].total && best[q.id].correct / best[q.id].total < 0.6).sort((a, b) => best[a.id].correct / best[a.id].total - best[b.id].correct / best[b.id].total)[0];
  if (weak) return { title: 'Beat your ' + weak.course + ' score', body: 'You got ' + best[weak.id].correct + '/' + best[weak.id].total + ' on "' + weak.title + '". Ten minutes could change that.', url: '/#/quizzes' };
  // 3. a quiz they have never tried
  const fresh = quizzes.filter((q) => !best[q.id])[0];
  if (fresh) return { title: 'A ' + fresh.course + ' quiz for you', body: firstName(u) + ', you have not tried "' + fresh.title + '" yet. A few minutes is enough.', url: '/#/quizzes' };
  // 4. revisit a note in one of their courses
  const note = mats[Math.floor((now / DAY) % Math.max(1, mats.length))];
  if (note) return { title: 'Pick up where you stopped', body: firstName(u) + ', how about a quick read of "' + note.title + '" (' + note.course + ')?', url: '/#/library' };
  return generic(u);
}
function generic(u) {
  return { title: 'Your classmates are studying', body: firstName(u) + (u.level ? ', your ' + u.level + 'L class is' : ', your class is') + ' on Altidian. Come back for one quiz and keep your streak alive.', url: '/' };
}

// Who gets a message today. cfg: { winbackDays, winbackGap, winbackMax }
async function plan(store, cfg, now, opts) {
  opts = opts || {};
  const [users, courses, quizzes, materials, scoreDocs, subs] = await Promise.all([store.list('users'), store.list('courses'), store.list('quizzes'), store.list('materials'), store.list('scores'), store.list('push')]);
  let st = await store.get('settings', 'winback'); if (!st) { st = { id: 'winback', startedAt: now }; if (!opts.preview) await store.put('settings', st); }
  const hasPush = new Set(subs.filter((s) => (s.prefs || {}).daily !== false).map((s) => s.uid));
  const ctx = { courses, quizzes, materials, scores: new Map(scoreDocs.map((s) => [s.id, s])), since: st.startedAt, sem: cfg.currentSemester };
  const out = [];
  for (const u of users) {
    if (u.disabled || !hasPush.has(u.id)) continue;
    if (u.examNudge && u.examNudge.date && now - Date.parse(u.examNudge.date + 'T00:00:00Z') < 2 * DAY) continue; // already getting exam-season reminders
    const idle = now - lastActive(u, st.startedAt); if (idle < cfg.winbackDays * DAY) continue;
    const w = u.winback || { at: 0, count: 0 };
    const returned = lastActive(u, 0) > w.at; // they came back after the last nudge: start counting afresh
    const count = returned ? 0 : w.count;
    if (count >= cfg.winbackMax) continue; // never nag a student who ignores us
    if (w.at && now - w.at < cfg.winbackGap * DAY) continue;
    const m = messageFor(u, ctx, now); if (!m) continue;
    out.push({ uid: u.id, name: u.username, count, idleDays: Math.floor(idle / DAY), ...m });
  }
  return out;
}
module.exports = { plan, messageFor, lastActive, DAY };
