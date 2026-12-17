'use strict';
/* Lumi chat history: each student's recent chats, kept on the server so a new chat, a new phone or cleared browser data
   does not lose them. One record per student (its id is the student's id), holding their last few chats.
   Private to the student: never shown in the admin panel and never part of an admin backup.
   Kept small on purpose: the last 15 chats, 30 turns each, and anything older than 60 days is dropped. */
const KEEP_CHATS = 15; const KEEP_TURNS = 30; const KEEP_DAYS = 60; const MAX_BYTES = 300000;
const ID = /^[a-z0-9]{8,24}$/;
const cut = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const keep = (s, n) => String(s == null ? '' : s).replace(/\r/g, '').trim().slice(0, n); // answers keep their line breaks

async function doc(store, uid) { return (await store.get('aichats', uid)) || { id: uid, chats: [] }; }
function tidy(d) {
  const old = Date.now() - KEEP_DAYS * 86400000;
  d.chats = d.chats.filter((c) => c && c.at >= old).sort((a, b) => b.at - a.at).slice(0, KEEP_CHATS);
  while (d.chats.length > 1 && JSON.stringify(d.chats).length > MAX_BYTES) d.chats.pop();
  return d;
}
const brief = (c) => ({ id: c.id, title: c.title, kind: c.kind, mode: c.mode, file: c.file || '', at: c.at, n: c.turns.length });

// Adds one question and answer to a chat (creating the chat the first time). Never throws: history must not break an answer.
async function add(store, uid, t) {
  try {
    if (!ID.test(String(t.id || ''))) return;
    const d = await doc(store, uid); let c = d.chats.find((x) => x.id === t.id); const now = Date.now();
    if (!c) { c = { id: t.id, kind: t.kind === 'note' ? 'note' : 'tutor', mode: ['teach', 'ask', 'call'].includes(t.mode) ? t.mode : 'ask', file: cut(t.file, 40), title: cut(t.title, 70) || 'Chat', at: now, turns: [] }; d.chats.push(c); }
    c.turns.push({ q: cut(t.q, 600), a: keep(t.a, 2000), m: ['teach', 'ask', 'call'].includes(t.mode) ? t.mode : 'ask', t: now });
    if (c.turns.length > KEEP_TURNS) c.turns = c.turns.slice(-KEEP_TURNS);
    c.at = now; await store.put('aichats', tidy(d));
  } catch (e) { console.error('Could not save a Lumi chat:', e.message); }
}
async function list(store, uid, file) {
  const d = tidy(await doc(store, uid));
  return d.chats.filter((c) => !file || c.file === file).map(brief);
}
async function get(store, uid, id) {
  const d = await doc(store, uid); const c = d.chats.find((x) => x.id === id); if (!c) return null;
  return Object.assign(brief(c), { turns: c.turns });
}
async function remove(store, uid, id) { const d = await doc(store, uid); d.chats = d.chats.filter((c) => c.id !== id); await store.put('aichats', d); }
async function clear(store, uid) { await store.del('aichats', uid); }

module.exports = { ID, add, list, get, remove, clear, KEEP_CHATS, KEEP_TURNS, KEEP_DAYS };
