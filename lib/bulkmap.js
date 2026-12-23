'use strict';
/* What each bulk action does, written as the single-item request it stands for. The server runs the real route for every
   chosen item, so every permission rule and log entry is exactly the same as when an admin does it one at a time. */
const A = '/api/admin';
const put = (col, extra) => (id, d, v) => ['PUT', `${A}/${col}/${id}`, Object.assign({}, d, typeof extra === 'function' ? extra(v) : extra)];
const del = (path) => (id) => ['DELETE', `${A}/${path}/${id}`, {}];
const { codesOf } = require('./domain');
// Set / add / remove course codes. v = { mode: 'set' | 'add' | 'remove', codes: [...] } (a plain code string means "set to just this one").
const setCourses = (col, extra) => (id, d, v) => {
  const v2 = typeof v === 'string' ? { mode: 'set', codes: [v] } : (v || {}); const codes = (Array.isArray(v2.codes) ? v2.codes : []).map((c) => String(c).toUpperCase());
  const cur = codesOf(d);
  const next = v2.mode === 'add' ? [...new Set([...cur, ...codes])] : v2.mode === 'remove' ? cur.filter((c) => !codes.includes(c)) : codes;
  return ['PUT', `${A}/${col}/${id}`, Object.assign({}, d, extra || {}, { courses: next })];
};
const MAP = {
  students: { collection: 'users', ops: {
    disable: (id) => ['POST', `${A}/users/${id}/disable`, { disabled: true }], enable: (id) => ['POST', `${A}/users/${id}/disable`, { disabled: false }],
    mute: (id) => ['POST', `${A}/users/${id}/mute`, { muted: true }], unmute: (id) => ['POST', `${A}/users/${id}/mute`, { muted: false }],
    delete: del('users') } },
  materials: { collection: 'materials', ops: {
    delete: del('materials'), hide: put('materials', { hidden: true }), show: put('materials', { hidden: false }),
    courses: setCourses('materials', { scope: 'course' }), course: setCourses('materials', { scope: 'course' }),
    paid: put('materials', (v) => ({ paid: true, price: v })), free: put('materials', { paid: false }) } },
  quizzes: { collection: 'quizzes', ops: {
    delete: del('quizzes'), hide: put('quizzes', { hidden: true }), show: put('quizzes', { hidden: false }),
    courses: setCourses('quizzes'), course: setCourses('quizzes'),
    paid: put('quizzes', (v) => ({ paid: true, price: v })), free: put('quizzes', { paid: false }) } },
  events: { collection: 'events', ops: { delete: del('events') } },
  timetable: { collection: 'timetable', ops: { delete: del('timetable') } },
  reports: { collection: 'reports', ops: { delete: del('reports') } },
  board: { collection: 'scores', ops: { delete: del('board') } },
  schedule: { collection: 'scheduled', ops: { delete: del('schedule') } },
};
const MAX = 200;
module.exports = { MAP, MAX };
