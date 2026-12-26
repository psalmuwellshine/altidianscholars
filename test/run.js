'use strict';
/* Altidian basic checks. Run with:  npm test
   It starts the real server on a spare port with a throw-away data folder, then checks the things that must never break:
   sign-in, quizzes and scores, the admin lock, the Christmas switch and the reminder rules. Nothing here touches your real data. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = 'http://127.0.0.1:' + PORT;
const ADMIN = 'test-admin-pass-123';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'altidian-test-'));
let server;

// A tiny browser: keeps cookies per "person".
function person() {
  const jar = new Map();
  async function call(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    for (const c of (r.headers.getSetCookie ? r.headers.getSetCookie() : [])) { const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v) jar.set(kv.slice(0, i), v); else jar.delete(kv.slice(0, i)); }
    let json = null; try { json = await r.json(); } catch (e) { /* not JSON */ }
    return { status: r.status, json };
  }
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b || {}), del: (u) => call('DELETE', u) };
}

test.before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, { PORT: String(PORT), DATA_DIR: dataDir, ADMIN_PASSWORD: ADMIN, SESSION_SECRET: 'test-secret-test-secret-test-secret-1234', NO_CANONICAL_REDIRECT: '1', NO_REMINDERS: '1', PUSH_DRY_RUN: '1', MONGODB_URI: '' }),
    stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/xmas'); if (r.ok) return; } catch (e) { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
  throw new Error('The server did not start.');
});
test.after(() => { if (server) server.kill(); try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ } });

const admin = person(); const student = person();
let deptId; let facId; let quizId;

test('the Christmas switch is public and defaults on', async () => {
  const r = await person().get('/api/xmas'); assert.equal(r.status, 200); assert.equal(r.json.on, true);
});

test('admin pages are locked without the password', async () => {
  const anon = person();
  assert.ok([401, 403].includes((await anon.get('/api/admin/config')).status));
  assert.equal((await anon.post('/api/admin/login', { password: 'wrong-password' })).status, 401);
  assert.equal((await admin.post('/api/admin/login', { password: ADMIN })).status, 200);
  assert.equal((await admin.get('/api/admin/config')).status, 200);
});

test('admin can switch the Christmas theme and review reminders off and on', async () => {
  const cfg = (await admin.get('/api/admin/config')).json;
  assert.equal((await admin.put('/api/admin/config', Object.assign({}, cfg, { xmas: false, habitOn: false }))).status, 200);
  assert.equal((await person().get('/api/xmas')).json.on, false);
  assert.equal((await admin.get('/api/admin/config')).json.habitOn, false);
  assert.equal((await admin.put('/api/admin/config', Object.assign({}, cfg, { xmas: true, habitOn: true }))).status, 200);
  assert.equal((await person().get('/api/xmas')).json.on, true);
});

test('a student can register, log in and sees their own state', async () => {
  const st = (await student.get('/api/state')).json;
  const acad = st.academics || st;
  facId = (acad.faculties || [])[0] && acad.faculties[0].id; deptId = (acad.departments || [])[0] && acad.departments[0].id;
  assert.ok(facId && deptId, 'the site ships with a faculty and a department');
  const reg = await student.post('/api/register', { username: 'Ebiere Ofoni', password: 'secret123', recoveryPhrase: 'mango river', facultyId: facId, departmentId: deptId, level: 200 });
  assert.equal(reg.status, 200, JSON.stringify(reg.json));
  assert.equal((await person().post('/api/register', { username: 'ebiere ofoni', password: 'secret123', recoveryPhrase: 'mango river', facultyId: facId, departmentId: deptId, level: 200 })).status, 400, 'a taken name is refused');
  const again = person(); assert.equal((await again.post('/api/login', { username: 'Ebiere Ofoni', password: 'secret123' })).status, 200);
  assert.notEqual((await person().post('/api/login', { username: 'Ebiere Ofoni', password: 'wrong-one' })).status, 200);
});

test('a quiz can be created, taken and scored; the best score is kept', async () => {
  assert.equal((await admin.post('/api/admin/courses', { code: 'TST201', name: 'Test course', level: 200, departmentIds: [deptId] })).status, 200);
  const made = await admin.post('/api/admin/quizzes', { title: 'Test quiz', courses: ['TST201'], course: 'TST201', questions: [
    { q: 'Two plus two?', o: ['3', '4', '5', '6'], a: 1 }, { q: 'Capital of Bayelsa?', o: ['Yenagoa', 'Warri', 'Asaba', 'Uyo'], a: 0 }], notify: false });
  assert.equal(made.status, 200, JSON.stringify(made.json)); quizId = made.json.id;
  const first = await student.post('/api/scores', { quizId, answers: [1, 1] });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const second = await student.post('/api/scores', { quizId, answers: [1, 0] });
  assert.equal(second.status, 200);
  const me = (await student.get('/api/state')).json.me;
  assert.equal(me.best[quizId].correct, 2, 'the better of the two attempts is kept');
});

test('a hidden quiz cannot be taken', async () => {
  const q = (await admin.post('/api/admin/quizzes', { title: 'Hidden quiz', courses: ['TST201'], course: 'TST201', hidden: true, notify: false, questions: [{ q: 'x?', o: ['a', 'b', 'c', 'd'], a: 0 }] })).json;
  const r = await student.post('/api/scores', { quizId: q.id, answers: [0] });
  assert.equal(r.status, 404);
});

test('an incomplete quiz is refused', async () => {
  const r = await admin.post('/api/admin/quizzes', { title: 'Broken', courses: ['TST201'], course: 'TST201', questions: [{ q: 'No options', o: ['a'], a: 0 }] });
  assert.equal(r.status, 400);
});

/* ----- rules that do not need the server ----- */
const D = require('../lib/domain');
const Habit = require('../lib/habit');
const DAY = 86400000;

test('streak counting: today and yesterday count, a gap resets', () => {
  const now = Date.now();
  assert.equal(D.streaks([{ at: now }, { at: now - DAY }, { at: now - 2 * DAY }], now).current, 3);
  assert.equal(D.streaks([{ at: now - DAY }, { at: now - 2 * DAY }], now).current, 2);
  assert.equal(D.streaks([{ at: now - 3 * DAY }], now).current, 0);
});

test('streak reminder: only for a streak of 2+ days that is not done today', () => {
  const now = Date.now(); const u = { id: 'u', username: 'Tari Ebimo' };
  const rec = (days) => ({ history: days.map((d) => ({ at: now - d * DAY, q: 'a', c: 1, t: 2 })) });
  assert.match(Habit.messageFor('streak', u, rec([1, 2, 3]), [], now).title, /3-day streak/);
  assert.equal(Habit.messageFor('streak', u, rec([0, 1, 2]), [], now), null, 'already studied today');
  assert.equal(Habit.messageFor('streak', u, rec([1]), [], now), null, 'a 1-day streak is not worth a buzz');
  assert.equal(Habit.messageFor('streak', u, { history: [], qotd: {} }, [], now), null);
});

test('review reminder: silent below 3 due questions', () => {
  assert.equal(Habit.messageFor('rev', { id: 'u', username: 'Tari' }, { srs: {} }, [], Date.now()), null);
});
