'use strict';
const crypto = require('crypto');
/* Admin control panel API. Every route here needs the admin cookie. */
const H = require('../lib/helpers');
const D = require('../lib/domain');
const Ac = require('../lib/academics');
const R = require('../lib/receipts');
const { FILE_TYPES, MAX_FILE_BYTES, looksLike } = require('../lib/files');

const { HttpError, clean, okCourse, isHttp, newId, isDate, isTime, bool } = H;
const KINDS = ['notes', 'pq', 'slides', 'video', 'official', 'other'];
const LEVELS_NUM = [100, 200, 300, 400, 500, 600];
const SCOPES = ['course', 'department', 'faculty', 'university'];
const LEVELS = ['info', 'success', 'warning'];
const day = 86400000;

// Spreadsheet programs run text that starts with = + - @ as a formula. Prefix it so they do not.
const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};
const csv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

module.exports = function registerAdmin({ route, store, send, push, userOf, trash }) {
  const A = { admin: true };

  // A WhatsApp number (0815 117 9933, +234 815 117 9933) or a WhatsApp link, saved as a wa.me link.
  function waContact(raw, who) {
    const v = clean(raw, 200); if (!v) return '';
    if (isHttp(v)) {
      if (!/^https?:\/\/(wa\.me|api\.whatsapp\.com|wa\.link|chat\.whatsapp\.com)\//i.test(v)) throw new HttpError(400, who + ': use a WhatsApp link or just the phone number.');
      return v;
    }
    let d = v.replace(/\D/g, '');
    if (d.length === 11 && d.startsWith('0')) d = '234' + d.slice(1); // 0815... -> 234815...
    else if (d.length === 10) d = '234' + d;                           // 815... -> 234815...
    if (d.length < 11 || d.length > 15) throw new HttpError(400, who + ': that phone number does not look right. Example: 0815 117 9933.');
    return 'https://wa.me/' + d;
  }
  const VIEWABLE = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  // Prices are whole naira. Used by materials, quizzes and the semester pass.
  function wholeNaira(v, what, allowBlank) {
    if (allowBlank && (v === '' || v === null || v === undefined)) return 0;
    const n = Number(v);
    if (!Number.isInteger(n) || n < (allowBlank ? 0 : 1) || n > 1000000) throw new HttpError(400, 'Enter the ' + what + ' in naira as a whole number, like 500.');
    return n;
  }
  // Staff helpers cannot change prices or paid status: they keep whatever the item already has.
  function lockMoney(req, b, existing) {
    if (!req.staffUser) return;
    b.paid = !!(existing && existing.paid); b.price = existing && existing.paid ? existing.price : '';
    b.appOnly = !!(existing && existing.appOnly);
  }
  // Marks a material or quiz as paid (with its own price) or free.
  function readPaid(b, doc) {
    if (bool(b.paid)) { doc.paid = true; doc.price = wholeNaira(b.price, 'price'); }
    return doc;
  }

  /* ---------- sign in ---------- */
  route('POST', '/api/admin/login', { limit: ['login', 8, 15 * 60 * 1000] }, async (req, res, ctx) => {
    if (!H.ADMIN_PASSWORD) throw new HttpError(503, 'Admin is not set up. Set the ADMIN_PASSWORD variable on the server.');
    if (H.tooManyFails('adminlogin', 'all', 8)) throw new HttpError(429, 'Too many wrong attempts. Please wait 15 minutes and try again.'); // counted for the admin account itself, from anywhere
    const pw = ctx.body.password;
    if (typeof pw !== 'string' || !H.safeEqual(H.sha(pw), H.sha(H.ADMIN_PASSWORD))) { H.noteFail('adminlogin', 'all', 15 * 60 * 1000); throw new HttpError(401, 'Wrong password.'); }
    H.clearFails('adminlogin', 'all');
    send(res, 200, { ok: true }, { 'Set-Cookie': H.makeCookie(req, 'ew_admin', 'admin', 'admin', 0, H.ADMIN_SESSION_HOURS * 3600) });
  });
  route('POST', '/api/admin/logout', {}, async (req, res) => send(res, 200, { ok: true }, { 'Set-Cookie': [H.clearCookie('ew_admin'), H.clearCookie('ew_staff')] }));
  // A student admin enters their admin code here. Five wrong tries lock that account's admin tools for 15 minutes.
  route('POST', '/api/admin/unlock', { limit: ['staffcode', 20, 15 * 60 * 1000] }, async (req, res, ctx) => {
    const u = await userOf(req);
    if (!u || !u.staff || !u.staff.codeHash) throw new HttpError(403, 'No admin code is set for this account. Ask the main admin.');
    if (H.tooManyFails('staffcode', u.id, 5)) throw new HttpError(429, 'Too many wrong codes. Admin tools are locked for 15 minutes.');
    const code = typeof ctx.body.code === 'string' ? ctx.body.code.trim() : '';
    const say = (label) => store.put('audit', { id: H.newId(), at: Date.now(), uid: u.id, name: u.username, method: 'POST', path: '/api/admin/unlock', label, target: '', detail: '', status: 200 }).catch(() => {});
    if (!code || !(await H.checkPassword(u.staff.codeHash, code)).ok) { H.noteFail('staffcode', u.id, 15 * 60 * 1000); say('Typed a wrong admin code'); throw new HttpError(401, 'That code is not right.'); }
    H.clearFails('staffcode', u.id); say('Opened the admin tools');
    send(res, 200, { ok: true }, { 'Set-Cookie': H.makeCookie(req, 'ew_staff', 'staff', u.id, u.staff.codeV || 0, H.ADMIN_SESSION_HOURS * 3600) });
  });
  route('POST', '/api/admin/lock', {}, async (req, res) => send(res, 200, { ok: true }, { 'Set-Cookie': H.clearCookie('ew_staff') }));
  route('GET', '/api/admin/me', {}, async (req, res) => {
    const master = H.isAdmin(req);
    const u = master ? null : await userOf(req);
    const staff = u && u.staff && Array.isArray(u.staff.perms) && u.staff.perms.length ? { perms: u.staff.perms, title: u.staff.title || '', username: u.username, hasCode: !!u.staff.codeHash, locked: !H.staffUnlocked(req, u) } : null;
    send(res, 200, { admin: master || !!staff, master, staff, configured: !!H.ADMIN_PASSWORD, storage: store.kind });
  });

  /* ---------- overview ---------- */
  route('GET', '/api/admin/overview', { admin: 'analytics' }, async (req, res) => {
    const [users, scores, quizzes, materials, events] = await Promise.all([
      store.list('users'), store.list('scores'), store.list('quizzes'), store.list('materials'), store.list('events'),
    ]);
    const now = Date.now();
    const stats = D.quizStats(scores, quizzes);
    const useStats = await store.list('stats'); // the same attempts number as the Analytics page: quizzes that still exist and are showing
    const attempts = quizzes.filter((q) => !q.hidden).reduce((a, q) => a + ((useStats.find((x) => x.id === 'quiz:' + q.id) || {}).attempts || 0), 0);
    const today = new Date(now + 3600000).toISOString().slice(0, 10);
    const top = quizzes.map((q) => ({ id: q.id, title: q.title, course: D.codesOf(q).join(' / '), ...stats[q.id] })).sort((a, b) => b.attempts - a.attempts).slice(0, 5);
    const newest = users.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6).map((u) => ({ id: u.id, username: u.username, createdAt: u.createdAt || null }));
    send(res, 200, {
      totals: {
        students: users.length, disabled: users.filter((u) => u.disabled).length,
        guests: scores.filter((s) => !users.some((u) => u.id === s.id)).length,
        materials: materials.length, hiddenMaterials: materials.filter((m) => m.hidden).length,
        quizzes: quizzes.length, hiddenQuizzes: quizzes.filter((q) => q.hidden).length,
        attempts, events: events.length, upcoming: events.filter((e) => e.date >= today).length,
        activeWeek: users.filter((u) => (u.lastLoginAt || 0) > now - 7 * day).length,
      },
      series: D.activitySeries(scores, users, 14, now),
      top, newest, storage: store.kind,
    });
  });

  /* ---------- weekly summary (main admin) ---------- */
  route('GET', '/api/admin/summary', A, async (req, res) => {
    const now = Date.now(); const from = now - 7 * day; const prev = now - 14 * day;
    const [users, scores, quizzes, materials, reports, audit, subs] = await Promise.all([store.list('users'), store.list('scores'), store.list('quizzes'), store.list('materials'), store.list('reports'), store.list('audit'), store.list('push')]);
    const joined = users.filter((u) => (u.createdAt || 0) > from).length; const joinedBefore = users.filter((u) => (u.createdAt || 0) > prev && (u.createdAt || 0) <= from).length;
    const active = users.filter((u) => Math.max(u.lastSeenAt || 0, u.lastLoginAt || 0) > from).length;
    const byQuiz = new Map(); let attempts = 0; const who = new Set(); let before = 0;
    for (const sc of scores) for (const h of D.historyOf(sc)) {
      if ((h.at || 0) > from) { attempts++; who.add(sc.id); byQuiz.set(h.q, (byQuiz.get(h.q) || 0) + 1); } else if ((h.at || 0) > prev) before++;
    }
    const title = new Map(quizzes.map((q) => [q.id, q.title + ' (' + D.codesOf(q).join('/') + ')']));
    const top = [...byQuiz.entries()].filter(([id]) => title.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ title: title.get(id), attempts: n }));
    const newMat = materials.filter((m) => (m.addedAt || 0) > from && !m.hidden).length; const newQz = quizzes.filter((q) => (q.addedAt || 0) > from && !q.hidden).length;
    const openReports = reports.filter((r) => !r.resolved && r.status !== 'resolved').length;
    const staffActs = audit.filter((a) => (a.at || 0) > from && a.status < 400); const byName = {};
    staffActs.forEach((a) => { byName[a.name || 'admin'] = (byName[a.name || 'admin'] || 0) + 1; });
    const scheduled = [...materials, ...quizzes].filter((d) => d.publishAt).length;
    const out = { from, to: now, joined, joinedBefore, active, total: users.length, attempts, attemptsBefore: before, takers: who.size, top, newMat, newQz, openReports, staffActions: staffActs.length, byStaff: byName, scheduled, devices: subs.length };
    const arrow = (a, b) => (a > b ? ' (up from ' + b + ')' : a < b ? ' (down from ' + b + ')' : ' (same as last week)');
    out.text = ['Altidian this week', '',
      'New students: ' + joined + arrow(joined, joinedBefore), 'Students who came back: ' + active + ' of ' + users.length,
      'Quiz attempts: ' + attempts + arrow(attempts, before) + ', by ' + who.size + ' students',
      top.length ? 'Most-taken quizzes: ' + top.map((t) => t.title + ' x' + t.attempts).join('; ') : 'No quizzes were taken.',
      'Added: ' + newMat + ' resources, ' + newQz + ' quizzes', 'Open problem reports: ' + openReports,
      'Admin actions: ' + staffActs.length + (scheduled ? '. Waiting to go live: ' + scheduled : '')].join('\n');
    send(res, 200, out);
  });
  /* ---------- students ---------- */
  const userRow = (u, rec, quizIds) => {
    const p = D.pointsFor(rec, quizIds);
    return {
      id: u.id, username: u.username, facultyId: u.facultyId || '', departmentId: u.departmentId || '', level: u.level || 0, avatarId: u.avatarId || '', createdAt: u.createdAt || null, lastLoginAt: u.lastLoginAt || null,
      paidUntil: u.paidUntil || '', unlocked: Array.isArray(u.unlocked) ? u.unlocked : [], unlockedCount: Array.isArray(u.unlocked) ? u.unlocked.length : 0,
      disabled: !!u.disabled, chatMuted: !!u.chatMuted, rep: u.rep || null, hasRecovery: !!u.recovery, points: p.points, done: p.done, rank: D.rankInfo(p.points).title,
      attempts: D.historyOf(rec).length || p.done,
    };
  };
  route('GET', '/api/admin/users', { admin: 'students' }, async (req, res) => {
    const [users, scores, quizzes] = await Promise.all([store.list('users'), store.list('scores'), store.list('quizzes')]);
    const ids = new Set(quizzes.map((q) => q.id));
    const byId = new Map(scores.map((s) => [s.id, s]));
    const noMoney = (r) => (req.staffUser ? Object.assign(r, { paidUntil: '', unlocked: [], unlockedCount: 0 }) : r); // paid access is not for staff
    send(res, 200, users.map((u) => noMoney(userRow(u, byId.get(u.id), ids))).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
  });
  route('GET', '/api/admin/users/:id', { admin: 'students' }, async (req, res, ctx) => {
    const user = await store.get('users', ctx.params[0]);
    if (!user) throw new HttpError(404, 'Student not found.');
    const [quizzes, scores, users, courses] = await Promise.all([store.list('quizzes'), store.list('scores'), store.list('users'), store.list('courses')]);
    const board = D.buildBoard(new Map(users.map((u) => [u.id, u])), scores, new Set(quizzes.map((q) => q.id)));
    const profile = D.buildProfile({ user, rec: scores.find((s) => s.id === user.id) || null, quizzes, courses, board, now: Date.now() });
    profile.user.disabled = !!user.disabled;
    profile.user.hasRecovery = !!user.recovery;
    send(res, 200, profile);
  });
  // The main admin can type a password or let the app make one. An admin with the 'passwords' permission always gets a made-up
  // temporary password, shown once; the student must choose their own at the next sign-in. Admin accounts are never reset by an admin.
  route('POST', '/api/admin/users/:id/password', { admin: 'passwords' }, async (req, res, ctx) => {
    const user = await store.get('users', ctx.params[0]);
    if (!user) throw new HttpError(404, 'Student not found.');
    if (req.staffUser && (user.staff || user.id === req.staffUser.id)) throw new HttpError(403, 'Only the main admin can reset an admin password.');
    let pw = req.staffUser ? '' : H.str(ctx.body.newPassword, 200);
    if (pw && pw.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
    const made = !pw; if (made) pw = Array.from(crypto.randomBytes(8), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
    user.password = await H.hashPassword(pw);
    user.mustChange = made; // a made-up password is only for the first sign-in
    user.sv = (user.sv || 0) + 1; // signs them out everywhere
    user.devices = [];
    await store.put('users', user);
    send(res, 200, made ? { ok: true, temp: pw } : { ok: true });
  });
  route('POST', '/api/admin/users/:id/disable', { admin: 'students' }, async (req, res, ctx) => {
    const user = await store.get('users', ctx.params[0]);
    if (!user) throw new HttpError(404, 'Student not found.');
    if (req.staffUser && (user.staff || user.id === req.staffUser.id)) throw new HttpError(403, 'Only the main admin can switch an admin account off.');
    user.disabled = bool(ctx.body.disabled);
    user.sv = (user.sv || 0) + 1;
    await store.put('users', user);
    send(res, 200, { ok: true, disabled: user.disabled });
  });
  route('POST', '/api/admin/users/:id/clear-scores', A, async (req, res, ctx) => {
    await store.del('scores', ctx.params[0]);
    await store.del('aichats', ctx.params[0]);
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/users/:id', A, async (req, res, ctx) => {
    const u = await store.get('users', ctx.params[0]);
    if (u && u.avatarId) await store.delFile(u.avatarId);
    await store.del('users', ctx.params[0]);
    await store.del('scores', ctx.params[0]);
    send(res, 200, { ok: true });
  });

  route('PUT', '/api/admin/users/:id', A, async (req, res, ctx) => {
    const user = await store.get('users', ctx.params[0]);
    if (!user) throw new HttpError(404, 'Student not found.');
    const b = ctx.body;
    const place = Ac.pickAcademic(b, await Ac.loadAcademics(store));
    Object.assign(user, place);
    await store.put('users', user);
    send(res, 200, { ok: true });
  });
  // Who has paid: a semester pass date and/or single paid items unlocked for this student.
  route('POST', '/api/admin/users/:id/access', A, async (req, res, ctx) => {
    const user = await store.get('users', ctx.params[0]);
    if (!user) throw new HttpError(404, 'Student not found.');
    const b = ctx.body;
    const until = String(b.paidUntil || '').trim();
    if (until && !isDate(until)) throw new HttpError(400, 'Pick a valid date for the semester pass.');
    const [mats, qzs] = await Promise.all([store.list('materials'), store.list('quizzes')]);
    const paidIds = new Set(mats.concat(qzs).filter((x) => x.paid).map((x) => x.id));
    const want = Array.isArray(b.unlocked) ? b.unlocked.map(String) : [];
    const hadItems = new Set(Array.isArray(user.unlocked) ? user.unlocked : []); const prevUntil = user.paidUntil || '';
    user.paidUntil = until;
    user.unlocked = Array.from(new Set(want.filter((id) => paidIds.has(id))));
    // A receipt for everything newly unlocked, so the student can see what they have paid for.
    const cfg = await D.loadConfig(store); const byId = new Map(mats.concat(qzs).map((x) => [x.id, x]));
    const now = Date.now(); user.receipts = Array.isArray(user.receipts) ? user.receipts : [];
    const no = () => 'ALT-' + H.sha(newId() + now).slice(0, 8).toUpperCase(); const gained = [];
    user.unlocked.filter((id) => !hadItems.has(id)).forEach((id) => { const x = byId.get(id); const n1 = no(); user.receipts.push({ id: newId(), no: n1, code: R.makeCode(n1), kind: 'item', ref: id, title: x.title, amount: x.price || 0, at: now }); gained.push(x.title); });
    if (until && until !== prevUntil && until >= D.lagosDate(now)) { { const n2 = no(); user.receipts.push({ id: newId(), no: n2, code: R.makeCode(n2), kind: 'pass', title: 'Semester pass', amount: cfg.passPrice || 0, until, at: now }); } gained.push('Semester pass'); }
    user.receipts = user.receipts.slice(-100);
    await store.put('users', user);
    if (gained.length) push.later({ audience: { uid: user.id }, type: 'direct', title: 'Access unlocked', body: gained.slice(0, 3).join(', ') + (gained.length > 3 ? ' and more' : ''), url: '/#/receipts' });
    send(res, 200, { ok: true, paidUntil: user.paidUntil, unlocked: user.unlocked.length });
  });
  route('DELETE', '/api/admin/users/:id/avatar', { admin: 'students' }, async (req, res, ctx) => {
    const user = await store.get('users', ctx.params[0]);
    if (!user) throw new HttpError(404, 'Student not found.');
    if (user.avatarId) { await store.delFile(user.avatarId); user.avatarId = ''; user.avatarType = ''; await store.put('users', user); }
    send(res, 200, { ok: true });
  });

  /* ---------- faculties, departments, courses ---------- */
  route('GET', '/api/admin/academics', { admin: 'any' }, async (req, res) => {
    const [acad, users] = await Promise.all([Ac.loadAcademics(store), store.list('users')]);
    const count = (k, id) => users.filter((u) => u[k] === id).length;
    send(res, 200, {
      faculties: acad.faculties.map((f) => Object.assign({}, f, { students: count('facultyId', f.id), departments: acad.departments.filter((d) => d.facultyId === f.id).length })),
      departments: acad.departments.map((d) => Object.assign({}, d, { students: count('departmentId', d.id), courses: acad.courses.filter((c) => (c.departmentIds || []).includes(d.id)).length })),
      courses: acad.courses,
      currentSemester: (await D.loadConfig(store)).currentSemester || 0,
    });
  });
  route('POST', '/api/admin/faculties', { admin: 'academics' }, async (req, res, ctx) => {
    const name = clean(ctx.body.name, 90);
    if (!name) throw new HttpError(400, 'Add a faculty name.');
    if ((await store.list('faculties')).some((f) => f.name.toLowerCase() === name.toLowerCase())) throw new HttpError(400, 'That faculty already exists.');
    const doc = { id: newId(), name }; await store.put('faculties', doc);
    send(res, 200, { ok: true, id: doc.id });
  });
  route('PUT', '/api/admin/faculties/:id', { admin: 'academics' }, async (req, res, ctx) => {
    const f = await store.get('faculties', ctx.params[0]);
    if (!f) throw new HttpError(404, 'Faculty not found.');
    const name = clean(ctx.body.name, 90);
    if (!name) throw new HttpError(400, 'Add a faculty name.');
    f.name = name; await store.put('faculties', f);
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/faculties/:id', { admin: 'academics' }, async (req, res, ctx) => {
    const id = ctx.params[0];
    if ((await store.list('departments')).some((d) => d.facultyId === id)) throw new HttpError(400, 'Remove or move this faculty\'s departments first.');
    if ((await store.list('users')).some((u) => u.facultyId === id)) throw new HttpError(400, 'Students are still registered under this faculty.');
    await store.del('faculties', id);
    send(res, 200, { ok: true });
  });
  async function readDept(b, existing) {
    const name = clean(b.name, 90);
    if (!name) throw new HttpError(400, 'Add a department or programme name.');
    const facultyId = String(b.facultyId || '');
    if (!(await store.get('faculties', facultyId))) throw new HttpError(400, 'Choose a faculty.');
    const maxLevel = Number(b.maxLevel);
    if (!Ac.LEVELS.includes(maxLevel)) throw new HttpError(400, 'Choose the highest level (100 to 600).');
    const dup = (await store.list('departments')).some((d) => d.facultyId === facultyId && d.name.toLowerCase() === name.toLowerCase() && (!existing || d.id !== existing.id));
    if (dup) throw new HttpError(400, 'That department already exists in this faculty.');
    return { id: existing ? existing.id : newId(), name, facultyId, maxLevel };
  }
  route('POST', '/api/admin/departments', { admin: 'academics' }, async (req, res, ctx) => {
    const d = await readDept(ctx.body, null); await store.put('departments', d);
    send(res, 200, { ok: true, id: d.id });
  });
  route('PUT', '/api/admin/departments/:id', { admin: 'academics' }, async (req, res, ctx) => {
    const cur = await store.get('departments', ctx.params[0]);
    if (!cur) throw new HttpError(404, 'Department not found.');
    const d = await readDept(ctx.body, cur);
    if (d.facultyId !== cur.facultyId && (await store.list('users')).some((u) => u.departmentId === cur.id)) throw new HttpError(400, 'Students are registered here, so it cannot move to another faculty.');
    await store.put('departments', d);
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/departments/:id', { admin: 'academics' }, async (req, res, ctx) => {
    const id = ctx.params[0];
    if ((await store.list('users')).some((u) => u.departmentId === id)) throw new HttpError(400, 'Students are registered in this department.');
    for (const c of await store.list('courses')) {
      if ((c.departmentIds || []).includes(id)) { c.departmentIds = c.departmentIds.filter((x) => x !== id); await store.put('courses', c); }
    }
    await store.del('departments', id);
    send(res, 200, { ok: true });
  });
  // Faculties and departments from a list: faculties that already exist are reused, the rest are created.
  route('POST', '/api/admin/academics/import', { admin: 'academics' }, async (req, res, ctx) => {
    const groups = Array.isArray(ctx.body && ctx.body.groups) ? ctx.body.groups.slice(0, 40) : [];
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\b(faculty|of|and|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const facs = await store.list('faculties'); const deps = await store.list('departments');
    let newFac = 0, newDep = 0, skipped = 0;
    for (const g of groups) {
      let fac = null;
      if (g.facultyId) fac = facs.find((f) => f.id === String(g.facultyId));
      if (!fac) {
        const name = clean(g.faculty, 90); if (!name) { skipped += (g.departments || []).length; continue; }
        fac = facs.find((f) => norm(f.name) === norm(name));
        if (!fac) { fac = { id: newId(), name }; await store.put('faculties', fac); facs.push(fac); newFac++; }
      }
      const maxLevel = Ac.LEVELS.includes(Number(g.maxLevel)) ? Number(g.maxLevel) : 400;
      for (const n0 of (Array.isArray(g.departments) ? g.departments : []).slice(0, 80)) {
        const name = clean(n0, 90); if (!name) continue;
        if (deps.some((d) => d.facultyId === fac.id && d.name.toLowerCase() === name.toLowerCase())) { skipped++; continue; }
        const d = { id: newId(), name, facultyId: fac.id, maxLevel }; await store.put('departments', d); deps.push(d); newDep++;
      }
    }
    send(res, 200, { ok: true, newFac, newDep, skipped });
  });
  async function readCourse(b, existing) {
    const code = clean(b.code, 10).toUpperCase();
    if (!okCourse(code)) throw new HttpError(400, 'Course code must be 2 to 10 letters or digits, like MBH222.');
    const level = Number(b.level);
    if (!Ac.LEVELS.includes(level)) throw new HttpError(400, 'Choose a level from 100 to 600.');
    if ((await store.list('courses')).some((c) => c.code === code && (!existing || c.id !== existing.id))) throw new HttpError(400, 'Course ' + code + ' already exists.');
    const deps = await store.list('departments');
    const ids = Array.isArray(b.departmentIds) ? [...new Set(b.departmentIds.map(String))] : [];
    if (ids.some((id) => !deps.some((d) => d.id === id))) throw new HttpError(400, 'One of the departments is not valid.');
    const out = { id: existing ? existing.id : newId(), code, name: clean(b.name, 90), level, departmentIds: ids };
    if (existing && existing.units) out.units = existing.units;
    // A request that says nothing about the semester keeps the one the course already has.
    const sm = Number(b.semester === undefined && existing ? existing.semester : b.semester); if (sm === 1 || sm === 2) out.semester = sm;
    return out;
  }
  route('POST', '/api/admin/courses', { admin: 'academics' }, async (req, res, ctx) => {
    const c = await readCourse(ctx.body, null); await store.put('courses', c);
    send(res, 200, { ok: true, id: c.id });
  });
  // The semester the university calendar is on (0 = not set). Saved on its own so no other setting is touched.
  route('PUT', '/api/admin/semester', { admin: 'academics' }, async (req, res, ctx) => {
    const n = Number((ctx.body || {}).currentSemester);
    if (![0, 1, 2].includes(n)) throw new HttpError(400, 'Choose the first semester, the second semester, or leave it unset.');
    const cur = await D.loadConfig(store); await store.put('settings', Object.assign({}, cur, { id: 'config', currentSemester: n }));
    send(res, 200, { ok: true, currentSemester: n });
  });
  // Set the semester of many courses in one go (0 clears it, so the course counts in both semesters).
  route('POST', '/api/admin/courses/semester', { admin: 'academics' }, async (req, res, ctx) => {
    const b = ctx.body || {}; const sm = Number(b.semester);
    if (![0, 1, 2].includes(sm)) throw new HttpError(400, 'Choose the first semester, the second semester, or both.');
    const ids = new Set((Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, 2000)); if (!ids.size) throw new HttpError(400, 'There are no courses to change.');
    let n = 0;
    for (const c of await store.list('courses')) { if (!ids.has(c.id)) continue; if (sm) c.semester = sm; else delete c.semester; await store.put('courses', c); n++; }
    send(res, 200, { ok: true, changed: n });
  });
  // Many courses at once (from a registration form): new codes are created, existing codes are linked to this department.
  route('POST', '/api/admin/courses/bulk', { admin: 'academics' }, async (req, res, ctx) => {
    const b = ctx.body || {}; const dep = await store.get('departments', String(b.departmentId || ''));
    if (!dep) throw new HttpError(400, 'Choose the department these courses belong to.');
    const list = Array.isArray(b.courses) ? b.courses.slice(0, 120) : [];
    if (!list.length) throw new HttpError(400, 'There are no courses to add.');
    const all = await store.list('courses'); const byCode = new Map(all.map((c) => [c.code, c]));
    let added = 0, linked = 0, same = 0; const bad = [];
    for (const r of list) {
      const code = clean(r.code, 10).toUpperCase();
      if (!okCourse(code)) { bad.push(code || '(blank)'); continue; }
      const cur = byCode.get(code);
      if (cur) {
        if ((cur.departmentIds || []).length && !cur.departmentIds.includes(dep.id)) { cur.departmentIds = cur.departmentIds.concat(dep.id); await store.put('courses', cur); linked++; } else same++;
        continue;
      }
      const level = Ac.LEVELS.includes(Number(r.level)) ? Number(r.level) : (Ac.LEVELS.includes(Number(b.level)) ? Number(b.level) : 0);
      if (!level) { bad.push(code); continue; }
      const c = { id: newId(), code, name: clean(r.name, 90), level, departmentIds: [dep.id] };
      const u = Number(r.units); if (u >= 1 && u <= 9) c.units = u;
      const sm = Number(r.semester); if (sm === 1 || sm === 2) c.semester = sm;
      await store.put('courses', c); byCode.set(code, c); added++;
    }
    send(res, 200, { ok: true, added, linked, same, bad });
  });
  route('PUT', '/api/admin/courses/:id', { admin: 'academics' }, async (req, res, ctx) => {
    const cur = await store.get('courses', ctx.params[0]);
    if (!cur) throw new HttpError(404, 'Course not found.');
    const c = await readCourse(ctx.body, cur);
    if (c.code !== cur.code) { // keep materials and quizzes attached when the code changes
      const swap = (x) => { x.courses = D.codesOf(x).map((k) => (k === cur.code ? c.code : k)); x.course = x.courses[0]; };
      for (const m of await store.list('materials')) if (D.hasCode(m, cur.code)) { swap(m); await store.put('materials', m); }
      for (const q of await store.list('quizzes')) if (D.hasCode(q, cur.code)) { swap(q); await store.put('quizzes', q); }
    }
    await store.put('courses', c);
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/courses/:id', { admin: 'academics' }, async (req, res, ctx) => {
    const c = await store.get('courses', ctx.params[0]);
    if (!c) return send(res, 200, { ok: true });
    const used = (await store.list('materials')).some((m) => D.hasCode(m, c.code)) || (await store.list('quizzes')).some((q) => D.hasCode(q, c.code));
    if (used) throw new HttpError(400, 'Resources or quizzes still use ' + c.code + '. Delete or move them first.');
    await store.del('courses', c.id);
    send(res, 200, { ok: true });
  });
  const requireCourse = async (code) => {
    if (!(await store.list('courses')).some((c) => c.code === code)) throw new HttpError(400, 'Pick a course from the list. New courses are added under Academics.');
  };

  // Course codes for one item: `courses` (a list) or the old single `course`. First one is the main code. Up to 8.
  function readCodes(b) {
    const raw = Array.isArray(b.courses) ? b.courses : String(b.courses || b.course || '').split(/[,\s]+/);
    const list = [...new Set(raw.map((c) => clean(c, 10).toUpperCase()).filter(Boolean))];
    if (!list.length) throw new HttpError(400, 'Pick at least one course.');
    if (list.length > 8) throw new HttpError(400, 'One item can serve at most 8 courses.');
    for (const c of list) if (!okCourse(c)) throw new HttpError(400, 'Course code must be 2 to 10 letters or digits, like MBH222.');
    return list;
  }
  const requireCourses = async (codes) => { for (const c of codes) await requireCourse(c); };
  const sameCodes = (a, b) => a.length === b.length && a.every((c, i) => c === b[i]);
  const notifyCourses = (codes, type, noun, title) => { codes.forEach((c) => notifyCourse(c, type, 'New ' + c + ' ' + noun, title)); };

  // Tell the students a course is meant for (department and level) that something new is up.
  async function notifyCourse(code, type, title, body) {
    try {
      const c = (await store.list('courses')).find((x) => x.code === code);
      push.later({ audience: c ? { departmentIds: c.departmentIds || [], level: c.level } : {}, type, title, body, url: type === 'materials' ? '/#/library' : '/#/quizzes' });
    } catch (e) { /* notifications are best effort */ }
  }

  async function notifyCampus(doc, title, body) {
    try {
      const audience = doc.scope === 'department' ? { departmentIds: [doc.departmentId] } : {};
      if (doc.scope === 'faculty') {
        const ds = (await store.list('departments')).filter((d) => d.facultyId === doc.facultyId).map((d) => d.id);
        if (!ds.length) return; audience.departmentIds = ds;
      }
      push.later({ audience, type: 'materials', title, body, url: '/#/campus' });
    } catch (e) { /* best effort */ }
  }

  /* ---------- materials ---------- */
  async function readMaterial(b, existing) {
    const title = clean(b.title, 120);
    const scope = SCOPES.includes(b.scope) ? b.scope : 'course';
    const codes = scope === 'course' ? readCodes(b) : [];
    const course = codes[0] || '';
    const kind = KINDS.includes(b.kind) ? b.kind : 'other';
    const note = clean(b.note, 8000);
    const link = clean(b.link, 500);
    if (!title) throw new HttpError(400, 'Add a title.');
    let departmentId = ''; let facultyId = '';
    if (scope === 'department') {
      const d = await store.get('departments', clean(b.departmentId, 40));
      if (!d) throw new HttpError(400, 'Choose the department this document is for.');
      departmentId = d.id; facultyId = d.facultyId;
    } else if (scope === 'faculty') {
      const f = await store.get('faculties', clean(b.facultyId, 40));
      if (!f) throw new HttpError(400, 'Choose the faculty this document is for.');
      facultyId = f.id;
    }
    if (link && !isHttp(link)) throw new HttpError(400, 'The link must start with http:// or https://.');
    const doc = { id: existing ? existing.id : newId(), title, course, kind, addedAt: existing ? existing.addedAt : Date.now(), pinned: bool(b.pinned), hidden: bool(b.hidden) };
    readPublishAt(b, doc);
    if (codes.length) doc.courses = codes;
    if (scope !== 'course') { doc.scope = scope; if (departmentId) doc.departmentId = departmentId; if (facultyId) doc.facultyId = facultyId; }
    if (existing) ['by', 'byName', 'status', 'approvedAt', 'reason'].forEach((k) => { if (existing[k] !== undefined) doc[k] = existing[k]; });
    if (scope === 'course') { readPaid(b, doc); if (doc.paid && bool(b.appOnly)) doc.appOnly = true; } // campus documents are always free
    if (note) doc.note = note;
    if (link) doc.link = link;
    let fileBuf = null; let dropFile = null;
    if (existing && existing.fileId && !bool(b.removeFile)) {
      doc.fileId = existing.fileId; doc.fileType = existing.fileType; doc.fileName = existing.fileName;
    } else if (existing && existing.fileId) dropFile = existing.fileId;
    if (b.file && b.file.data) {
      const type = String(b.file.type || '');
      if (!FILE_TYPES[type]) throw new HttpError(400, 'That file type is not allowed. Use PDF, Word, PowerPoint, Excel, image, CSV or text.');
      fileBuf = Buffer.from(String(b.file.data), 'base64');
      if (!fileBuf.length) throw new HttpError(400, 'The file is empty.');
      if (fileBuf.length > MAX_FILE_BYTES) throw new HttpError(400, 'That file is over 12 MB.');
      if (!looksLike(fileBuf, type)) throw new HttpError(400, 'The file contents do not match its type.');
      if (doc.fileId) dropFile = doc.fileId;
      doc.fileId = newId(); doc.fileType = type; doc.fileName = clean(b.file.name, 100) || 'file';
    }
    if (doc.paid && doc.fileId && !VIEWABLE.has(doc.fileType)) throw new HttpError(400, 'Paid items must use a PDF or an image, so students can view them without downloading. Convert Word or PowerPoint files to PDF first.');
    if (!doc.note && !doc.link && !doc.fileId) throw new HttpError(400, 'Add a note, a file or a link.');
    return { doc, fileBuf, dropFile };
  }
  async function saveMaterial({ doc, fileBuf, dropFile }) {
    if (fileBuf) await store.putFile(doc.fileId, fileBuf);
    await store.put('materials', doc);
    if (dropFile) await store.delFile(dropFile);
  }
  route('GET', '/api/admin/materials', { admin: 'content' }, async (req, res) => {
    const list = await store.list('materials');
    send(res, 200, list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)));
  });
  route('POST', '/api/admin/materials', { admin: 'content' }, async (req, res, ctx) => {
    lockMoney(req, ctx.body, null);
    const r = await readMaterial(ctx.body, null);
    if (!r.doc.scope) await requireCourses(D.codesOf(r.doc));
    await saveMaterial(r);
    if (!r.doc.hidden && ctx.body.notify !== false) {
      if (r.doc.scope) notifyCampus(r.doc, 'New campus document', r.doc.title);
      else notifyCourses(D.codesOf(r.doc), 'materials', 'resource', r.doc.title);
    }
    send(res, 200, { ok: true, id: r.doc.id });
  });
  route('PUT', '/api/admin/materials/:id', { admin: 'content' }, async (req, res, ctx) => {
    const m = await store.get('materials', ctx.params[0]);
    if (!m) throw new HttpError(404, 'Resource not found.');
    lockMoney(req, ctx.body, m);
    const r = await readMaterial(ctx.body, m);
    if (!r.doc.scope && !sameCodes(D.codesOf(r.doc), D.codesOf(m))) await requireCourses(D.codesOf(r.doc));
    await saveMaterial(r);
    send(res, 200, { ok: true });
  });
  const byWho = (req) => (req.staffUser ? req.staffUser.username : 'Main admin');
  /* ---------- recycle bin ---------- */
  const whoPerms = (req) => (req.staffUser ? { master: false, perms: (req.staffUser.staff && req.staffUser.staff.perms) || [] } : { master: true, perms: [] });
  route('GET', '/api/admin/trash', { admin: 'any' }, async (req, res) => send(res, 200, { days: trash.KEEP_DAYS, items: await trash.list(whoPerms(req)) }));
  route('POST', '/api/admin/trash/:id/restore', { admin: 'any' }, async (req, res, ctx) => {
    const r = await trash.restore(ctx.params[0], whoPerms(req));
    if (r.error) throw new HttpError(r.status || 400, r.error);
    send(res, 200, r);
  });
  route('DELETE', '/api/admin/trash/:id', A, async (req, res, ctx) => {
    const t = await store.get('trash', ctx.params[0]); if (t) await trash.purge(t);
    send(res, 200, { ok: true });
  });
  if (!process.env.NO_REMINDERS) { setTimeout(() => trash.sweep().catch(() => {}), 60000).unref(); setInterval(() => trash.sweep().catch(() => {}), 6 * 3600000).unref(); }

  route('DELETE', '/api/admin/materials/:id', { admin: 'content' }, async (req, res, ctx) => {
    const m = await store.get('materials', ctx.params[0]);
    if (m && m.paid && req.staffUser) throw new HttpError(403, 'Only the main admin can delete a paid item.');
    const trashId = m ? await trash.keep('materials', m, byWho(req)) : '';
    send(res, 200, { ok: true, trashId });
  });


  /* ---------- sponsorship cards ---------- */
  const SP_TYPES = { 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1 };
  async function readSponsor(b, existing) {
    const name = clean(b.name, 60); const headline = clean(b.headline, 90); const text = clean(b.text, 220);
    const buttonLabel = clean(b.buttonLabel, 24) || 'Learn more'; const link = clean(b.link, 500);
    if (!name) throw new HttpError(400, 'Add the sponsor\'s name.');
    if (!headline) throw new HttpError(400, 'Add a headline.');
    if (link && !isHttp(link)) throw new HttpError(400, 'The link must start with http:// or https://.');
    const placement = ['home', 'library', 'both'].includes(b.placement) ? b.placement : 'both';
    const start = clean(b.start, 10); const end = clean(b.end, 10);
    if ((start && !isDate(start)) || (end && !isDate(end))) throw new HttpError(400, 'Use real dates for start and end.');
    if (start && end && end < start) throw new HttpError(400, 'The end date is before the start date.');
    let departmentId = clean(b.departmentId, 40); let facultyId = clean(b.facultyId, 40); let level = Number(b.level) || 0;
    if (departmentId) { const d = await store.get('departments', departmentId); if (!d) throw new HttpError(400, 'Choose a real department.'); facultyId = ''; }
    else if (facultyId && !(await store.get('faculties', facultyId))) throw new HttpError(400, 'Choose a real faculty.');
    if (level && !LEVELS_NUM.includes(level)) level = 0;
    const doc = { id: existing ? existing.id : newId(), name, headline, text, buttonLabel, link, placement, start, end, departmentId, facultyId, level,
      enabled: b.enabled === undefined ? (existing ? !!existing.enabled : true) : bool(b.enabled), createdAt: existing ? existing.createdAt : Date.now(),
      views: existing ? existing.views || 0 : 0, clicks: existing ? existing.clicks || 0 : 0 };
    let imgBuf = null; let dropImg = null;
    if (existing && existing.imageId && !bool(b.removeImage)) { doc.imageId = existing.imageId; doc.imageType = existing.imageType; }
    else if (existing && existing.imageId) dropImg = existing.imageId;
    if (b.image && b.image.data) {
      const type = String(b.image.type || '');
      if (!SP_TYPES[type]) throw new HttpError(400, 'The logo must be a PNG, JPG or WebP picture.');
      imgBuf = Buffer.from(String(b.image.data), 'base64');
      if (!imgBuf.length || !looksLike(imgBuf, type)) throw new HttpError(400, 'That picture could not be read.');
      if (imgBuf.length > 400 * 1024) throw new HttpError(400, 'The picture is over 400 KB. Use a smaller logo.');
      if (doc.imageId) dropImg = doc.imageId;
      doc.imageId = newId(); doc.imageType = type;
    }
    return { doc, imgBuf, dropImg };
  }
  async function saveSponsor({ doc, imgBuf, dropImg }) {
    if (imgBuf) await store.putFile(doc.imageId, imgBuf);
    await store.put('sponsors', doc);
    if (dropImg) await store.delFile(dropImg);
  }
  route('GET', '/api/admin/sponsors', A, async (req, res) => {
    const [list, master] = await Promise.all([store.list('sponsors'), store.get('settings', 'sponsorship')]);
    send(res, 200, { on: !master || master.on !== false, list: list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)) });
  });
  route('PUT', '/api/admin/sponsors-master', A, async (req, res, ctx) => {
    await store.put('settings', { id: 'sponsorship', on: bool(ctx.body.on), at: Date.now() });
    send(res, 200, { ok: true });
  });
  route('POST', '/api/admin/sponsors', A, async (req, res, ctx) => { const r = await readSponsor(ctx.body, null); await saveSponsor(r); send(res, 200, { ok: true, id: r.doc.id }); });
  route('PUT', '/api/admin/sponsors/:id', A, async (req, res, ctx) => {
    const m = await store.get('sponsors', ctx.params[0]); if (!m) throw new HttpError(404, 'Sponsor card not found.');
    await saveSponsor(await readSponsor(ctx.body, m)); send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/sponsors/:id', A, async (req, res, ctx) => {
    const m = await store.get('sponsors', ctx.params[0]);
    if (m) { if (m.imageId) await store.delFile(m.imageId); await store.del('sponsors', m.id); }
    send(res, 200, { ok: true });
  });

  /* ---------- semester packs: several paid items sold together at one price ---------- */
  async function readPack(b, existing) {
    const name = clean(b.name, 80); const description = clean(b.description, 240);
    const price = Math.round(Number(b.price));
    if (!name) throw new HttpError(400, 'Give the pack a name, for example 200L First Semester Pack.');
    if (!(price > 0) || price > 1000000) throw new HttpError(400, 'Set a price in naira.');
    const ids = Array.isArray(b.itemIds) ? [...new Set(b.itemIds.map(String))] : [];
    if (ids.length < 2) throw new HttpError(400, 'Pick at least two paid items for the pack.');
    const [mats, qzs] = await Promise.all([store.list('materials'), store.list('quizzes')]);
    const paid = new Map(mats.concat(qzs).filter((x) => x.paid && !x.scope).map((x) => [x.id, x]));
    if (ids.some((id) => !paid.has(id))) throw new HttpError(400, 'Packs can only hold paid items. One of the picked items is free or no longer exists.');
    let departmentId = clean(b.departmentId, 40); let level = Number(b.level) || 0;
    if (departmentId && !(await store.get('departments', departmentId))) throw new HttpError(400, 'Choose a real department.');
    if (level && !LEVELS_NUM.includes(level)) level = 0;
    return { id: existing ? existing.id : newId(), name, description, price, itemIds: ids, departmentId, level, enabled: b.enabled === undefined ? true : bool(b.enabled), createdAt: existing ? existing.createdAt : Date.now() };
  }
  route('GET', '/api/admin/packs', A, async (req, res) => {
    const [packs, mats, qzs] = await Promise.all([store.list('packs'), store.list('materials'), store.list('quizzes')]);
    const price = new Map(mats.concat(qzs).map((x) => [x.id, x.price || 0]));
    send(res, 200, packs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((p) => Object.assign({}, p, { value: p.itemIds.reduce((a, id) => a + (price.get(id) || 0), 0) })));
  });
  route('POST', '/api/admin/packs', A, async (req, res, ctx) => { const doc = await readPack(ctx.body, null); await store.put('packs', doc); send(res, 200, { ok: true, id: doc.id }); });
  route('PUT', '/api/admin/packs/:id', A, async (req, res, ctx) => {
    const m = await store.get('packs', ctx.params[0]); if (!m) throw new HttpError(404, 'Pack not found.');
    await store.put('packs', await readPack(ctx.body, m)); send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/packs/:id', A, async (req, res, ctx) => { await store.del('packs', ctx.params[0]); send(res, 200, { ok: true }); });

  /* ---------- quizzes ---------- */
  function readQuiz(b, existing) {
    const title = clean(b.title, 120);
    const codes = readCodes(b); const course = codes[0];
    if (!title) throw new HttpError(400, 'Add a quiz title.');
    if (!Array.isArray(b.questions) || b.questions.length < 1 || b.questions.length > 150) throw new HttpError(400, 'A quiz needs 1 to 150 questions.');
    const questions = b.questions.map((q0, i) => {
      const q = q0 || {};
      const text = clean(q.q, 500);
      const opts = Array.isArray(q.o) ? q.o.map((o) => clean(o, 250)) : [];
      if (!text || opts.length !== 4 || opts.some((o) => !o) || !Number.isInteger(q.a) || q.a < 0 || q.a > 3) {
        throw new HttpError(400, 'Question ' + (i + 1) + ' is not complete: it needs text, four options and an answer.');
      }
      const item = { q: text, o: opts, a: q.a };
      const e = clean(q.e, 800); if (e) item.e = e;
      return item;
    });
    return readPaid(b, readPublishAt(b, { id: existing ? existing.id : newId(), title, course, courses: codes, questions, addedAt: existing ? existing.addedAt : Date.now(), hidden: bool(b.hidden) }));
  }
  // Scheduled posting: a hidden item with a future publishAt is shown (and announced) by the timer when the time comes.
  function readPublishAt(b, doc) {
    delete doc.publishAt;
    const raw = b.publishAt; if (raw === undefined || raw === null || raw === '' || !doc.hidden) return doc;
    const str = String(raw).trim(); const ms = typeof raw === 'number' ? raw : Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(str) ? str : str + (str.length <= 16 ? ':00+01:00' : '+01:00')); // no zone given means Nigeria time
    if (!Number.isFinite(ms)) throw new HttpError(400, 'That publish time is not a valid date and time.');
    if (ms > Date.now() + 30000) { if (ms > Date.now() + 366 * 86400000) throw new HttpError(400, 'Choose a publish time within the next year.'); doc.publishAt = ms; }
    return doc;
  }
  async function publishDue() {
    const now = Date.now();
    for (const col of ['materials', 'quizzes']) {
      for (const d of await store.list(col)) {
        if (!d.publishAt || d.publishAt > now) continue;
        delete d.publishAt; d.hidden = false; d.addedAt = now; await store.put(col, d);
        if (d.scope) notifyCampus(d, 'New campus document', d.title);
        else notifyCourses(D.codesOf(d), 'materials', col === 'quizzes' ? 'quiz' : 'resource', d.title);
      }
    }
  }
  if (!process.env.NO_REMINDERS) setInterval(() => publishDue().catch((e) => console.error('publish:', e.message)), 60000).unref();
  route('POST', '/api/admin/publish-due', A, async (req, res) => { await publishDue(); send(res, 200, { ok: true }); });
  route('GET', '/api/admin/quizzes', { admin: 'content' }, async (req, res) => {
    const [quizzes, scores] = await Promise.all([store.list('quizzes'), store.list('scores')]);
    const stats = D.quizStats(scores, quizzes);
    send(res, 200, quizzes.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).map((q) => Object.assign({}, q, { stats: stats[q.id] })));
  });
  route('POST', '/api/admin/quizzes', { admin: 'content' }, async (req, res, ctx) => {
    lockMoney(req, ctx.body, null);
    const doc = readQuiz(ctx.body, null);
    await requireCourses(D.codesOf(doc));
    await store.put('quizzes', doc);
    if (!doc.hidden && ctx.body.notify !== false) notifyCourses(D.codesOf(doc), 'materials', 'quiz', doc.title);
    send(res, 200, { ok: true, id: doc.id, count: doc.questions.length });
  });
  route('PUT', '/api/admin/quizzes/:id', { admin: 'content' }, async (req, res, ctx) => {
    const q = await store.get('quizzes', ctx.params[0]);
    if (!q) throw new HttpError(404, 'Quiz not found.');
    lockMoney(req, ctx.body, q);
    const doc = readQuiz(ctx.body, q);
    if (!sameCodes(D.codesOf(doc), D.codesOf(q))) await requireCourses(D.codesOf(doc));
    await store.put('quizzes', doc);
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/quizzes/:id', { admin: 'content' }, async (req, res, ctx) => {
    const q0 = await store.get('quizzes', ctx.params[0]);
    if (q0 && q0.paid && req.staffUser) throw new HttpError(403, 'Only the main admin can delete a paid item.');
    const trashId = q0 ? await trash.keep('quizzes', q0, byWho(req)) : '';
    send(res, 200, { ok: true, trashId });
  });

  /* ---------- events ---------- */
  function readEvent(b, existing) {
    const title = clean(b.title, 120);
    const date = clean(b.date, 10);
    const time = clean(b.time, 5);
    const link = clean(b.link, 500);
    if (!title) throw new HttpError(400, 'Add an event title.');
    if (!isDate(date)) throw new HttpError(400, 'Pick a valid date.');
    if (time && !isTime(time)) throw new HttpError(400, 'Time must look like 14:30.');
    if (link && !isHttp(link)) throw new HttpError(400, 'The link must start with http:// or https://.');
    const doc = { id: existing ? existing.id : newId(), title, date, createdAt: existing ? existing.createdAt : Date.now() };
    if (time) doc.time = time;
    const location = clean(b.location, 120); if (location) doc.location = location;
    const description = clean(b.description, 1000); if (description) doc.description = description;
    if (link) doc.link = link;
    if (H.okId(b.departmentId)) doc.departmentId = b.departmentId;
    if (Number(b.level) && Ac.LEVELS.includes(Number(b.level))) doc.level = Number(b.level);
    if (existing && existing.by) { doc.by = existing.by; doc.byName = existing.byName; }
    return doc;
  }
  route('GET', '/api/admin/events', { admin: 'notices' }, async (req, res) => {
    const list = await store.list('events');
    send(res, 200, list.sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))));
  });
  route('POST', '/api/admin/events', { admin: 'notices' }, async (req, res, ctx) => {
    const doc = readEvent(ctx.body, null);
    await store.put('events', doc);
    if (ctx.body.notify !== false) push.later({ audience: { departmentIds: doc.departmentId ? [doc.departmentId] : [], level: doc.level || 0 }, type: 'events', title: doc.title, body: doc.date + (doc.time ? ' · ' + doc.time : '') + (doc.location ? ' · ' + doc.location : ''), url: '/#/events' });
    send(res, 200, { ok: true, id: doc.id });
  });
  route('PUT', '/api/admin/events/:id', { admin: 'notices' }, async (req, res, ctx) => {
    const e = await store.get('events', ctx.params[0]);
    if (!e) throw new HttpError(404, 'Event not found.');
    await store.put('events', readEvent(ctx.body, e));
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/events/:id', { admin: 'notices' }, async (req, res, ctx) => {
    const e0 = await store.get('events', ctx.params[0]);
    const trashId = e0 ? await trash.keep('events', e0, byWho(req)) : '';
    send(res, 200, { ok: true, trashId });
  });

  /* ---------- announcement banner ---------- */
  route('GET', '/api/admin/notice', { admin: 'notices' }, async (req, res) => {
    const n = await store.get('settings', 'notice');
    send(res, 200, { text: (n && n.text) || '', level: (n && n.level) || 'info' });
  });
  route('PUT', '/api/admin/notice', { admin: 'notices' }, async (req, res, ctx) => {
    const text = clean(ctx.body.text, 240);
    const level = LEVELS.includes(ctx.body.level) ? ctx.body.level : 'info';
    if (!text) { await store.del('settings', 'notice'); return send(res, 200, { ok: true, text: '', level }); }
    await store.put('settings', { id: 'notice', text, level, at: Date.now() });
    if (bool(ctx.body.push)) push.later({ audience: {}, type: 'notices', title: 'Announcement', body: text, url: '/' });
    send(res, 200, { ok: true, text, level });
  });

  /* ---------- staff: students with limited admin powers ---------- */
  const PERMS = { analytics: 'Overview, analytics and sign-up progress (no money figures)', students: 'See students and switch accounts off or on (no deletions or paid access)', passwords: "Reset a student's password (gives a one-time temporary password; give this one carefully)", content: 'Notes, quizzes and campus documents (cannot set prices)', academics: 'Faculties, departments and courses', notices: 'Notice banner, events, timetables and scheduled posts', uploads: 'Review notes students send in', moderation: 'Chat moderation, reports and leaderboard clean-up', push: 'Send push notifications to students' };
  route('GET', '/api/admin/staff', A, async (req, res) => {
    const users = await store.list('users');
    send(res, 200, { perms: PERMS, staff: users.filter((u) => u.staff && Array.isArray(u.staff.perms)).map((u) => ({ id: u.id, username: u.username, perms: u.staff.perms, title: u.staff.title || '', hasCode: !!u.staff.codeHash, since: u.staff.at || 0, deptId: u.departmentId || '', level: u.level || 0 })) });
  });
  route('POST', '/api/admin/staff', A, async (req, res, ctx) => {
    const name = clean(ctx.body.username, 60).toLowerCase();
    const user = (await store.list('users')).find((u) => String(u.username).toLowerCase() === name);
    if (!user) throw new HttpError(404, 'No student has that username.');
    const perms = (Array.isArray(ctx.body.perms) ? ctx.body.perms : []).filter((p) => PERMS[p]);
    if (!perms.length) throw new HttpError(400, 'Tick at least one thing this person may do.');
    const prev = user.staff || {}; const code = typeof ctx.body.code === 'string' ? ctx.body.code.trim() : '';
    if (!prev.codeHash && !code) throw new HttpError(400, 'Give this admin a code. They type it every time they open the admin tools.');
    if (code && !/^[A-Za-z0-9]{6,20}$/.test(code)) throw new HttpError(400, 'The code must be 6 to 20 letters or numbers.');
    user.staff = { perms: Array.from(new Set(perms)), title: clean(ctx.body.title, 30), at: prev.at || Date.now(), codeHash: prev.codeHash || '', codeV: prev.codeV || 0 };
    if (code) { user.staff.codeHash = await H.hashPassword(code); user.staff.codeV = (prev.codeV || 0) + 1; } // a new code cancels every unlock at once
    await store.put('users', user);
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/staff/:id', A, async (req, res, ctx) => {
    const user = await store.get('users', ctx.params[0]);
    if (user && user.staff) { delete user.staff; await store.put('users', user); }
    send(res, 200, { ok: true });
  });
  // Admin activity: filter by admin (?uid=), from/to day (?from=YYYY-MM-DD&to=), words (?q=), and page with ?skip=.
  route('GET', '/api/admin/audit', A, async (req, res, ctx) => {
    const all = (await store.list('audit')).sort((a, b) => b.at - a.at);
    for (const old of all.slice(5000)) await store.del('audit', old.id); // keep the newest 5000
    const q = ctx.query, uid = q.get('uid') || '', qq = (q.get('q') || '').toLowerCase().trim();
    const day = (v, end) => { const t = Date.parse(v + 'T00:00:00+01:00'); return Number.isFinite(t) ? t + (end ? 86400000 : 0) : 0; }; // days are Lagos days
    const from = q.get('from') ? day(q.get('from')) : 0, to = q.get('to') ? day(q.get('to'), true) : 0;
    const rows = all.slice(0, 5000).filter((a) => (!uid || a.uid === uid) && (!from || a.at >= from) && (!to || a.at < to) && (!qq || [a.name, a.label, a.target, a.detail, a.path].join(' ').toLowerCase().includes(qq)));
    const skip = Math.max(0, parseInt(q.get('skip'), 10) || 0);
    const admins = []; const seen = new Set(); for (const a of all) if (!seen.has(a.uid)) { seen.add(a.uid); admins.push({ uid: a.uid, name: a.name }); }
    send(res, 200, { total: rows.length, rows: rows.slice(skip, skip + 100), admins });
  });

  /* ---------- site settings ---------- */
  route('GET', '/api/admin/config', A, async (req, res) => send(res, 200, await D.loadConfig(store)));
  route('PUT', '/api/admin/config', A, async (req, res, ctx) => {
    const b = ctx.body;
    const cur = await D.loadConfig(store);
    const next = {
      id: 'config',
      siteName: clean(b.siteName, 60) || cur.siteName,
      tagline: clean(b.tagline, 120),
      motto: clean(b.motto, 60),
      heroTitle: clean(b.heroTitle, 90) || cur.heroTitle,
      heroText: clean(b.heroText, 300),
      footerText: clean(b.footerText, 120),
      footerOn: b.footerOn === undefined ? cur.footerOn !== false : bool(b.footerOn),
      mottoOn: b.mottoOn === undefined ? cur.mottoOn !== false : bool(b.mottoOn),
      registrationOpen: bool(b.registrationOpen),
      requireLogin: bool(b.requireLogin),
      leaderboardEnabled: bool(b.leaderboardEnabled),
      chatEnabled: bool(b.chatEnabled),
      dmEnabled: b.dmEnabled === undefined ? true : bool(b.dmEnabled),
      contribEnabled: bool(b.contribEnabled),
      contribPoints: (() => { if (b.contribPoints === undefined || b.contribPoints === '') return cur.contribPoints; const n = Number(b.contribPoints); if (!Number.isInteger(n) || n < 0 || n > 500) throw new HttpError(400, 'Points for an approved upload must be a whole number from 0 to 500.'); return n; })(),
      payBank: clean(b.payBank, 60), payAccountName: clean(b.payAccountName, 80), payNote: clean(b.payNote, 300),
      payAccountNumber: (() => { const n = String(b.payAccountNumber || '').replace(/\s+/g, ''); if (n && !/^\d{10}$/.test(n)) throw new HttpError(400, 'The account number must be 10 digits.'); return n; })(),
      paystackOn: bool(b.paystackOn),
      maxDevices: (() => { if (b.maxDevices === undefined || b.maxDevices === '') return cur.maxDevices; const n = Number(b.maxDevices); if (!Number.isInteger(n) || n < 0 || n > 5) throw new HttpError(400, 'Devices per student must be a whole number from 0 to 5 (0 means no limit).'); return n; })(),
      groupMax: (() => { if (b.groupMax === undefined || b.groupMax === '') return cur.groupMax; const n = Number(b.groupMax); if (!Number.isInteger(n) || n < 2 || n > 500) throw new HttpError(400, 'Study group size must be a whole number from 2 to 500.'); return n; })(),
      groupMaxV: 2,
      examBoost: b.examBoost === undefined ? cur.examBoost !== false : bool(b.examBoost),
      examWindow: (() => { if (b.examWindow === undefined || b.examWindow === '') return cur.examWindow || 14; const n = Number(b.examWindow); if (!Number.isInteger(n) || n < 3 || n > 30) throw new HttpError(400, 'Exam season must start 3 to 30 days before the exam.'); return n; })(),
      habitOn: b.habitOn === undefined ? cur.habitOn !== false : bool(b.habitOn),
      winbackOn: b.winbackOn === undefined ? cur.winbackOn !== false : bool(b.winbackOn),
      winbackDays: (() => { if (b.winbackDays === undefined || b.winbackDays === '') return cur.winbackDays || 4; const n = Number(b.winbackDays); if (!Number.isInteger(n) || n < 2 || n > 30) throw new HttpError(400, 'Days away must be from 2 to 30.'); return n; })(),
      winbackGap: (() => { if (b.winbackGap === undefined || b.winbackGap === '') return cur.winbackGap || 7; const n = Number(b.winbackGap); if (!Number.isInteger(n) || n < 2 || n > 60) throw new HttpError(400, 'Days between reminders must be from 2 to 60.'); return n; })(),
      winbackMax: (() => { if (b.winbackMax === undefined || b.winbackMax === '') return cur.winbackMax || 3; const n = Number(b.winbackMax); if (!Number.isInteger(n) || n < 1 || n > 10) throw new HttpError(400, 'Reminders in a row must be from 1 to 10.'); return n; })(),
      winbackHour: (() => { if (b.winbackHour === undefined || b.winbackHour === '') return cur.winbackHour === undefined ? 17 : cur.winbackHour; const n = Number(b.winbackHour); if (!Number.isInteger(n) || n < 6 || n > 21) throw new HttpError(400, 'Send hour must be from 6 to 21.'); return n; })(),
      xmas: b.xmas === undefined ? cur.xmas !== false : bool(b.xmas),
      appEnforce: bool(b.appEnforce),
      appLink: (() => { const v = clean(b.appLink, 300); if (v && !isHttp(v)) throw new HttpError(400, 'The app link must start with http:// or https://.'); return v; })(),
      passPrice: wholeNaira(b.passPrice, 'semester pass price', true),
      passMin: (() => { if (b.passMin === undefined || b.passMin === '') return cur.passMin || 6; const n = Number(b.passMin); if (!Number.isInteger(n) || n < 1 || n > 200) throw new HttpError(400, 'The pass minimum must be a whole number from 1 to 200.'); return n; })(),
      passEnds: (() => { const d = String(b.passEnds || '').trim(); if (d && !isDate(d)) throw new HttpError(400, 'Pick a valid last day for the semester pass.'); return d; })(),
      levelOpen: cur.levelOpen, levelEnds: cur.levelEnds,
      currentSemester: cur.currentSemester || 0, // changed on the Academics page only
      moveOn: bool(b.moveOn), moveCount: bool(b.moveCount),
      moveEnds: (() => { const d = String(b.moveEnds || '').trim(); if (d && !isDate(d)) throw new HttpError(400, 'Pick a valid day for the move-over countdown.'); return d; })(),
      moveTitle: clean(b.moveTitle, 80), moveText: clean(b.moveText, 240),
      support1Name: clean(b.support1Name, 40), support1Wa: waContact(b.support1Wa, 'Admin 1'),
      support2Name: clean(b.support2Name, 40), support2Wa: waContact(b.support2Wa, 'Admin 2'),
      links: {},
    };
    const L = b.links || {};
    Object.keys(D.DEFAULT_CONFIG.links).forEach((k) => {
      const v = clean(L[k], 200);
      if (!v) { next.links[k] = ''; return; }
      if (k === 'email') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new HttpError(400, 'That email address does not look right.');
      } else if (!isHttp(v)) throw new HttpError(400, 'The ' + k + ' link must start with http:// or https://.');
      next.links[k] = v;
    });
    await store.put('settings', next);
    send(res, 200, D.mergeConfig(next));
  });

  /* ---------- leaderboard ---------- */
  route('GET', '/api/admin/board', { admin: 'moderation' }, async (req, res) => {
    const [users, scores, quizzes] = await Promise.all([store.list('users'), store.list('scores'), store.list('quizzes')]);
    const board = D.buildBoard(new Map(users.map((u) => [u.id, u])), scores, new Set(quizzes.map((q) => q.id)));
    send(res, 200, board.map((b, i) => ({ rank: i + 1, id: b.id, name: b.name, isUser: b.isUser, points: b.points, done: b.done })));
  });
  route('DELETE', '/api/admin/board/:id', { admin: 'moderation' }, async (req, res, ctx) => {
    await store.del('scores', ctx.params[0]);
    send(res, 200, { ok: true });
  });
  route('POST', '/api/admin/board/reset', A, async (req, res, ctx) => {
    if (ctx.body.confirm !== 'RESET') throw new HttpError(400, 'Type RESET to confirm.');
    const scores = await store.list('scores');
    for (const s of scores) await store.del('scores', s.id);
    send(res, 200, { ok: true, cleared: scores.length });
  });

  /* ---------- CSV downloads ---------- */
  route('GET', '/api/admin/export/:what', A, async (req, res, ctx) => {
    const what = ctx.params[0];
    const [users, scores, quizzes] = await Promise.all([store.list('users'), store.list('scores'), store.list('quizzes')]);
    const ids = new Set(quizzes.map((q) => q.id));
    const byId = new Map(scores.map((s) => [s.id, s]));
    let rows;
    if (what === 'students') {
      const acad = await Ac.loadAcademics(store);
      const fn = (id) => (acad.faculties.find((f) => f.id === id) || {}).name || ''; const dn = (id) => (acad.departments.find((d) => d.id === id) || {}).name || '';
      rows = [['Username', 'Faculty', 'Department', 'Level', 'Joined', 'Last login', 'Status', 'Points', 'Quizzes done', 'Rank']].concat(users.map((u) => {
        const r = userRow(u, byId.get(u.id), ids);
        return [r.username, fn(r.facultyId), dn(r.departmentId), r.level || '', r.createdAt ? new Date(r.createdAt).toISOString() : '', r.lastLoginAt ? new Date(r.lastLoginAt).toISOString() : '', r.disabled ? 'disabled' : 'active', r.points, r.done, r.rank];
      }));
    } else if (what === 'scores') {
      const name = new Map(users.map((u) => [u.id, u.username]));
      rows = [['Student', 'Quiz', 'Course', 'Best correct', 'Out of', 'Percent']];
      scores.forEach((s) => {
        Object.keys(s.best || {}).forEach((qid) => {
          const q = quizzes.find((x) => x.id === qid); if (!q) return;
          const b = s.best[qid];
          rows.push([name.get(s.id) || s.nick || 'Guest', q.title, D.codesOf(q).join(' / '), b.correct, b.total, b.total ? Math.round((b.correct / b.total) * 100) : 0]);
        });
      });
    } else throw new HttpError(404, 'Unknown export.');
    send(res, 200, '﻿' + csv(rows), {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="altidian-${what}.csv"`,
      'Cache-Control': 'no-store',
    });
  });
};
