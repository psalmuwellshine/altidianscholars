'use strict';
/* Sign-up progress, scheduled posts, bookmarks, question of the day, study groups, analytics and receipts. */
const crypto = require('crypto');
const H = require('../lib/helpers');
const D = require('../lib/domain');
const Ac = require('../lib/academics');
const R = require('../lib/receipts');

const { HttpError, clean, newId, isDate, isTime, bool } = H;
const DAY = 86400000;
const LEVELS = ['info', 'success', 'warning'];
const QOTD_POINTS = 5;

module.exports = function registerExtras({ route, store, send, userOf, push, stats }) {
  const A = { admin: true };
  const need = async (req) => { const u = await userOf(req); if (!u) throw new HttpError(401, 'Please log in first.'); return u; };
  const qHash = stats.qHash;

  route('GET', '/api/ping', {}, async (req, res) => send(res, 200, { ok: true }));

  /* ================= sign-up progress (admin) ================= */
  route('GET', '/api/admin/signups', { admin: 'analytics' }, async (req, res) => {
    const [users, acad] = await Promise.all([store.list('users'), Ac.loadAcademics(store)]);
    const live = users.filter((u) => !u.disabled);
    const now = Date.now(); const week = now - 7 * DAY;
    const levels = [...new Set(live.map((u) => u.level).filter(Boolean))].sort((a, b) => a - b);
    const byDept = acad.departments.map((d) => {
      const mine = live.filter((u) => u.departmentId === d.id);
      const per = {}; levels.forEach((l) => { per[l] = mine.filter((u) => u.level === l).length; });
      return { id: d.id, name: d.name, total: mine.length, week: mine.filter((u) => (u.createdAt || 0) > week).length, levels: per };
    }).sort((a, b) => b.total - a.total);
    const series = [];
    for (let i = 13; i >= 0; i--) { const day = D.lagosDate(now - i * DAY); series.push({ date: day, n: live.filter((u) => u.createdAt && D.lagosDate(u.createdAt) === day).length }); }
    const dn = (id) => (acad.departments.find((d) => d.id === id) || {}).name || '';
    const recent = live.filter((u) => u.createdAt).sort((a, b) => b.createdAt - a.createdAt).slice(0, 8).map((u) => ({ username: u.username, dept: dn(u.departmentId), level: u.level || 0, at: u.createdAt }));
    send(res, 200, { total: live.length, today: series[series.length - 1].n, week: live.filter((u) => (u.createdAt || 0) > week).length, unplaced: live.filter((u) => !u.departmentId || !u.level).length, levels, byDept, series, recent });
  });

  /* ================= scheduled posts (admin) ================= */
  const readWhen = (v) => { const at = Number(v); if (!Number.isFinite(at) || at < Date.now() - 60000 || at > Date.now() + 366 * DAY) throw new HttpError(400, 'Pick a time in the future (within a year).'); return Math.round(at); };
  route('GET', '/api/admin/schedule', { admin: 'notices' }, async (req, res) => {
    const all = (await store.list('scheduled')).sort((a, b) => a.at - b.at);
    send(res, 200, { pending: all.filter((s) => s.status === 'pending'), done: all.filter((s) => s.status !== 'pending').slice(-8).reverse() });
  });
  route('POST', '/api/admin/schedule', { admin: 'notices' }, async (req, res, ctx) => {
    const b = ctx.body; const kind = b.kind === 'push' ? 'push' : 'notice';
    if ((await store.list('scheduled')).filter((s) => s.status === 'pending').length >= 30) throw new HttpError(400, 'You have 30 scheduled posts waiting. Remove some first.');
    const doc = { id: newId(), kind, at: readWhen(b.at), status: 'pending', createdAt: Date.now() };
    if (kind === 'notice') {
      doc.text = clean(b.text, 240); doc.level = LEVELS.includes(b.level) ? b.level : 'info'; doc.push = bool(b.push);
      if (!doc.text) throw new HttpError(400, 'Write the announcement first.');
    } else {
      doc.title = clean(b.title, 80); doc.body = clean(b.body, 160);
      if (!doc.title) throw new HttpError(400, 'Give the notification a title.');
      const dep = H.str(b.departmentId, 60); const lvl = Number(b.level) || 0;
      if (dep) doc.departmentId = dep; if (lvl) doc.studentLevel = lvl;
    }
    await store.put('scheduled', doc);
    send(res, 200, { ok: true, id: doc.id });
  });
  route('DELETE', '/api/admin/schedule/:id', { admin: 'notices' }, async (req, res, ctx) => { await store.del('scheduled', ctx.params[0]); send(res, 200, { ok: true }); });

  async function runScheduled() {
    const now = Date.now(); const all = await store.list('scheduled');
    for (const s of all) {
      if (s.status === 'pending' && s.at <= now) {
        s.status = 'sent'; s.sentAt = now; await store.put('scheduled', s);
        try {
          if (s.kind === 'notice') {
            await store.put('settings', { id: 'notice', text: s.text, level: s.level, at: now });
            if (s.push) push.later({ audience: {}, type: 'notices', title: 'Announcement', body: s.text, url: '/' });
          } else {
            push.later({ audience: { departmentIds: s.departmentId ? [s.departmentId] : [], level: s.studentLevel || 0 }, type: 'direct', title: s.title, body: s.body, url: '/' });
          }
        } catch (e) { s.status = 'failed'; s.error = String(e.message).slice(0, 100); await store.put('scheduled', s); }
      } else if (s.status !== 'pending' && (s.sentAt || s.at) < now - 14 * DAY) await store.del('scheduled', s.id);
    }
  }
  // Once a day, a nudge to answer the question of the day.
  async function runDaily() {
    const today = D.lagosDate(); const hour = new Date(Date.now() + 3600000).getUTCHours();
    if (hour < 7) return;
    const flag = await store.get('settings', 'qotd-push');
    if (flag && flag.date === today) return;
    await store.put('settings', { id: 'qotd-push', date: today });
    push.later({ audience: {}, type: 'daily', title: 'Question of the day', body: 'One question, one minute. Keep your streak going.', url: '/' });
  }
  // Come-back reminders: once a day at the chosen hour (Nigeria time).
  const WB = require('../lib/winback');
  async function sendWinback(cfg, now) {
    const plan = await WB.plan(store, cfg, now);
    if (!plan.length) return { sent: 0, planned: 0 };
    const { reached } = await push.notifyEach('daily', plan);
    for (const p of plan) {
      if (!reached.has(p.uid)) continue;
      const u = await store.get('users', p.uid); if (!u) continue;
      u.winback = { at: now, count: (p.count || 0) + 1 }; await store.put('users', u);
    }
    return { sent: reached.size, planned: plan.length };
  }
  async function runWinback() {
    const cfg = await D.loadConfig(store); if (cfg.winbackOn === false) return;
    const hour = new Date(Date.now() + 3600000).getUTCHours(); if (hour < (cfg.winbackHour === undefined ? 17 : cfg.winbackHour)) return;
    const today = D.lagosDate(); const flag = await store.get('settings', 'winback-run');
    if (flag && flag.date === today) return;
    await store.put('settings', { id: 'winback-run', date: today });
    await sendWinback(cfg, Date.now());
  }
  route('GET', '/api/admin/winback/preview', A, async (req, res) => {
    const cfg = await D.loadConfig(store); const plan = await WB.plan(store, cfg, Date.now(), { preview: true });
    send(res, 200, { count: plan.length, sample: plan.slice(0, 5).map((p) => ({ name: p.name, idleDays: p.idleDays, title: p.title, body: p.body })) });
  });
  route('POST', '/api/admin/winback/run', A, async (req, res) => {
    const cfg = await D.loadConfig(store); send(res, 200, Object.assign({ ok: true }, await sendWinback(cfg, Date.now())));
  });
  // Habit reminders: review questions due (morning, 8am Nigeria time) and a streak about to end (evening, 6pm). One each per day.
  const HB = require('../lib/habit');
  async function sendHabit(kind, now) {
    const today = D.lagosDate(now); const plan = await HB.plan(store, kind, now);
    if (!plan.length) return { sent: 0, planned: 0 };
    const { reached } = await push.notifyEach('daily', plan);
    for (const p of plan) { if (!reached.has(p.uid)) continue; const u = await store.get('users', p.uid); if (!u) continue; u.habitNudge = { date: today, kind }; await store.put('users', u); }
    return { sent: reached.size, planned: plan.length };
  }
  async function runHabit() {
    const cfg = await D.loadConfig(store); if (cfg.habitOn === false) return;
    const hour = new Date(Date.now() + 3600000).getUTCHours(); const today = D.lagosDate();
    const kind = hour >= 18 ? 'streak' : hour >= 8 ? 'rev' : ''; if (!kind) return;
    const flag = (await store.get('settings', 'habit-run')) || { id: 'habit-run', date: today, kinds: [] };
    if (flag.date !== today) { flag.date = today; flag.kinds = []; }
    for (const k of ['rev', 'streak']) {
      if (k === 'streak' && kind !== 'streak') continue;
      if (flag.kinds.includes(k)) continue;
      flag.kinds.push(k); await store.put('settings', flag);
      await sendHabit(k, Date.now());
    }
  }
  route('GET', '/api/admin/habit/preview', A, async (req, res) => {
    const out = {}; for (const k of ['rev', 'streak']) { const p = await HB.plan(store, k, Date.now()); out[k] = { count: p.length, sample: p.slice(0, 3).map((x) => ({ name: x.name, title: x.title, body: x.body })) }; }
    send(res, 200, out);
  });
  // Exam season: an evening nudge each day while a paper is inside the window, plus a morning one in the last 3 days.
  const ES = require('../lib/examseason');
  async function sendExamSeason(cfg, now, slot) {
    const today = D.lagosDate(now); const plan = await ES.plan(store, cfg, now, today, slot);
    if (!plan.length) return { sent: 0, planned: 0 };
    const { reached } = await push.notifyEach('daily', plan);
    for (const p of plan) {
      if (!reached.has(p.uid)) continue;
      const u = await store.get('users', p.uid); if (!u) continue;
      const ex = u.examNudge && u.examNudge.date === today ? u.examNudge : { date: today, slots: [] };
      if (!ex.slots.includes(slot)) ex.slots.push(slot);
      u.examNudge = ex; await store.put('users', u);
    }
    return { sent: reached.size, planned: plan.length };
  }
  async function runExamSeason() {
    const cfg = await D.loadConfig(store); if (cfg.examBoost === false) return;
    const hour = new Date(Date.now() + 3600000).getUTCHours(); const today = D.lagosDate();
    const slot = hour >= 18 ? 'pm' : hour >= 7 ? 'am' : ''; if (!slot) return;
    const flag = (await store.get('settings', 'exam-run')) || { id: 'exam-run', date: today, slots: [] };
    if (flag.date !== today) { flag.date = today; flag.slots = []; }
    for (const sl of ['am', 'pm']) {
      if (sl === 'pm' && slot !== 'pm') continue;
      if (flag.slots.includes(sl)) continue;
      flag.slots.push(sl); await store.put('settings', flag);
      await sendExamSeason(cfg, Date.now(), sl);
    }
  }
  route('GET', '/api/admin/exam-season/preview', A, async (req, res) => {
    const cfg = await D.loadConfig(store); const out = {};
    for (const sl of ['am', 'pm']) { const p = await ES.plan(store, cfg, Date.now(), D.lagosDate(), sl); out[sl] = { count: p.length, sample: p.slice(0, 3).map((x) => ({ name: x.name, title: x.title, body: x.body })) }; }
    send(res, 200, out);
  });
  route('POST', '/api/admin/exam-season/run', A, async (req, res, ctx) => {
    const cfg = await D.loadConfig(store); const slot = (ctx.body && ctx.body.slot) === 'am' ? 'am' : 'pm'; send(res, 200, Object.assign({ ok: true }, await sendExamSeason(cfg, Date.now(), slot)));
  });
  const tick = () => runScheduled().then(runDaily).then(runExamSeason).then(runHabit).then(runWinback).catch((e) => console.error('schedule:', e.message));
  if (!process.env.NO_REMINDERS) { setTimeout(tick, 10000).unref(); setInterval(tick, 60 * 1000).unref(); }
  route('POST', '/api/admin/schedule/run', A, async (req, res) => { await runScheduled(); await runDaily(); send(res, 200, { ok: true }); });

  /* ================= bookmarks and notes ================= */
  const markKey = (m) => m.t + ':' + m.id + ':' + (m.i === undefined ? '' : m.i);
  route('GET', '/api/marks', {}, async (req, res) => {
    const u = await need(req); const d = await store.get('marks', u.id);
    send(res, 200, { items: ((d && d.items) || []).slice().sort((a, b) => b.at - a.at) });
  });
  route('POST', '/api/marks', { limit: ['marks', 300, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const u = await need(req); const b = ctx.body; const t = b.t === 'q' ? 'q' : b.t === 'm' ? 'm' : '';
    if (!t) throw new HttpError(400, 'Nothing to save.');
    const id = H.str(b.id, 40); const m = { t, id, note: clean(b.note, 300), at: Date.now() };
    if (t === 'q') {
      const quiz = await store.get('quizzes', id); const i = Number(b.i);
      if (!quiz || quiz.hidden || !Number.isInteger(i) || i < 0 || i >= quiz.questions.length) throw new HttpError(404, 'That question was not found.');
      if (!D.hasAccess(u, quiz)) throw new HttpError(403, 'This quiz is locked.');
      m.i = i;
    } else {
      const mat = await store.get('materials', id);
      if (!mat || mat.hidden) throw new HttpError(404, 'That resource was not found.');
      if (!D.hasAccess(u, mat)) throw new HttpError(403, 'This resource is locked.');
    }
    const d = (await store.get('marks', u.id)) || { id: u.id, items: [] };
    const k = markKey(m); const at = d.items.findIndex((x) => markKey(x) === k);
    if (at >= 0) { m.at = d.items[at].at; if (b.note === undefined) m.note = d.items[at].note; d.items[at] = m; }
    else { if (d.items.length >= 300) throw new HttpError(400, 'You have 300 bookmarks already. Remove some first.'); d.items.push(m); }
    await store.put('marks', d);
    send(res, 200, { ok: true });
  });
  route('POST', '/api/marks/remove', {}, async (req, res, ctx) => {
    const u = await need(req); const b = ctx.body; const d = await store.get('marks', u.id);
    if (d) { const k = markKey({ t: b.t, id: H.str(b.id, 40), i: b.i === undefined || b.i === null || b.i === '' ? undefined : Number(b.i) }); d.items = d.items.filter((x) => markKey(x) !== k); await store.put('marks', d); }
    send(res, 200, { ok: true });
  });

  /* ================= question of the day ================= */
  async function todaysQuestion(user) {
    const [quizzes, acad, cfg] = await Promise.all([store.list('quizzes'), Ac.loadAcademics(store), D.loadConfig(store)]);
    // Only courses of the semester the admin has set as current (courses with no semester count in both).
    const codes = new Set(acad.courses.filter((c) => Ac.courseApplies(c, user) && Ac.courseActive(c, cfg.currentSemester)).map((c) => c.code));
    let pool = quizzes.filter((q) => !q.hidden && q.questions.length && D.hasAccess(user, q));
    // Only the student's own class. No question is better than one from another department.
    pool = pool.filter((q) => D.hasAnyCode(q, codes));
    pool.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const flat = []; pool.forEach((q) => q.questions.forEach((_, i) => flat.push([q, i])));
    if (!flat.length) return null;
    const date = D.lagosDate();
    const n = parseInt(H.sha(date + ':' + (user.departmentId || '') + ':' + (user.level || 0)).slice(0, 8), 16) % flat.length;
    return { date, quiz: flat[n][0], i: flat[n][1] };
  }
  const liveStreak = (q, date) => (q && (q.date === date || q.date === D.lagosDate(Date.now() - DAY)) ? q.streak || 0 : 0);
  route('GET', '/api/qotd', {}, async (req, res) => {
    const u = await need(req); const t = await todaysQuestion(u); const cfg0 = await D.loadConfig(store);
    // Name a shared quiz by one of this semester's course codes.
    const acad0 = (await Ac.loadAcademics(store)).courses.filter((c) => Ac.courseActive(c, cfg0.currentSemester));
    const rec = await store.get('scores', u.id); const q = rec && rec.qotd;
    if (!t) return send(res, 200, { none: true, streak: liveStreak(q, D.lagosDate()), best: (q && q.best) || 0 });
    const x = t.quiz.questions[t.i];
    const out = { date: t.date, quizId: t.quiz.id, title: t.quiz.title, course: D.courseFor(t.quiz, u, acad0), i: t.i, q: x.q, o: x.o, streak: liveStreak(q, t.date), best: (q && q.best) || 0, points: QOTD_POINTS };
    if (q && q.date === t.date) Object.assign(out, { answered: true, picked: q.picked, correct: q.correct, a: x.a, e: x.e || '' });
    send(res, 200, out);
  });
  route('POST', '/api/qotd', { limit: ['qotd', 60, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const u = await need(req); const t = await todaysQuestion(u);
    if (!t) throw new HttpError(404, 'There is no question today.');
    const x = t.quiz.questions[t.i]; const pick = Number(ctx.body.pick);
    if (!Number.isInteger(pick) || pick < 0 || pick >= x.o.length) throw new HttpError(400, 'Pick one of the answers.');
    const rec = (await store.get('scores', u.id)) || { id: u.id, nick: '', best: {} };
    const prev = rec.qotd;
    if (prev && prev.date === t.date) return send(res, 200, { already: true, correct: prev.correct, a: x.a, e: x.e || '', streak: prev.streak, best: prev.best });
    const streak = prev && prev.date === D.lagosDate(Date.now() - DAY) ? (prev.streak || 0) + 1 : 1;
    const correct = pick === x.a;
    rec.qotd = { date: t.date, picked: pick, correct, streak, best: Math.max(streak, (prev && prev.best) || 0), days: ((prev && prev.days) || 0) + 1 };
    if (correct) rec.bonus = Math.max(0, Number(rec.bonus) || 0) + QOTD_POINTS;
    rec.updatedAt = Date.now(); await store.put('scores', rec);
    send(res, 200, { correct, a: x.a, e: x.e || '', streak, best: rec.qotd.best, points: correct ? QOTD_POINTS : 0 });
  });

  /* ================= study groups ================= */
  const MAX_GROUPS = 5; const MAX_MEMBERS = 300; const MAX_MODS = 2; const MAX_TODOS = 40;
  const makeCode = async () => {
    const all = new Set((await store.list('groups')).map((g) => g.code)); const A32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let n = 0; n < 20; n++) { const c = Array.from(crypto.randomBytes(6), (b) => A32[b % 32]).join(''); if (!all.has(c)) return c; }
    throw new HttpError(500, 'Try again.');
  };
  const readMeet = (b) => {
    const date = String(b.date || '').trim(); const time = String(b.time || '').trim();
    if (date && !isDate(date)) throw new HttpError(400, 'Pick a valid meeting date.');
    if (time && !isTime(time)) throw new HttpError(400, 'Pick a valid meeting time.');
    return { date, time, place: clean(b.place, 60) };
  };
  const readLink = (v) => {
    const s = clean(v, 200); if (!s) return '';
    let url; try { url = new URL(s); } catch (e) { throw new HttpError(400, 'That group link does not look right.'); }
    if (url.protocol !== 'https:' || !['chat.whatsapp.com', 't.me'].includes(url.hostname)) throw new HttpError(400, 'Only WhatsApp (chat.whatsapp.com) or Telegram (t.me) group links are allowed.');
    return url.toString();
  };
  const view = (g, uid) => ({ id: g.id, name: g.name, course: g.course || '', code: g.code, owner: g.ownerId === uid, ownerName: g.ownerName, mod: g.ownerId === uid || (g.mods || []).includes(uid), members: g.members.map((m) => ({ name: m.name, owner: m.uid === g.ownerId, mod: (g.mods || []).includes(m.uid), me: m.uid === uid })), meet: g.meet || {}, link: g.link || '', todos: g.todos });
  // A group's chat room (grp-<id>) and its pictures go when the group goes.
  const dropGroupChat = async (id) => {
    await store.del('chat', 'grp-' + id).catch(() => {});
    for (const d of await store.list('chatimg')) if (d.room === 'grp-' + id) { await store.delFile(d.id).catch(() => {}); await store.del('chatimg', d.id); }
  };
  const mine = async (uid) => (await store.list('groups')).filter((g) => g.members.some((m) => m.uid === uid));
  const getMine = async (req, id) => { const u = await need(req); const g = await store.get('groups', id); if (!g || !g.members.some((m) => m.uid === u.id)) throw new HttpError(404, 'Group not found.'); return { u, g }; };
  route('GET', '/api/groups', {}, async (req, res) => { const u = await need(req); send(res, 200, { groups: (await mine(u.id)).sort((a, b) => b.createdAt - a.createdAt).map((g) => view(g, u.id)) }); });
  route('POST', '/api/groups', { limit: ['groupnew', 10, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const u = await need(req); const b = ctx.body; const name = clean(b.name, 60);
    if (name.length < 3) throw new HttpError(400, 'Give the group a name, at least 3 letters.');
    if ((await mine(u.id)).length >= MAX_GROUPS) throw new HttpError(400, 'You are in ' + MAX_GROUPS + ' groups already. Leave one first.');
    const course = String(b.course || '').trim().toUpperCase(); if (course && !H.okCourse(course)) throw new HttpError(400, 'That course code does not look right.');
    const g = { id: newId(), name, course, code: await makeCode(), ownerId: u.id, ownerName: u.username, members: [{ uid: u.id, name: u.username, at: Date.now() }], meet: readMeet(b), link: readLink(b.link), todos: [], createdAt: Date.now() };
    await store.put('groups', g); send(res, 200, { ok: true, id: g.id, code: g.code });
  });
  route('POST', '/api/groups/join', { limit: ['groupjoin', 30, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const u = await need(req); const code = String(ctx.body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const g = code.length === 6 && (await store.list('groups')).find((x) => x.code === code);
    if (!g) throw new HttpError(404, 'No group has that code. Check it with whoever invited you.');
    if (g.members.some((m) => m.uid === u.id)) return send(res, 200, { ok: true, id: g.id });
    const cap = Math.max(2, Number((await D.loadConfig(store)).groupMax) || MAX_MEMBERS);
    if (g.members.length >= cap) throw new HttpError(400, 'This group is full (' + cap + ' students).');
    if ((await mine(u.id)).length >= MAX_GROUPS) throw new HttpError(400, 'You are in ' + MAX_GROUPS + ' groups already. Leave one first.');
    g.members.push({ uid: u.id, name: u.username, at: Date.now() }); await store.put('groups', g);
    send(res, 200, { ok: true, id: g.id });
  });
  route('GET', '/api/groups/:id', {}, async (req, res, ctx) => { const { u, g } = await getMine(req, ctx.params[0]); send(res, 200, view(g, u.id)); });
  route('POST', '/api/groups/:id/update', {}, async (req, res, ctx) => {
    const { u, g } = await getMine(req, ctx.params[0]); if (g.ownerId !== u.id) throw new HttpError(403, 'Only the group owner can change this.');
    const b = ctx.body; const name = clean(b.name, 60); if (name.length < 3) throw new HttpError(400, 'Give the group a name, at least 3 letters.');
    g.name = name; g.meet = readMeet(b); g.link = readLink(b.link); await store.put('groups', g); send(res, 200, { ok: true });
  });
  route('POST', '/api/groups/:id/leave', {}, async (req, res, ctx) => {
    const { u, g } = await getMine(req, ctx.params[0]);
    g.members = g.members.filter((m) => m.uid !== u.id); g.mods = (g.mods || []).filter((x) => x !== u.id);
    if (!g.members.length) { await store.del('groups', g.id); await dropGroupChat(g.id); }
    else { if (g.ownerId === u.id) { const nx = g.members.find((m) => (g.mods || []).includes(m.uid)) || g.members[0]; g.ownerId = nx.uid; g.ownerName = nx.name; g.mods = (g.mods || []).filter((x) => x !== nx.uid); } await store.put('groups', g); } // a co-moderator takes over first
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/groups/:id', {}, async (req, res, ctx) => {
    const { u, g } = await getMine(req, ctx.params[0]); if (g.ownerId !== u.id) throw new HttpError(403, 'Only the group owner can delete the group.');
    await store.del('groups', g.id); await dropGroupChat(g.id); send(res, 200, { ok: true });
  });
  // The owner picks up to two co-moderators. They can pin messages, delete messages and remove members while the owner is away.
  route('POST', '/api/groups/:id/mod', {}, async (req, res, ctx) => {
    const { u, g } = await getMine(req, ctx.params[0]); if (g.ownerId !== u.id) throw new HttpError(403, 'Only the group owner can choose co-moderators.');
    const m = g.members.find((x) => x.name === String(ctx.body.name || '')); if (!m || m.uid === u.id) throw new HttpError(400, 'Pick another member.');
    g.mods = g.mods || [];
    if (H.bool(ctx.body.on)) { if (!g.mods.includes(m.uid)) { if (g.mods.length >= MAX_MODS) throw new HttpError(400, 'A group can have ' + MAX_MODS + ' co-moderators. Remove one first.'); g.mods.push(m.uid); } }
    else g.mods = g.mods.filter((x) => x !== m.uid);
    await store.put('groups', g); send(res, 200, { ok: true });
  });
  // The owner can remove a member; the invite code changes so they cannot walk back in.
  route('POST', '/api/groups/:id/remove', {}, async (req, res, ctx) => {
    const { u, g } = await getMine(req, ctx.params[0]); const isMod = (g.mods || []).includes(u.id);
    if (g.ownerId !== u.id && !isMod) throw new HttpError(403, 'Only the group owner and co-moderators can remove people.');
    const name = String(ctx.body.name || ''); const m = g.members.find((x) => x.name === name);
    if (!m || m.uid === u.id) throw new HttpError(400, 'Pick another member to remove.');
    if (m.uid === g.ownerId || (isMod && g.ownerId !== u.id && (g.mods || []).includes(m.uid))) throw new HttpError(403, 'A co-moderator cannot remove the owner or another co-moderator.');
    g.members = g.members.filter((x) => x.uid !== m.uid); g.mods = (g.mods || []).filter((x) => x !== m.uid); g.pins = g.pins || []; g.code = await makeCode(); await store.put('groups', g);
    send(res, 200, { ok: true, code: g.code });
  });
  route('POST', '/api/groups/:id/todos', { limit: ['grouptodo', 120, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const { u, g } = await getMine(req, ctx.params[0]); const text = clean(ctx.body.text, 120);
    if (!text) throw new HttpError(400, 'Write the task first.'); if (g.todos.length >= MAX_TODOS) throw new HttpError(400, 'This list is full. Remove finished tasks.');
    g.todos.push({ id: newId(), text, done: false, by: u.username, at: Date.now() }); await store.put('groups', g); send(res, 200, { ok: true });
  });
  route('POST', '/api/groups/:id/todos/:tid/toggle', {}, async (req, res, ctx) => {
    const { g } = await getMine(req, ctx.params[0]); const t = g.todos.find((x) => x.id === ctx.params[1]);
    if (t) { t.done = !t.done; await store.put('groups', g); } send(res, 200, { ok: true });
  });
  route('DELETE', '/api/groups/:id/todos/:tid', {}, async (req, res, ctx) => {
    const { g } = await getMine(req, ctx.params[0]); g.todos = g.todos.filter((x) => x.id !== ctx.params[1]); await store.put('groups', g); send(res, 200, { ok: true });
  });

  /* ================= analytics ================= */
  // One open per person per resource per day. Guests count too (by the id of their device).
  const seenToday = new Map(); let seenDay = '';
  route('POST', '/api/track', { limit: ['track', 600, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const user = await userOf(req); const id = H.str(ctx.body.id, 40); const locked = ctx.body.locked === true;
    if (!H.okId(id)) return send(res, 200, { ok: true });
    const who = user ? user.id : H.okDevice(ctx.body.device) ? String(ctx.body.device) : '';
    const day = D.lagosDate(); if (seenDay !== day) { seenDay = day; seenToday.clear(); }
    const key = (who || req.socket.remoteAddress || '') + '|' + id + '|' + (locked ? 'l' : 'o');
    if (seenToday.has(key) || seenToday.size > 200000) return send(res, 200, { ok: true });
    if (await store.get('materials', id)) { seenToday.set(key, 1); stats.open(id, user, locked); }
    send(res, 200, { ok: true });
  });
  route('GET', '/api/admin/analytics', { admin: 'analytics' }, async (req, res) => {
    const [mats, quizzes, st, groups, users, depts, facs, pays] = await Promise.all([store.list('materials'), store.list('quizzes'), store.list('stats'), store.list('groups'), store.list('users'), store.list('departments'), store.list('faculties'), store.list('payments')]);
    const by = new Map(st.map((s) => [s.id, s])); const since = D.lagosDate(Date.now() - 13 * DAY);
    const dName = new Map(depts.map((d) => [d.id, d.name])); const fName = new Map(facs.map((f) => [f.id, f.name]));
    // Where a resource belongs: its course, or the department, faculty or university it was shared with.
    const place = (m) => m.course || (m.scope === 'department' ? dName.get(m.departmentId) : m.scope === 'faculty' ? fName.get(m.facultyId) : '') || 'University-wide';
    const paidDirect = new Map(); const paidPack = new Map();
    pays.filter((p) => p.status === 'paid').forEach((p) => {
      if (p.kind === 'item') { const x = paidDirect.get(p.itemId) || { n: 0, naira: 0 }; x.n++; x.naira += p.amount || 0; paidDirect.set(p.itemId, x); }
      if (p.kind === 'pack') (p.itemIds || []).forEach((i) => paidPack.set(i, (paidPack.get(i) || 0) + 1));
    });
    const resources = mats.filter((m) => !m.hidden && m.status !== 'pending').map((m) => {
      const s = by.get('mat:' + m.id) || {}; const recent = Object.entries(s.days || {}).filter(([d]) => d >= since).reduce((a, [, n]) => a + n, 0);
      const d = paidDirect.get(m.id) || { n: 0, naira: 0 };
      return { id: m.id, title: m.title, course: place(m), kind: m.kind, opens: s.opens || 0, recent, paid: !!m.paid, tries: s.tries || 0, sold: d.n, naira: d.naira, inPacks: paidPack.get(m.id) || 0 };
    });
    const liveQuizzes = quizzes.filter((q) => !q.hidden);
    const questions = [];
    quizzes.forEach((q) => {
      const s = by.get('quiz:' + q.id); if (!s || q.hidden) return;
      q.questions.forEach((x, i) => { const h = qHash(x); const seen = (s.seen || {})[h] || 0; if (seen >= 2) questions.push({ quizId: q.id, title: q.title, course: q.course, n: i + 1, q: x.q.slice(0, 140), seen, miss: Math.round((((s.wrong || {})[h] || 0) / seen) * 100) }); });
    });
    const cs = new Map(); const row = (c) => { if (!cs.has(c)) cs.set(c, { course: c, resources: 0, opens: 0, quizzes: 0, attempts: 0, correct: 0, total: 0 }); return cs.get(c); };
    resources.forEach((r) => { const x = row(r.course); x.resources++; x.opens += r.opens; });
    liveQuizzes.forEach((q) => { const x = row(q.course || 'University-wide'); const s = by.get('quiz:' + q.id) || {}; x.quizzes++; x.attempts += s.attempts || 0; x.correct += s.correct || 0; x.total += s.total || 0; });
    // The one attempts number used everywhere: quizzes that still exist and are showing.
    const attempts = liveQuizzes.reduce((a, q) => a + ((by.get('quiz:' + q.id) || {}).attempts || 0), 0);

    // The last 30 days, and how many different students were active in the last 7.
    const trend = []; const week = new Set();
    for (let i = 29; i >= 0; i--) {
      const date = D.lagosDate(Date.now() - i * DAY); const d = by.get('use:' + date) || {};
      trend.push({ date, opens: d.opens || 0, attempts: d.attempts || 0, active: Object.keys(d.users || {}).length });
      if (i < 7) Object.keys(d.users || {}).forEach((u) => week.add(u));
    }
    const tot = by.get('use:total') || {};
    const places = Object.entries(tot.dept || {}).map(([id, v]) => ({ name: dName.get(id) || 'Unknown department', opens: v.o || 0, attempts: v.a || 0 })).sort((a, b) => b.opens + b.attempts - (a.opens + a.attempts)).slice(0, 12);
    const levels = Object.entries(tot.lv || {}).map(([l, v]) => ({ level: Number(l), opens: v.o || 0, attempts: v.a || 0 })).sort((a, b) => a.level - b.level);
    const paidList = resources.filter((r) => r.paid).sort((a, b) => b.sold - a.sold || b.tries - a.tries);
    const others = pays.filter((p) => p.status === 'paid' && p.kind !== 'item');
    const money = { items: paidList.reduce((a, r) => a + r.naira, 0), packs: others.filter((p) => p.kind === 'pack').reduce((a, p) => a + (p.amount || 0), 0), pass: others.filter((p) => p.kind === 'pass').reduce((a, p) => a + (p.amount || 0), 0), units: others.filter((p) => p.kind === 'units').reduce((a, p) => a + (p.amount || 0), 0) };
    const out = {
      resources: resources.slice().sort((a, b) => b.opens - a.opens).slice(0, 15), unopened: resources.filter((r) => !r.opens).length, resourceCount: resources.length,
      questions: questions.sort((a, b) => b.miss - a.miss || b.seen - a.seen).slice(0, 15),
      courses: [...cs.values()].map((x) => ({ course: x.course, resources: x.resources, opens: x.opens, quizzes: x.quizzes, attempts: x.attempts, avg: x.total ? Math.round((x.correct / x.total) * 100) : null })).sort((a, b) => b.opens + b.attempts - (a.opens + a.attempts)),
      totals: { students: users.filter((u) => !u.disabled).length, groups: groups.length, opens: resources.reduce((a, r) => a + r.opens, 0), attempts, activeWeek: week.size },
      trend, places, levels, paid: paidList.slice(0, 15), money,
    };
    if (req.staffUser) { // admins see use, not money
      out.money = null; out.paid = []; out.resources = out.resources.map((r) => Object.assign({}, r, { naira: 0, sold: 0, inPacks: 0 }));
    }
    send(res, 200, out);
  });

  /* ================= receipts ================= */
  route('GET', '/api/receipts', {}, async (req, res) => {
    const u = await need(req); const today = D.lagosDate();
    const [mats, qzs] = await Promise.all([store.list('materials'), store.list('quizzes')]);
    const all = mats.map((m) => ({ ...m, what: 'resource' })).concat(qzs.map((q) => ({ ...q, what: 'quiz' })));
    // Receipts from before the verification code existed get one the first time they are listed.
    if (Array.isArray(u.receipts) && u.receipts.some((r) => !r.code)) {
      u.receipts.forEach((r) => { if (!r.code) r.code = R.makeCode(r.no); });
      try { await store.put('users', u); } catch (e) { /* the list still shows; the codes are made again next time */ }
    }
    const receipts = (Array.isArray(u.receipts) ? u.receipts : []).slice().sort((a, b) => b.at - a.at);
    const items = (Array.isArray(u.unlocked) ? u.unlocked : []).map((id) => all.find((x) => x.id === id)).filter(Boolean).map((x) => ({ id: x.id, title: x.title, course: x.course, what: x.what }));
    send(res, 200, { username: u.username || '', paidUntil: u.paidUntil || '', passActive: !!u.paidUntil && u.paidUntil >= today, items, receipts });
  });

  /* Anyone with the code (printed on the receipt, or scanned from its QR) can check that a receipt is genuine.
     It shows what was bought and a masked name, and never an email, phone number or the payment reference. */
  route('GET', '/api/verify/:code', { limit: ['verify', 30, 10 * 60 * 1000] }, async (req, res, { params }) => {
    const code = R.normaliseCode(params[0]);
    const missing = () => { throw new HttpError(404, 'We cannot find this receipt.'); };
    if (!R.CODE_RE.test(code)) return missing();
    const users = await store.list('users'); let owner = null; let rc = null;
    for (const u of users) { const hit = (Array.isArray(u.receipts) ? u.receipts : []).find((r) => r.code === code); if (hit) { owner = u; rc = hit; break; } }
    if (!rc) return missing();
    send(res, 200, { ok: true, no: rc.no, code: rc.code, title: rc.title, amount: rc.amount || 0, at: rc.at, until: rc.until || '', online: rc.via === 'online', count: rc.itemCount || 0, by: R.maskName(owner.username) });
  });
};
