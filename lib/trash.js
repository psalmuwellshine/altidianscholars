'use strict';
/* The recycle bin. Deleted resources, quizzes, events and timetable entries wait here for 30 days and can be put back.
   Their uploaded file is kept too, and removed only when the bin is emptied for good. */
const H = require('./helpers');
const KEEP_DAYS = 30; const DAY = 86400000;
const PERM = { materials: 'content', quizzes: 'content', events: 'notices', timetable: 'notices' };
const NAME = { materials: 'Resource', quizzes: 'Quiz', events: 'Event', timetable: 'Timetable entry' };
const titleOf = (kind, d) => String((kind === 'timetable' ? (d.course ? d.course + ' ' : '') + (d.title || '') : kind === 'events' ? d.title : d.title) || '').trim().slice(0, 100) || NAME[kind];

module.exports = (store) => {
  async function keep(kind, doc, by) {
    const t = { id: H.newId(), kind, title: titleOf(kind, doc), doc, fileIds: [doc.fileId].filter(Boolean), at: Date.now(), by: String(by || 'Main admin').slice(0, 60) };
    await store.put('trash', t);
    await store.del(kind, doc.id);
    return t.id;
  }
  const visible = (t, who) => who.master || (who.perms || []).includes(PERM[t.kind]);
  async function list(who) {
    const now = Date.now();
    return (await store.list('trash')).filter((t) => PERM[t.kind] && visible(t, who)).sort((a, b) => b.at - a.at)
      .map((t) => ({ id: t.id, kind: t.kind, kindName: NAME[t.kind], title: t.title, by: t.by, at: t.at, daysLeft: Math.max(0, Math.ceil((t.at + KEEP_DAYS * DAY - now) / DAY)), paid: !!(t.doc && t.doc.paid) }));
  }
  async function restore(id, who) {
    const t = await store.get('trash', id);
    if (!t || !PERM[t.kind]) return { error: 'That item is no longer in the bin.', status: 404 };
    if (!visible(t, who)) return { error: 'You do not have permission to restore that.', status: 403 };
    await store.put(t.kind, t.doc); await store.del('trash', id);
    return { ok: true, kind: t.kind, title: t.title };
  }
  async function purge(t) { for (const f of t.fileIds || []) await store.delFile(f).catch(() => {}); await store.del('trash', t.id); }
  async function sweep() {
    const cutoff = Date.now() - KEEP_DAYS * DAY;
    for (const t of await store.list('trash')) if (t.at < cutoff) await purge(t);
  }
  return { keep, list, restore, purge, sweep, PERM, KEEP_DAYS };
};
