'use strict';
/* Routes for students and visitors. */
const crypto = require('crypto');
const H = require('../lib/helpers');
const D = require('../lib/domain');
const Ac = require('../lib/academics');
const { looksLike } = require('../lib/files');
const Elec = require('../lib/election');
const Pay = require('../lib/paystack');
const Cl = require('../lib/classes');
const AI = require('../lib/ai');
const Rv = require('../lib/review');

const { HttpError } = H;

const qHash = (q) => H.sha(String(q.q)).slice(0, 10); // follows a question even if the quiz is reordered

module.exports = function registerPublic({ route, store, send, userOf, fileTypes, stats }) {
  const publicUser = (u) => ({ id: u.id, username: u.username, createdAt: u.createdAt || null, facultyId: u.facultyId || '', departmentId: u.departmentId || '', level: u.level || 0, rep: u.rep || null, avatarId: u.avatarId || '', paidUntil: u.paidUntil || '', rulesV: u.rulesV || 0, mustChange: !!u.mustChange, staff: u.staff && Array.isArray(u.staff.perms) && u.staff.perms.length ? { perms: u.staff.perms, title: u.staff.title || '' } : null });
  const Dev = require('../lib/devices')(store);
  const RULES_VERSION = 1; // raise this when the student rules change, and every student is asked to accept them again
  const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const MAX_AVATAR = 400 * 1024;

  async function startSession(req, res, user, extra, opts) {
    return Object.assign({ 'Set-Cookie': await Dev.cookieFor(req, user, opts) }, extra || {});
  }

  // A guest who logs in or registers keeps the scores they earned on this device.
  async function claimGuest(deviceId, user) {
    if (!H.okDevice(deviceId) || deviceId === user.id) return;
    const g = await store.get('scores', deviceId);
    if (!g) return;
    const rec = (await store.get('scores', user.id)) || { id: user.id, nick: '', best: {} };
    rec.best = rec.best || {};
    Object.keys(g.best || {}).forEach((id) => {
      if (!rec.best[id] || g.best[id].correct > rec.best[id].correct) rec.best[id] = g.best[id];
    });
    rec.history = D.historyOf(rec).concat(D.historyOf(g)).sort((a, b) => a.at - b.at).slice(-D.HISTORY_LIMIT);
    rec.updatedAt = Math.max(rec.updatedAt || 0, g.updatedAt || 0);
    await store.put('scores', rec);
    await store.del('scores', deviceId);
  }

  const findByName = async (name) => {
    const users = await store.list('users');
    return users.find((u) => u.username.toLowerCase() === name.toLowerCase()) || null;
  };

  // A sponsor card is live when it is switched on, inside its dates, and matches who is looking.
  const sponsorLive = (x, user) => {
    if (!x.enabled) return false;
    const today = D.lagosDate(Date.now());
    if (x.start && today < x.start) return false;
    if (x.end && today > x.end) return false;
    if (x.departmentId) return !!user && user.departmentId === x.departmentId && (!x.level || Number(user.level) === x.level);
    if (x.facultyId) return !!user && user.facultyId === x.facultyId && (!x.level || Number(user.level) === x.level);
    if (x.level) return !!user && Number(user.level) === x.level;
    return true;
  };
  const sponsorCount = (field) => async (req, res, ctx) => {
    const x = await store.get('sponsors', ctx.params[0]);
    if (x) { x[field] = (x[field] || 0) + 1; await store.put('sponsors', x); }
    send(res, 200, { ok: true });
  };
  route('POST', '/api/sponsor/:id/seen', { limit: ['sponsor', 120, 60 * 60 * 1000] }, sponsorCount('views'));
  route('POST', '/api/sponsor/:id/click', { limit: ['sponsor', 120, 60 * 60 * 1000] }, sponsorCount('clicks'));
  route('GET', '/sponsor-img/:id', {}, async (req, res, ctx) => {
    const id = ctx.params[0];
    const x = (await store.list('sponsors')).find((s) => s.imageId === id);
    const buf = x ? await store.getFile(id) : null;
    if (!buf) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    send(res, 200, buf, { 'Content-Type': x.imageType, 'Cache-Control': 'public, max-age=2592000', 'Content-Security-Policy': 'sandbox' });
  });

  // Tiny public answer: is the Christmas theme on? Read by every page, including the admin panel.
  route('GET', '/api/xmas', {}, async (req, res) => send(res, 200, { on: (await D.loadConfig(store)).xmas !== false }, { 'Cache-Control': 'no-store' }));

  /* ---------- everything the site needs to draw itself ---------- */
  route('GET', '/api/state', {}, async (req, res, ctx) => {
    const [materials, quizzes, scores, events, users, notice, config, timetable, classnotes, sponsorsAll, sponsorMaster, packsAll] = await Promise.all([
      store.list('materials'), store.list('quizzes'), store.list('scores'), store.list('events'),
      store.list('users'), store.get('settings', 'notice'), D.loadConfig(store), store.list('timetable'), store.list('classnotes'), store.list('sponsors'), store.get('settings', 'sponsorship'), store.list('packs'),
    ]);
    const academics = await Ac.loadAcademics(store);
    const user = await userOf(req);
    const kicked = !user && !!req._kicked;
    const dev = String(ctx.query.get('device') || '');
    const meId = user ? user.id : (H.okDevice(dev) ? dev : '');

    const quizIds = new Set(quizzes.map((q) => q.id));
    const usersById = new Map(users.map((u) => [u.id, u]));
    const board = D.buildBoard(usersById, scores, quizIds);

    let me = null;
    const rec = meId ? scores.find((s) => s.id === meId) : null;
    if (rec) {
      const { points, done } = D.pointsFor(rec, quizIds);
      const idx = board.findIndex((b) => b.id === meId);
      const missed = {};
      quizzes.forEach((q) => { const hs = (rec.missed || {})[q.id]; if (!hs || !hs.length || q.hidden) return; const set = new Set(hs); const at = []; q.questions.forEach((x, i) => { if (set.has(qHash(x))) at.push(i); }); if (at.length) missed[q.id] = at; });
      const rv = user ? Rv.summary(JSON.parse(JSON.stringify(rec)), quizzes, qHash, user) : { due: 0, later: 0 };
      me = { points, done, best: rec.best || {}, nick: rec.nick || '', position: idx >= 0 ? idx + 1 : null, rank: D.rankInfo(points), missed, review: { due: rv.due, later: rv.later }, weak: user ? Rv.weak(rec, quizzes, user, 3) : [] };
    }

    const visibleAll = materials.filter((m) => !m.hidden);
    const visibleMaterials = visibleAll.filter((m) => !m.scope);
    const campusAudience = (m) => m.scope === 'university' || (user && (m.scope === 'faculty' ? user.facultyId === m.facultyId : m.scope === 'department' && user.departmentId === m.departmentId));
    const visibleQuizzes = quizzes.filter((q) => !q.hidden);
    send(res, 200, {
      config: Object.assign({}, config, { aiOn: (await AI.settings(store)).enabled, aiName: (await AI.settings(store)).name, aiVendor: (await AI.settings(store)).vendor, paystack: Pay.enabled(config), passReady: D.passReady(config, user, academics.courses, materials.concat(quizzes)) }), academics, election: await Elec.summary(store, user),
      notice: user && notice && notice.text ? { text: notice.text, level: notice.level || 'info' } : null,
      materials: visibleMaterials
        .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
        .map((m) => {
          const open = D.hasAccess(user, m);
          // An "App only" note shows its title, but its content opens only inside the Altidian Android app.
          const needApp = open && !!m.appOnly && !!config.appEnforce && !H.isApp(req) && !H.isAdmin(req);
          const show = open && !needApp;
          // A locked item still shows its title and price, but none of its content.
          return {
            id: m.id, title: m.title, course: D.courseFor(m, user, academics.courses), kind: m.kind, pinned: !!m.pinned, addedAt: m.addedAt, ...(m.byName ? { by: m.byName } : {}),
            note: show ? m.note || '' : '', link: show ? m.link || '' : '', fileId: show ? m.fileId || '' : '', fileName: show ? m.fileName || '' : '',
            ...(m.paid ? { paid: true, price: m.price, locked: !open } : {}),
            ...(needApp ? { needApp: true } : {}),
          };
        }),
      campus: visibleAll.filter((m) => m.scope && campusAudience(m)).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
        .map((m) => ({ id: m.id, title: m.title, scope: m.scope, kind: m.kind, departmentId: m.departmentId || '', facultyId: m.facultyId || '', pinned: !!m.pinned, addedAt: m.addedAt, note: m.note || '', link: m.link || '', fileId: m.fileId || '', fileName: m.fileName || '' })),
      sponsors: (sponsorMaster && sponsorMaster.on === false ? [] : sponsorsAll.filter((x) => sponsorLive(x, user))).slice(0, 6)
        .map((x) => ({ id: x.id, name: x.name, headline: x.headline, text: x.text || '', buttonLabel: x.buttonLabel, link: x.link || '', placement: x.placement, imageId: x.imageId || '' })),
      packs: packsAll.filter((x) => x.enabled && (!x.departmentId || (user && user.departmentId === x.departmentId)) && (!x.level || (user && Number(user.level) === x.level)))
        .map((x) => {
          const items = x.itemIds.map((id) => materials.find((m) => m.id === id) || quizzes.find((q) => q.id === id)).filter((m) => m && !m.hidden);
          const have = (m) => D.hasAccess(user, m);
          return { id: x.id, name: x.name, description: x.description || '', price: x.price, count: items.length, value: items.reduce((a, m) => a + (m.price || 0), 0), owned: items.length > 0 && items.every(have),
            items: items.map((m) => ({ title: m.title, course: D.courseFor(m, user, academics.courses) || '' })) };
        }).filter((x) => x.count >= 2),
      quizzes: visibleQuizzes.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).map((q) => {
        const open = D.hasAccess(user, q);
        // A locked quiz keeps its title, price and question count, but no questions or answers.
        return { ...q, course: D.courseFor(q, user, academics.courses), count: q.questions.length, questions: open ? q.questions : [], ...(q.paid ? { locked: !open } : {}) };
      }),
      events: events.filter((e) => Cl.classMatch(e, user)).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 200)
        .map((e) => ({ id: e.id, title: e.title, date: e.date, time: e.time, location: e.location, description: e.description, link: e.link, ...(e.departmentId || e.level ? { scoped: true } : {}), ...(e.byName ? { by: e.byName } : {}) })),
      timetable: user ? timetable.filter((t) => (t.uid ? t.uid === user.id : Cl.classMatch(t, user))).slice(0, 400).map((t) => ({ id: t.id, kind: t.kind, title: t.title, course: t.course || '', day: t.day || 0, date: t.date || '', start: t.start || '', end: t.end || '', venue: t.venue || '', mine: !!t.uid, by: t.byName || '' })) : [],
      classNotes: user ? classnotes.filter((n) => Cl.classMatch(n, user) && n.at > Date.now() - 30 * 86400000).sort((a, b) => b.at - a.at).slice(0, 8).map((n) => ({ id: n.id, text: n.text, by: n.byName, at: n.at, kind: n.kind === 'summary' ? 'summary' : 'update', course: n.course || '' })) : [],
      board: config.leaderboardEnabled
        ? board.slice(0, 200).map((b, i) => ({ rank: i + 1, name: b.name, points: b.points, done: b.done, isUser: b.isUser, me: b.id === meId, ...(user && b.isUser && b.id !== meId && config.chatEnabled && config.dmEnabled !== false ? { uid: b.id } : {}), avatar: b.avatar, dept: b.dept, level: b.level }))
        : [],
      stats: { materials: visibleMaterials.length, quizzes: visibleQuizzes.length, students: users.filter((u) => !u.disabled).length },
      user: user ? publicUser(user) : null,
      ...(kicked ? { kicked: true } : {}),
      me,
    });
  });

  // Keeps the most recently opened files in memory (up to about 30 MB) so the database is not asked again and again.
  const FILE_CACHE = new Map(); let fileCacheBytes = 0;
  async function fileCache(id) {
    if (FILE_CACHE.has(id)) { const b = FILE_CACHE.get(id); FILE_CACHE.delete(id); FILE_CACHE.set(id, b); return b; }
    const b = await store.getFile(id);
    if (b && b.length < 8 * 1024 * 1024) {
      FILE_CACHE.set(id, b); fileCacheBytes += b.length;
      while (fileCacheBytes > 30 * 1024 * 1024 && FILE_CACHE.size) { const k = FILE_CACHE.keys().next().value; fileCacheBytes -= FILE_CACHE.get(k).length; FILE_CACHE.delete(k); }
    }
    return b;
  }

  route('GET', '/files/:id', {}, async (req, res, ctx) => {
    const id = ctx.params[0];
    const mats = await store.list('materials');
    const m = mats.find((x) => x.fileId === id);
    let allowed = !!m && (!m.hidden || H.isAdmin(req));
    if (m && !allowed) { // pending uploads can be opened by the student who shared them and by the class rep who reviews them
      const u = await userOf(req);
      if (u && m.by === u.id) allowed = true;
      else if (u && Cl.repScope(u)) { const course = (await store.list('courses')).find((c) => c.code === m.course); allowed = m.status === 'pending' && Cl.courseInScope(course, Cl.repScope(u)); }
    }
    if (!allowed) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    if (m.paid && !H.isAdmin(req) && !D.hasAccess(await userOf(req), m)) {
      return send(res, 403, 'This file is locked. Open Altidian and unlock it first.', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    }
    if (m.appOnly && !H.isApp(req) && !H.isAdmin(req) && (await D.loadConfig(store)).appEnforce) {
      return send(res, 403, 'This note opens only in the Altidian app.', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    }
    // Paid files are view-only: only Altidian's own viewer asks for them (it sends this header).
    // Typing the address into a browser, or a download link, gets nothing.
    if (m.paid && !H.isAdmin(req) && req.headers['x-altidian-view'] !== '1') {
      return send(res, 403, 'This file is view-only. Open it from inside Altidian.', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    }
    // A file's id changes whenever the file is replaced, so free files can be kept by the phone for a long time.
    const tag = '"f-' + id + '"';
    if (!m.paid && req.headers['if-none-match'] === tag) return send(res, 304, undefined, { ETag: tag, 'Cache-Control': 'public, max-age=2592000' });
    const buf = await fileCache(id);
    if (!buf) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    if (buf.length > 1024 * 1024) console.log('[bandwidth] file ' + (m.fileName || id) + ' ' + (buf.length / 1048576).toFixed(1) + ' MB' + (m.paid ? ' (paid)' : ''));
    const meta = fileTypes[m.fileType] || { inline: false };
    const name = (m.fileName || 'file').replace(/[^\w.\- ]+/g, '_');
    send(res, 200, buf, {
      'Content-Type': m.fileType || 'application/octet-stream',
      'Content-Disposition': (meta.inline || m.paid ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(name),
      'Content-Security-Policy': 'sandbox',
      'Cache-Control': m.paid ? 'private, no-store' : 'public, max-age=2592000', // paid files must never sit in a shared cache
      ...(m.paid ? {} : { ETag: tag }),
    });
  });

  /* ---------- accounts ---------- */
  route('POST', '/api/register', { limit: ['register', 30, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const config = await D.loadConfig(store);
    if (!config.registrationOpen) throw new HttpError(403, 'Registration is closed right now. Please check back later.');
    const b = ctx.body;
    const username = H.str(b.username, 60).trim().replace(/\s+/g, ' ');
    const password = H.str(b.password, 100);
    const phrase = H.normPhrase(H.str(b.recoveryPhrase, 100));
    if (!username || !password) throw new HttpError(400, 'Username and password required.');
    if (!H.USERNAME_RE.test(username)) throw new HttpError(400, 'Username must be 3 to 24 characters: letters, numbers, spaces, dots, dashes or underscores.');
    if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
    if (phrase.length < 4 || phrase.length > 60) throw new HttpError(400, 'Recovery phrase must be 4 to 60 characters.');
    if (await findByName(username)) throw new HttpError(400, 'Username already taken.');
    const acad = await Ac.loadAcademics(store);
    const place = Ac.pickAcademic(b, acad);

    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id: H.newId(), username, sv: 0, facultyId: place.facultyId, departmentId: place.departmentId, level: place.level,
      password: await H.hashPassword(password),
      recovery: { salt, hash: await H.hashPhrase(phrase, salt) },
      createdAt: Date.now(), lastLoginAt: Date.now(),
    };
    await store.put('users', user);
    await claimGuest(b.deviceId, user);
    send(res, 200, { message: 'Welcome aboard! Your account is ready.', user: publicUser(user) }, await startSession(req, res, user));
  });

  route('POST', '/api/login', { limit: ['userlogin', 200, 15 * 60 * 1000] }, async (req, res, ctx) => {
    const b = ctx.body;
    const username = H.str(b.username, 60).trim();
    const password = H.str(b.password, 100);
    if (!username || !password) throw new HttpError(400, 'Username and password required.');
    const lockKey = username.toLowerCase(); // 5 wrong passwords in 15 minutes locks this account's login for a while
    if (H.tooManyFails('ulogin', lockKey, 5)) throw new HttpError(429, 'Too many wrong attempts on this account. Please wait 15 minutes, or reset your password with your recovery phrase.');
    const user = await findByName(username);
    const check = user ? await H.checkPassword(user.password, password) : { ok: false };
    if (!user || !check.ok) { H.noteFail('ulogin', lockKey, 15 * 60 * 1000); throw new HttpError(401, 'Invalid username or password.'); }
    H.clearFails('ulogin', lockKey);
    if (user.disabled) throw new HttpError(403, 'This account has been disabled. Please contact an Altidian admin.');
    if (check.legacy) user.password = await H.hashPassword(password); // upgrade an older password hash
    user.lastLoginAt = Date.now();
    await store.put('users', user);
    await claimGuest(b.deviceId, user);
    send(res, 200, { message: 'Welcome back, ' + user.username + '!', user: publicUser(user) }, await startSession(req, res, user));
  });

  // The student agrees to the Altidian rules (they are asked again when the rules change).
  route('POST', '/api/user/accept-rules', { limit: ['rules', 30, 60 * 60 * 1000] }, async (req, res) => {
    const user = await userOf(req); if (!user) throw new HttpError(401, 'Please log in.');
    user.rulesV = RULES_VERSION; user.rulesAt = Date.now(); await store.put('users', user);
    send(res, 200, { ok: true, user: publicUser(user) });
  });
  route('GET', '/api/user/devices', {}, async (req, res) => {
    const user = await userOf(req); if (!user) throw new HttpError(401, 'Please log in.');
    const cur = H.readSession(req, 'ew_user', 'user'); const max = Math.floor(Number((await D.loadConfig(store)).maxDevices)) || 0;
    send(res, 200, { max, devices: (user.devices || []).map((d) => ({ id: d.id, label: d.label || 'Device', at: d.at, here: !!cur && cur.did === d.id })).reverse() });
  });
  route('POST', '/api/user/devices/signout-others', { limit: ['devout', 20, 60 * 60 * 1000] }, async (req, res) => {
    const user = await userOf(req); if (!user) throw new HttpError(401, 'Please log in.');
    const cur = H.readSession(req, 'ew_user', 'user');
    user.devices = (user.devices || []).filter((d) => cur && cur.did === d.id); await store.put('users', user);
    send(res, 200, { ok: true });
  });

  route('POST', '/api/logout', {}, async (req, res) => {
    send(res, 200, { ok: true }, { 'Set-Cookie': [H.clearCookie('ew_user'), H.clearCookie('ew_staff')] });
  });

  route('GET', '/api/me', {}, async (req, res) => {
    const user = await userOf(req);
    if (user && Date.now() - (user.lastSeenAt || 0) > 20 * 60000) { user.lastSeenAt = Date.now(); store.put('users', user).catch(() => {}); }
    send(res, 200, { user: user ? publicUser(user) : null });
  });

  route('POST', '/api/user/reset-password', { limit: ['reset', 60, 15 * 60 * 1000] }, async (req, res, ctx) => {
    const b = ctx.body;
    const username = H.str(b.username, 60).trim();
    const phrase = H.str(b.recoveryPhrase, 100);
    const newPassword = H.str(b.newPassword, 100);
    if (!username || !phrase || !newPassword) throw new HttpError(400, 'Please fill in all fields.');
    if (newPassword.length < 6) throw new HttpError(400, 'New password must be at least 6 characters.');
    const BAD = 'Username or recovery phrase is incorrect.';
    const lockKey = username.toLowerCase(); // 5 wrong recovery phrases in 15 minutes locks resets for this account
    if (H.tooManyFails('ureset', lockKey, 5)) throw new HttpError(429, 'Too many wrong attempts. Please wait 15 minutes, or ask an Altidian admin to reset your password.');
    const user = await findByName(username);
    if (!user) { await H.hashPhrase(phrase, H.NO_SALT); H.noteFail('ureset', lockKey, 15 * 60 * 1000); throw new HttpError(401, BAD); }
    if (!user.recovery) throw new HttpError(403, 'This account has no recovery phrase yet. Please contact an Altidian admin.');
    const given = Buffer.from(await H.hashPhrase(phrase, user.recovery.salt), 'hex');
    const saved = Buffer.from(user.recovery.hash, 'hex');
    if (given.length !== saved.length || !crypto.timingSafeEqual(given, saved)) { H.noteFail('ureset', lockKey, 15 * 60 * 1000); throw new HttpError(401, BAD); }
    H.clearFails('ureset', lockKey);
    user.password = await H.hashPassword(newPassword);
    user.sv = (user.sv || 0) + 1; // signs the account out everywhere else
    await store.put('users', user);
    send(res, 200, { message: 'Password reset successfully! You can now log in.', username: user.username });
  });

  route('POST', '/api/user/update', { limit: ['update', 20, 15 * 60 * 1000] }, async (req, res, ctx) => {
    const user = await userOf(req);
    if (!user) throw new HttpError(401, 'Please log in first.');
    const b = ctx.body;
    const current = H.str(b.currentPassword, 100);
    if (!current) throw new HttpError(400, 'Enter your current password to make changes.');
    if (!(await H.checkPassword(user.password, current)).ok) throw new HttpError(401, 'Your current password is not correct.');

    const changes = [];
    const newUsername = H.str(b.newUsername, 60).trim().replace(/\s+/g, ' ');
    if (newUsername && newUsername !== user.username) {
      if (!H.USERNAME_RE.test(newUsername)) throw new HttpError(400, 'Username must be 3 to 24 characters: letters, numbers, spaces, dots, dashes or underscores.');
      const other = await findByName(newUsername);
      if (other && other.id !== user.id) throw new HttpError(400, 'That username is already taken.');
      user.username = newUsername; changes.push('username');
    }
    const newPassword = H.str(b.newPassword, 100);
    let reissue = false;
    if (newPassword) {
      if (newPassword.length < 6) throw new HttpError(400, 'New password must be at least 6 characters.');
      user.password = await H.hashPassword(newPassword);
      user.sv = (user.sv || 0) + 1; user.mustChange = false; reissue = true; changes.push('password');
    }
    const phrase = H.normPhrase(H.str(b.newRecoveryPhrase, 100));
    if (phrase) {
      if (phrase.length < 4 || phrase.length > 60) throw new HttpError(400, 'Recovery phrase must be 4 to 60 characters.');
      const salt = crypto.randomBytes(16).toString('hex');
      user.recovery = { salt, hash: await H.hashPhrase(phrase, salt) }; changes.push('recovery phrase');
    }
    if (b.departmentId || b.facultyId || b.level) {
      const place = Ac.pickAcademic(b, await Ac.loadAcademics(store));
      const placed = !!(user.departmentId && user.level);
      // A department only changes through a transfer, and a level only while the admin has the new-session window open.
      if (placed && place.departmentId !== user.departmentId) throw new HttpError(403, 'Your department changes only through a transfer. Use the Transfer section on your profile.');
      if (placed && place.level !== user.level && !D.levelWindowOpen(await D.loadConfig(store))) throw new HttpError(403, 'Level changes open when a new session begins. Your admin will announce it.');
      if (place.departmentId !== user.departmentId || place.level !== user.level) changes.push(placed ? 'level' : 'department and level');
      Object.assign(user, place);
    }
    if (!changes.length) throw new HttpError(400, 'There is nothing to change yet.');
    await store.put('users', user);
    send(res, 200, { message: 'Saved: ' + changes.join(', ') + '.', user: publicUser(user) }, reissue ? await startSession(req, res, user, null, { fresh: true }) : {});
  });

  /* ---------- profile ---------- */
  route('GET', '/api/profile', {}, async (req, res) => {
    const user = await userOf(req);
    if (!user) throw new HttpError(401, 'Please log in first.');
    const [quizzes, scores, users, courses] = await Promise.all([store.list('quizzes'), store.list('scores'), store.list('users'), store.list('courses')]);
    const board = D.buildBoard(new Map(users.map((u) => [u.id, u])), scores, new Set(quizzes.map((q) => q.id)));
    const rec = scores.find((s) => s.id === user.id) || null;
    const contributions = (await store.list('materials')).filter((m) => m.by === user.id && m.status === 'approved').length;
    const prof = D.buildProfile({ user, rec, quizzes, courses, board, now: Date.now(), contributions });
    // Keep points and badges as they are, but only list quizzes that belong to this student's department (or to everyone), plus any they have already taken.
    const mine = new Set(courses.filter((c) => !c.departmentIds || !c.departmentIds.length || c.departmentIds.includes(user.departmentId)).map((c) => c.code));
    const known = new Set(courses.map((c) => c.code));
    const rel = (code) => mine.has(code) || !known.has(code);
    prof.quizzes = prof.quizzes.filter((q) => rel(q.course) || q.attempts > 0);
    const keep = new Set(prof.quizzes.map((q) => q.course));
    prof.courses = prof.courses.filter((c) => keep.has(c.code));
    send(res, 200, prof);
  });

  /* ---------- profile picture ---------- */
  route('POST', '/api/user/avatar', { limit: ['avatar', 20, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const user = await userOf(req);
    if (!user) throw new HttpError(401, 'Please log in first.');
    const img = ctx.body.image || {};
    const type = String(img.type || '');
    if (!AVATAR_TYPES.includes(type)) throw new HttpError(400, 'Use a JPG, PNG or WebP picture.');
    const buf = Buffer.from(String(img.data || ''), 'base64');
    if (!buf.length) throw new HttpError(400, 'The picture is empty.');
    if (buf.length > MAX_AVATAR) throw new HttpError(400, 'That picture is too big. Pick a smaller one.');
    if (!looksLike(buf, type)) throw new HttpError(400, 'The picture could not be read.');
    const old = user.avatarId;
    user.avatarId = H.newId(); user.avatarType = type;
    await store.putFile(user.avatarId, buf);
    await store.put('users', user);
    if (old) await store.delFile(old);
    send(res, 200, { ok: true, user: publicUser(user) });
  });
  route('DELETE', '/api/user/avatar', {}, async (req, res) => {
    const user = await userOf(req);
    if (!user) throw new HttpError(401, 'Please log in first.');
    if (user.avatarId) { await store.delFile(user.avatarId); user.avatarId = ''; user.avatarType = ''; await store.put('users', user); }
    send(res, 200, { ok: true, user: publicUser(user) });
  });
  // Pictures are shown on the leaderboard, so they are public. Each upload gets a new random id.
  route('GET', '/avatars/:id', {}, async (req, res, ctx) => {
    const buf = H.okId(ctx.params[0]) ? await store.getFile(ctx.params[0]) : null;
    if (!buf) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    const type = buf[0] === 0x89 ? 'image/png' : buf[0] === 0x52 ? 'image/webp' : 'image/jpeg';
    send(res, 200, buf, { 'Content-Type': type, 'Content-Security-Policy': 'sandbox', 'Cache-Control': 'public, max-age=31536000, immutable' });
  });

  /* ---------- quiz results ---------- */
  route('POST', '/api/scores', { limit: ['scores', 150, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { deviceId, quizId, answers } = ctx.body;
    const user = await userOf(req);
    const config = await D.loadConfig(store);
    let id;
    if (user) id = user.id;
    else {
      if (config.requireLogin) throw new HttpError(401, 'Please log in to take quizzes.');
      if (!H.okDevice(deviceId)) throw new HttpError(400, 'Invalid request.');
      id = deviceId;
    }
    if (typeof quizId !== 'string') throw new HttpError(400, 'Invalid request.');
    const quiz = await store.get('quizzes', quizId);
    if (!quiz || quiz.hidden) throw new HttpError(404, 'That quiz is no longer available.');
    if (!D.hasAccess(user, quiz)) throw new HttpError(403, 'This quiz is locked. Unlock it to take it.');
    if (!Array.isArray(answers) || answers.length !== quiz.questions.length) throw new HttpError(400, 'Answers do not match the quiz.');

    let correct = 0;
    quiz.questions.forEach((q, i) => { if (answers[i] === q.a) correct++; });
    const total = quiz.questions.length;
    const rec = (await store.get('scores', id)) || { id, nick: '', best: {} };
    const quizzes = await store.list('quizzes');
    const snap = (r) => D.buildProfile({ user: { id }, rec: r, quizzes, courses: [], board: [], now: Date.now() });
    const before = user ? snap(JSON.parse(JSON.stringify(rec))) : null;

    const prev = rec.best[quizId]; const prevBest = prev ? { correct: prev.correct, total: prev.total } : null;
    const improved = !prev || correct > prev.correct;
    if (improved) rec.best[quizId] = { correct, total };
    rec.history = D.historyOf(rec).concat([{ q: quizId, c: correct, t: total, at: Date.now() }]).slice(-D.HISTORY_LIMIT);
    rec.updatedAt = Date.now();
    const wrong = []; quiz.questions.forEach((q, i) => { if (answers[i] !== q.a) wrong.push(i); });
    rec.missed = rec.missed || {};
    if (wrong.length) rec.missed[quizId] = wrong.map((i) => qHash(quiz.questions[i])); else delete rec.missed[quizId];
    if (user) Rv.afterQuiz(rec, quiz, answers, qHash);
    await store.put('scores', rec);
    stats.attempt(quiz, answers, correct, user);

    const after = snap(rec);
    const earned = user
      ? after.badges.filter((b) => b.earned && !before.badges.find((x) => x.id === b.id).earned).map((b) => b.name)
      : [];
    const recap = user ? { reviewTomorrow: wrong.length, weak: Rv.weak(rec, quizzes, user, 3).filter((w) => w.id !== quizId || wrong.length) } : null;
    send(res, 200, { correct, total, improved, prevBest, rankUp: !!(before && after.rank.title !== before.rank.title), points: after.points, rank: after.rank.title, newBadges: earned, missed: wrong, recap });
  });

  // Practising old mistakes: no points, but each one answered correctly leaves the student's mistakes list.
  route('POST', '/api/scores/practice', { limit: ['practice', 300, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { deviceId, quizId, answers } = ctx.body;
    const user = await userOf(req); const config = await D.loadConfig(store);
    let id;
    if (user) id = user.id; else { if (config.requireLogin) throw new HttpError(401, 'Please log in first.'); if (!H.okDevice(deviceId)) throw new HttpError(400, 'Invalid request.'); id = deviceId; }
    if (typeof quizId !== 'string' || !answers || typeof answers !== 'object') throw new HttpError(400, 'Invalid request.');
    const quiz = await store.get('quizzes', quizId);
    if (!quiz || quiz.hidden) throw new HttpError(404, 'That quiz is no longer available.');
    if (!D.hasAccess(user, quiz)) throw new HttpError(403, 'This quiz is locked. Unlock it to take it.');
    const rec = await store.get('scores', id);
    const left = new Set(((rec && rec.missed) || {})[quizId] || []);
    let fixed = 0; let tried = 0;
    Object.keys(answers).slice(0, quiz.questions.length).forEach((k) => {
      const i = Number(k); if (!Number.isInteger(i) || i < 0 || i >= quiz.questions.length) return;
      const h = qHash(quiz.questions[i]); if (!left.has(h)) return;
      tried++; if (answers[k] === quiz.questions[i].a) { left.delete(h); fixed++; }
    });
    if (rec) { rec.missed = rec.missed || {}; if (left.size) rec.missed[quizId] = [...left]; else delete rec.missed[quizId]; await store.put('scores', rec); }
    const idx = []; quiz.questions.forEach((q, i) => { if (left.has(qHash(q))) idx.push(i); });
    send(res, 200, { fixed, tried, left: idx });
  });


  /* ---------- spaced review: questions a student missed come back on a schedule ---------- */
  route('GET', '/api/review', {}, async (req, res) => {
    const user = await userOf(req); if (!user) throw new HttpError(401, 'Please log in first.');
    const rec = await store.get('scores', user.id); const quizzes = await store.list('quizzes'); const courses0 = await store.list('courses');
    if (!rec) return send(res, 200, { total: 0, later: 0, questions: [], weak: [] });
    const r = Rv.dueRound(rec, quizzes, qHash, user);
    if (r.changed) await store.put('scores', rec);
    send(res, 200, { total: r.total, later: r.later, weak: Rv.weak(rec, quizzes, user, 3).map((w) => { const q = quizzes.find((x) => x.id === w.id); return q ? { ...w, course: D.courseFor(q, user, courses0) } : w; }),
      questions: r.round.map((x) => ({ h: x.h, quizId: x.quiz.id, title: x.quiz.title, course: D.courseFor(x.quiz, user, courses0), q: x.x.q, o: x.x.o })) });
  });
  route('POST', '/api/review/answer', { limit: ['review', 120, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const user = await userOf(req); if (!user) throw new HttpError(401, 'Please log in first.');
    const rec = await store.get('scores', user.id); if (!rec) throw new HttpError(400, 'Nothing to review yet.');
    const quizzes = await store.list('quizzes');
    const results = Rv.grade(rec, quizzes, qHash, user, ctx.body && ctx.body.answers);
    if (!results.length) throw new HttpError(400, 'These questions are no longer waiting. Open Review again.');
    rec.updatedAt = Date.now(); await store.put('scores', rec);
    const after = Rv.summary(rec, quizzes, qHash, user);
    send(res, 200, { results, right: results.filter((x) => x.correct).length, due: after.due, later: after.later });
  });

  // Guests (only possible when the admin turns off "login required") choose a leaderboard name.
  route('POST', '/api/nick', { limit: ['nick', 20, 10 * 60 * 1000] }, async (req, res, ctx) => {
    if (await userOf(req)) throw new HttpError(400, 'Your leaderboard name is your username.');
    const nick = H.clean(ctx.body.nick, 24);
    if (!H.okDevice(ctx.body.deviceId) || !nick) throw new HttpError(400, 'A name is required.');
    const rec = (await store.get('scores', ctx.body.deviceId)) || { id: ctx.body.deviceId, nick: '', best: {} };
    rec.nick = nick; rec.updatedAt = Date.now();
    await store.put('scores', rec);
    send(res, 200, { ok: true, nick });
  });
};
