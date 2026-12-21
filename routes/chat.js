'use strict';
/* Chat room API for students (live, with Server-Sent Events) and for admins (moderation). */
const H = require('../lib/helpers');
const D = require('../lib/domain');
const Ac = require('../lib/academics');
const C = require('../lib/chat');
const { looksLike } = require('../lib/files');

const { HttpError, clean, newId, bool } = H;

module.exports = function registerChat({ route, store, send, userOf, push }) {
  const chat = C.createChat(store);

  const state = async () => {
    const [config, acad, customs, groups] = await Promise.all([D.loadConfig(store), Ac.loadAcademics(store), store.list('chatrooms'), store.list('groups')]);
    return { config, acad, customs: customs.sort((a, b) => String(a.name).localeCompare(String(b.name))), groups };
  };
  const usersMap = async () => new Map((await store.list('users')).map((u) => [u.id, u]));

  const isStaff = (u, req) => !!(u && u.staff && Array.isArray(u.staff.perms) && u.staff.perms.length && H.staffUnlocked(req, u)); // only after the admin code was entered in this browser
  const pubUser = (u) => ({ id: u.id, name: u.username, avatar: u.avatarId || '' });
  const blocked = (a, b) => (a.blocks || []).includes(b.id) || (b.blocks || []).includes(a.id);

  // Loads the signed-in student and checks they may use this room.
  async function gate(req, roomId) {
    const user = await userOf(req);
    if (!user) throw new HttpError(401, 'Please log in to chat.');
    const st = await state();
    if (!st.config.chatEnabled) throw new HttpError(403, 'Chat is switched off right now.');
    if (roomId === undefined) return { user, st };
    if (!C.ROOM_RE.test(String(roomId))) throw new HttpError(404, 'That room does not exist.');
    if (String(roomId).startsWith('dm-')) {
      if (st.config.dmEnabled === false) throw new HttpError(403, 'Personal messages are switched off right now.');
      const [a, b] = C.dmParts(roomId);
      if (a === b || (user.id !== a && user.id !== b)) throw new HttpError(403, 'You do not have access to that chat.');
      const other = await store.get('users', user.id === a ? b : a);
      if (!other) throw new HttpError(404, 'That student no longer exists.');
      const room = { id: roomId, name: other.username, kind: 'dm', desc: 'Personal chat', readOnly: false, other: pubUser(other) };
      return { user, st, room, other };
    }
    const room = C.roomsFor(user, st.acad, st.customs, st.groups).find((r) => r.id === roomId);
    if (!room) throw new HttpError(403, 'You do not have access to that room.');
    return { user, st, room };
  }
  // For personal chats: may this person post right now? Returns a reason when not.
  const dmBlock = (user, other) => {
    if ((user.blocks || []).includes(other.id)) return 'You blocked this student. Unblock to send messages.';
    if ((other.blocks || []).includes(user.id)) return 'You cannot message this student.';
    if (other.dmOff) return 'This student is not taking personal messages.';
    return '';
  };

  /* ---------- students ---------- */
  route('GET', '/api/chat/rooms', {}, async (req, res) => {
    const { user, st } = await gate(req);
    const users = await usersMap();
    const rooms = C.roomsFor(user, st.acad, st.customs, st.groups);
    const out = [];
    for (const r of rooms) {
      const msgs = await chat.read(r.id); const last = msgs[msgs.length - 1];
      out.push(Object.assign({}, r, { online: chat.online(r.id), last: last ? { name: C.clientMsg(last, users).name, text: last.text.slice(0, 90), at: last.at, uid: last.uid } : null }));
    }
    const dmEnabled = st.config.dmEnabled !== false;
    const dms = [];
    if (dmEnabled) {
      for (const d of await store.list('chat')) {
        if (!String(d.id).startsWith('dm-') || !C.ROOM_RE.test(d.id)) continue;
        const [a, b] = C.dmParts(d.id);
        if (a !== user.id && b !== user.id) continue;
        const other = users.get(a === user.id ? b : a); if (!other || !d.messages.length) continue;
        const last = d.messages[d.messages.length - 1];
        dms.push({ id: d.id, other: pubUser(other), online: chat.online(d.id) > 1, last: { text: last.text.slice(0, 90), at: last.at, mine: last.uid === user.id } });
      }
      dms.sort((x, y) => y.last.at - x.last.at);
    }
    send(res, 200, { rooms: out, dms, dmEnabled, dmOff: !!user.dmOff, muted: !!user.chatMuted, me: user.id });
  });

  // Search students by username to start a personal chat.
  route('GET', '/api/chat/find', { limit: ['chatfind', 60, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { user, st } = await gate(req);
    if (st.config.dmEnabled === false) throw new HttpError(403, 'Personal messages are switched off right now.');
    const q = clean(ctx.query.get('q'), 30).toLowerCase();
    if (q.length < 2) return send(res, 200, { users: [] });
    const found = (await store.list('users')).filter((u) => u.id !== user.id && String(u.username).toLowerCase().includes(q) && !(u.blocks || []).includes(user.id))
      .sort((a, b) => String(a.username).localeCompare(String(b.username))).slice(0, 8).map(pubUser);
    send(res, 200, { users: found });
  });
  route('GET', '/api/chat/user', {}, async (req, res, ctx) => {
    const { user, st } = await gate(req);
    if (st.config.dmEnabled === false) throw new HttpError(403, 'Personal messages are switched off right now.');
    const id = String(ctx.query.get('id') || '');
    const other = /^[a-f0-9]{16}$/.test(id) && id !== user.id ? await store.get('users', id) : null;
    if (!other) throw new HttpError(404, 'That student was not found.');
    send(res, 200, { room: C.dmId(user.id, other.id), other: pubUser(other) });
  });
  route('POST', '/api/chat/block', {}, async (req, res, ctx) => {
    const { user } = await gate(req);
    const id = String(ctx.body.uid || '');
    if (!/^[a-f0-9]{16}$/.test(id) || id === user.id) throw new HttpError(400, 'Not a valid student.');
    const set = new Set(user.blocks || []);
    if (bool(ctx.body.blocked)) set.add(id); else set.delete(id);
    user.blocks = [...set].slice(0, 200); await store.put('users', user);
    send(res, 200, { ok: true, blocked: set.has(id) });
  });
  route('POST', '/api/chat/dm-settings', {}, async (req, res, ctx) => {
    const { user } = await gate(req);
    user.dmOff = !bool(ctx.body.allow); await store.put('users', user);
    send(res, 200, { ok: true, dmOff: user.dmOff });
  });

  route('GET', '/api/chat/messages', { limit: ['chatread', 1500, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { user, room, other } = await gate(req, ctx.query.get('room'));
    const after = Number(ctx.query.get('after')) || 0;
    let msgs = await chat.read(room.id);
    msgs = after ? msgs.filter((m) => m.at > after).slice(0, 100) : msgs.slice(-80);
    const users = await usersMap();
    send(res, 200, {
      room, messages: msgs.map((m) => C.clientMsg(m, users)), online: chat.online(room.id),
      canPost: !user.chatMuted && (!room.readOnly || isStaff(user, req)) && !(other && dmBlock(user, other)), blockedMsg: other ? dmBlock(user, other) : '', staff: isStaff(user, req) && (room.kind === 'general' || room.kind === 'custom'), adminOnly: !!room.readOnly,
      iBlocked: !!(other && (user.blocks || []).includes(other.id)), muted: !!user.chatMuted, me: user.id,
    });
  });

  const pushTimes = new Map(); // sender>recipient -> last push time
  route('POST', '/api/chat/send', { limit: ['chatsend', 600, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { user, room, other } = await gate(req, ctx.body.room);
    if (user.chatMuted) throw new HttpError(403, 'An admin has muted you in chat.');
    // A staff member can choose to post as an admin in the General room and the admin-only rooms; everywhere else they are a student.
    const asAdmin = isStaff(user, req) && (room.kind === 'general' || room.kind === 'custom') && (bool(ctx.body.asAdmin) || room.readOnly);
    if (room.readOnly && !asAdmin) throw new HttpError(403, 'Only admins can post in this room.');
    if (other) { const why = dmBlock(user, other); if (why) throw new HttpError(403, why); }
    const text = chat.cleanText(ctx.body.text);
    if (!text) throw new HttpError(400, 'Type a message first.');
    chat.checkRate(user.id, text);
    const msg = { id: newId(), uid: user.id, text, at: Date.now() };
    if (asAdmin) { msg.admin = true; msg.name = user.username; }
    const replyTo = String(ctx.body.replyTo || '');
    if (replyTo) {
      const users = await usersMap();
      const orig = (await chat.read(room.id)).find((x) => x.id === replyTo);
      if (orig) msg.reply = { id: orig.id, uid: orig.uid, name: C.clientMsg(orig, users).name, text: String(orig.text).slice(0, 120) };
    }
    await chat.post(room.id, msg);
    const out = C.clientMsg(msg, new Map([[user.id, user]]));
    chat.broadcast(room.id, 'message', out);
    if (other && push && chat.online(room.id) < 2) {
      const key = user.id + '>' + other.id; const now = Date.now();
      if (now - (pushTimes.get(key) || 0) > 5 * 60 * 1000) {
        pushTimes.set(key, now);
        Promise.resolve(push.notify({ audience: { uid: other.id }, type: 'messages', title: user.username, body: text.slice(0, 100), url: '/#/chat/dm/' + user.id })).catch(() => {});
      }
    }
    send(res, 200, { ok: true, message: out });
  });

  // Share one quiz question into a room or a personal chat so classmates can talk about it.
  // The card carries the question and its options only; the answer is fetched separately (and checked for access) when someone asks.
  route('POST', '/api/chat/share-question', { limit: ['chatq', 60, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { user, room, other } = await gate(req, ctx.body.room);
    if (user.chatMuted) throw new HttpError(403, 'An admin has muted you in chat.');
    if (room.readOnly) throw new HttpError(403, 'Only admins can post in this room.');
    if (other) { const why = dmBlock(user, other); if (why) throw new HttpError(403, why); }
    const quiz = await store.get('quizzes', H.str(ctx.body.quizId, 40)); const qi = Number(ctx.body.qi);
    if (!quiz || quiz.hidden || !Number.isInteger(qi) || qi < 0 || qi >= (quiz.questions || []).length) throw new HttpError(404, 'That question was not found.');
    if (!D.hasAccess(user, quiz)) throw new HttpError(403, 'This quiz is locked.');
    const qq = quiz.questions[qi]; const note = chat.cleanText(ctx.body.note || '').slice(0, 300);
    const question = { quizId: quiz.id, qi, n: qi + 1, title: clean(quiz.title, 120), course: clean(quiz.course || '', 20), q: clean(qq.q, 600), o: (qq.o || []).slice(0, 6).map((x) => clean(x, 240)) };
    const text = ('Question from "' + question.title + '": ' + question.q).slice(0, 400) + (note ? '\n' + note : '');
    chat.checkRate(user.id, text);
    const msg = { id: newId(), uid: user.id, text, at: Date.now(), question };
    await chat.post(room.id, msg);
    const out = C.clientMsg(msg, new Map([[user.id, user]]));
    chat.broadcast(room.id, 'message', out);
    if (other && push && chat.online(room.id) < 2) {
      Promise.resolve(push.notify({ audience: { uid: other.id }, type: 'messages', title: user.username, body: 'Sent you a question: ' + question.q.slice(0, 80), url: '/#/chat/dm/' + user.id })).catch(() => {});
    }
    send(res, 200, { ok: true, message: out });
  });
  // The answer for a shared question, for a student who may open that quiz.
  route('GET', '/api/chat/question-answer', { limit: ['chatqa', 300, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const user = await userOf(req); if (!user) throw new HttpError(401, 'Please log in first.');
    const quiz = await store.get('quizzes', H.str(ctx.query.get('quiz') || '', 40)); const qi = Number(ctx.query.get('qi'));
    if (!quiz || quiz.hidden || !Number.isInteger(qi) || qi < 0 || qi >= (quiz.questions || []).length) throw new HttpError(404, 'That question was not found.');
    if (!D.hasAccess(user, quiz)) throw new HttpError(403, 'This quiz is locked. Unlock it to see the answer.');
    const qq = quiz.questions[qi];
    send(res, 200, { ok: true, answer: qq.o[qq.a], index: qq.a, why: qq.e || '' });
  });

  // One reaction per student per message; tapping the same emoji again removes it.
  route('POST', '/api/chat/react', { limit: ['chatreact', 400, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { user, room, other } = await gate(req, ctx.body.room);
    if (other && dmBlock(user, other)) throw new HttpError(403, 'You cannot react in this chat.');
    const id = String(ctx.body.id || ''); const emoji = String(ctx.body.emoji || '');
    if (!C.REACTIONS.includes(emoji)) throw new HttpError(400, 'That reaction is not available.');
    const reactions = await chat.mutate(room.id, (doc) => {
      const m = doc.messages.find((x) => x.id === id); if (!m) return null;
      const r = m.reactions || {}; const had = (r[emoji] || []).includes(user.id);
      for (const k of Object.keys(r)) { r[k] = r[k].filter((u) => u !== user.id); if (!r[k].length) delete r[k]; }
      if (!had) { r[emoji] = (r[emoji] || []).concat(user.id); }
      if (Object.keys(r).length) m.reactions = r; else delete m.reactions;
      return m.reactions || {};
    });
    if (reactions === null) throw new HttpError(404, 'That message is not available.');
    chat.broadcast(room.id, 'reaction', { id, reactions });
    send(res, 200, { ok: true, reactions });
  });

  // A pin is a copy of the first words of a message (or "Photo"), so it still reads fine if the chat scrolls on.
  const unpinGone = async (groupId, mid) => {
    const g = await store.get('groups', groupId); if (!g || !(g.pins || []).some((p) => p.mid === mid)) return;
    g.pins = g.pins.filter((p) => p.mid !== mid); await store.put('groups', g); chat.broadcast('grp-' + g.id, 'pins', { pins: g.pins });
  };
  route('POST', '/api/chat/pin', { limit: ['chatpin', 60, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { user, room } = await gate(req, ctx.body.room);
    if (room.kind !== 'group') throw new HttpError(400, 'Messages can be pinned in study groups.');
    if (!room.mod) throw new HttpError(403, 'Only the group owner and co-moderators can pin messages.');
    const g = await store.get('groups', room.groupId); if (!g) throw new HttpError(404, 'Group not found.');
    const mid = String(ctx.body.id || ''); g.pins = g.pins || [];
    if (bool(ctx.body.on)) {
      const m = (await chat.read(room.id)).find((x) => x.id === mid); if (!m) throw new HttpError(404, 'That message is gone.');
      g.pins = g.pins.filter((p) => p.mid !== mid);
      g.pins.push({ mid, name: C.clientMsg(m, await usersMap()).name || '', text: m.img && !m.text ? 'Photo' : String(m.text || '').replace(/\s+/g, ' ').slice(0, 140), photo: !!m.img, by: user.username, at: Date.now() });
      if (g.pins.length > 3) g.pins = g.pins.slice(-3); // three pins at most, like WhatsApp: the oldest drops off
    } else g.pins = g.pins.filter((p) => p.mid !== mid);
    await store.put('groups', g); chat.broadcast(room.id, 'pins', { pins: g.pins });
    send(res, 200, { ok: true, pins: g.pins });
  });
  route('POST', '/api/chat/delete', {}, async (req, res, ctx) => {
    const { user, room } = await gate(req, ctx.body.room);
    const id = String(ctx.body.id || '');
    let imgId = '';
    const removed = await chat.mutate(room.id, (doc) => {
      const m = doc.messages.find((x) => x.id === id);
      if (!m || (m.uid !== user.id && !(room.kind === 'group' && room.mod))) return false; // the owner and co-moderators of a study group can remove others' messages
      if (m.img) imgId = m.img.id;
      doc.messages = doc.messages.filter((x) => x.id !== id); return true;
    });
    if (!removed) throw new HttpError(404, 'You can only delete your own messages.');
    if (imgId) { await store.delFile(imgId).catch(() => {}); await store.del('chatimg', imgId); }
    if (room.kind === 'group') await unpinGone(room.groupId, id);
    chat.broadcast(room.id, 'delete', { id });
    send(res, 200, { ok: true });
  });

  route('POST', '/api/chat/report', { limit: ['chatreport', 60, 60 * 60 * 1000] }, async (req, res, ctx) => {
    const { user, room } = await gate(req, ctx.body.room);
    const id = String(ctx.body.id || '');
    const done = await chat.mutate(room.id, (doc) => {
      const m = doc.messages.find((x) => x.id === id);
      if (!m || m.uid === user.id || m.admin) return false;
      m.reports = m.reports || []; if (!m.reports.includes(user.id)) m.reports.push(user.id); return true;
    });
    if (!done) throw new HttpError(404, 'That message is not available.');
    send(res, 200, { ok: true });
  });

  // Live updates: the browser keeps this connection open and we push new messages down it.
  route('GET', '/api/chat/stream', {}, async (req, res, ctx) => {
    const { user, room } = await gate(req, ctx.query.get('room'));
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff',
    });
    res.write('retry: 3000\n\n');
    const leave = chat.subscribe(room.id, res, user.id);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) { /* closed */ } }, 25000);
    req.on('close', () => { clearInterval(beat); leave(); });
  });

  /* ---------- study group chat: pictures ---------- */
  const IMG_DAYS = 30; const IMG_PER_ROOM = 150; const MAX_IMG = 450 * 1024;
  async function dropImages(room) {
    for (const d of await store.list('chatimg')) if (d.room === room) { await store.delFile(d.id).catch(() => {}); await store.del('chatimg', d.id); }
  }

  // Pictures in study rooms: the phone shrinks the photo first; the server keeps them for 30 days.
  route('POST', '/api/chat/image', { limit: ['chatimg', 30, 10 * 60 * 1000] }, async (req, res, ctx) => {
    const { user, room } = await gate(req, ctx.body.room);
    if (room.kind !== 'group') throw new HttpError(403, 'Pictures can be sent in study rooms.');
    if (user.chatMuted) throw new HttpError(403, 'An admin has muted you in chat.');
    const type = String(ctx.body.type || '');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new HttpError(400, 'Send a JPEG, PNG or WebP picture.');
    const buf = Buffer.from(String(ctx.body.data || ''), 'base64');
    if (!buf.length) throw new HttpError(400, 'The picture is empty.');
    if (buf.length > MAX_IMG) throw new HttpError(400, 'That picture is too big. It should be under ' + Math.round(MAX_IMG / 1024) + ' KB after shrinking.');
    if (!looksLike(buf, type)) throw new HttpError(400, 'That file is not a real picture.');
    const live = (await store.list('chatimg')).filter((d) => d.room === room.id);
    if (live.length >= IMG_PER_ROOM) throw new HttpError(400, 'This room has reached its picture limit. Pictures are removed after ' + IMG_DAYS + ' days.');
    const caption = chat.cleanText(ctx.body.caption || '').slice(0, 200);
    chat.checkRate(user.id, ''); // pictures are held back by the speed limits only, so several in a row are fine
    const id = newId();
    await store.putFile(id, buf);
    await store.put('chatimg', { id, room: room.id, uid: user.id, at: Date.now(), type });
    const msg = { id: newId(), uid: user.id, text: caption, at: Date.now(), img: { id } };
    await chat.post(room.id, msg);
    const out = C.clientMsg(msg, new Map([[user.id, user]]));
    chat.broadcast(room.id, 'message', out);
    send(res, 200, { ok: true, message: out });
  });
  route('GET', '/chat-img/:id', {}, async (req, res, ctx) => {
    const d = await store.get('chatimg', ctx.params[0]);
    if (!d) throw new HttpError(404, 'This picture has expired.');
    await gate(req, d.room); // only members of that room may see it
    const buf = await store.getFile(d.id);
    if (!buf) throw new HttpError(404, 'This picture has expired.');
    send(res, 200, buf, { 'Content-Type': d.type, 'Cache-Control': 'private, max-age=604800', 'Content-Security-Policy': 'sandbox', 'X-Content-Type-Options': 'nosniff' });
  });
  // Pictures older than 30 days are removed to keep the database small.
  async function sweepImages() {
    try {
      const cutoff = Date.now() - IMG_DAYS * 86400000;
      for (const d of await store.list('chatimg')) if (d.at < cutoff) { await store.delFile(d.id).catch(() => {}); await store.del('chatimg', d.id); }
    } catch (e) { /* try again next time */ }
  }
  setInterval(sweepImages, 6 * 3600000).unref(); setTimeout(sweepImages, 60000).unref();

  /* ---------- admins ---------- */
  const A = { admin: true };
  const adminName = (st) => st.config.siteName + ' admin';

  route('GET', '/api/admin/chat/rooms', { admin: 'moderation' }, async (req, res) => {
    const st = await state();
    const out = [];
    for (const r of C.allRooms(st.acad, st.customs)) {
      const msgs = await chat.read(r.id);
      out.push(Object.assign({}, r, { count: msgs.length, reported: msgs.filter((m) => (m.reports || []).length).length, online: chat.online(r.id), lastAt: msgs.length ? msgs[msgs.length - 1].at : 0 }));
    }
    const rep = await dmReports();
    const grp = await grpReports();
    out.push({ id: 'grp-reports', name: 'Reported in study rooms', desc: 'Study rooms are private. Only reported messages are shown here', kind: 'dmreports', readOnly: true, count: grp.length, reported: grp.length, online: 0, lastAt: grp.length ? grp[grp.length - 1].at : 0 });
    out.push({ id: 'dm-reports', name: 'Reported personal messages', desc: 'Only reported messages are shown here', kind: 'dmreports', readOnly: true, count: rep.length, reported: rep.length, online: 0, lastAt: rep.length ? rep[rep.length - 1].at : 0 });
    send(res, 200, { rooms: out, muted: (await store.list('users')).filter((u) => u.chatMuted).map((u) => ({ id: u.id, username: u.username })) });
  });
  // Personal chats are private. Admins only see messages that a student reported.
  async function dmReports() {
    const users = await usersMap(); const out = [];
    for (const d of await store.list('chat')) {
      if (!String(d.id).startsWith('dm-')) continue;
      for (const m of d.messages) if ((m.reports || []).length) out.push(Object.assign(C.clientMsg(m, users, true), { room: d.id }));
    }
    return out.sort((a, b) => a.at - b.at);
  }
  async function grpReports() {
    const users = await usersMap(); const out = [];
    for (const d of await store.list('chat')) {
      if (!String(d.id).startsWith('grp-')) continue;
      for (const m of d.messages) if ((m.reports || []).length) out.push(Object.assign(C.clientMsg(m, users, true), { room: d.id }));
    }
    return out.sort((a, b) => a.at - b.at);
  }
  const adminRoom = async (id) => {
    if ((String(id).startsWith('dm-') || String(id).startsWith('grp-')) && C.ROOM_RE.test(String(id))) return { room: { id }, st: await state() };
    if (!C.ROOM_RE.test(String(id))) throw new HttpError(404, 'That room does not exist.');
    const st = await state();
    const room = C.allRooms(st.acad, st.customs).find((r) => r.id === id);
    if (!room) throw new HttpError(404, 'That room does not exist.');
    return { room, st };
  };
  route('GET', '/api/admin/chat/messages', { admin: 'moderation' }, async (req, res, ctx) => {
    if (ctx.query.get('room') === 'grp-reports') {
      return send(res, 200, { room: { id: 'grp-reports', name: 'Reported in study rooms', kind: 'dmreports', readOnly: true }, messages: (await grpReports()).slice(-150), online: 0 });
    }
    if (ctx.query.get('room') === 'dm-reports') {
      return send(res, 200, { room: { id: 'dm-reports', name: 'Reported personal messages', kind: 'dmreports', readOnly: true }, messages: (await dmReports()).slice(-150), online: 0 });
    }
    const { room } = await adminRoom(ctx.query.get('room'));
    const users = await usersMap();
    send(res, 200, { room, messages: (await chat.read(room.id)).slice(-150).map((m) => C.clientMsg(m, users, true)), online: chat.online(room.id) });
  });
  route('POST', '/api/admin/chat/send', { admin: 'moderation' }, async (req, res, ctx) => {
    const { room, st } = await adminRoom(ctx.body.room);
    if (room.id.startsWith('dm-') || room.id.startsWith('grp-')) throw new HttpError(403, 'Admins cannot post in personal chats or study rooms.');
    const text = chat.cleanText(ctx.body.text);
    if (!text) throw new HttpError(400, 'Type a message first.');
    const msg = await chat.post(room.id, { id: newId(), uid: req.staffUser ? req.staffUser.id : 'admin', admin: true, name: req.staffUser ? req.staffUser.username : adminName(st), text, at: Date.now() });
    const out = C.clientMsg(msg, null); chat.broadcast(room.id, 'message', out);
    send(res, 200, { ok: true });
  });
  route('POST', '/api/admin/chat/delete', { admin: 'moderation' }, async (req, res, ctx) => {
    const { room } = await adminRoom(ctx.body.room); const id = String(ctx.body.id || '');
    let imgId = '';
    await chat.mutate(room.id, (doc) => { const m = doc.messages.find((x) => x.id === id); if (m && m.img) imgId = m.img.id; doc.messages = doc.messages.filter((x) => x.id !== id); });
    if (imgId) { await store.delFile(imgId).catch(() => {}); await store.del('chatimg', imgId); }
    chat.broadcast(room.id, 'delete', { id });
    send(res, 200, { ok: true });
  });
  route('POST', '/api/admin/chat/dismiss', { admin: 'moderation' }, async (req, res, ctx) => {
    const { room } = await adminRoom(ctx.body.room); const id = String(ctx.body.id || '');
    await chat.mutate(room.id, (doc) => { const m = doc.messages.find((x) => x.id === id); if (m) m.reports = []; });
    send(res, 200, { ok: true });
  });
  route('POST', '/api/admin/chat/clear', A, async (req, res, ctx) => {
    const { room } = await adminRoom(ctx.body.room);
    if (ctx.body.confirm !== 'CLEAR') throw new HttpError(400, 'Type CLEAR to confirm.');
    await chat.mutate(room.id, (doc) => { doc.messages = []; });
    chat.broadcast(room.id, 'clear', {});
    send(res, 200, { ok: true });
  });
  route('POST', '/api/admin/users/:id/mute', { admin: 'moderation' }, async (req, res, ctx) => {
    const user = await store.get('users', ctx.params[0]);
    if (!user) throw new HttpError(404, 'Student not found.');
    user.chatMuted = bool(ctx.body.muted); await store.put('users', user);
    send(res, 200, { ok: true, muted: user.chatMuted });
  });

  /* extra rooms the admin creates (for example an announcements room that only admins can post in) */
  const readCustom = (b) => {
    const name = clean(b.name, 40);
    if (!name) throw new HttpError(400, 'Give the room a name.');
    return { name, description: clean(b.description, 90), readOnly: bool(b.readOnly) };
  };
  route('POST', '/api/admin/chat/custom', A, async (req, res, ctx) => {
    const doc = Object.assign({ id: newId() }, readCustom(ctx.body));
    if ((await store.list('chatrooms')).length >= 30) throw new HttpError(400, 'You can have up to 30 extra rooms.');
    await store.put('chatrooms', doc);
    send(res, 200, { ok: true, id: doc.id });
  });
  route('PUT', '/api/admin/chat/custom/:id', A, async (req, res, ctx) => {
    const cur = await store.get('chatrooms', ctx.params[0]);
    if (!cur) throw new HttpError(404, 'Room not found.');
    await store.put('chatrooms', Object.assign({ id: cur.id }, readCustom(ctx.body)));
    send(res, 200, { ok: true });
  });
  route('DELETE', '/api/admin/chat/custom/:id', A, async (req, res, ctx) => {
    const id = ctx.params[0];
    if (!(await store.get('chatrooms', id))) return send(res, 200, { ok: true });
    await store.del('chatrooms', id); await store.del('chat', 'custom-' + id);
    chat.broadcast('custom-' + id, 'clear', {});
    send(res, 200, { ok: true });
  });
};
