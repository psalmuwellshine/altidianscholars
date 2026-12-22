'use strict';
/* What each bulk action does, written as the single-item request it stands for. The server runs the real route for every
   chosen item, so every permission rule and log entry is exactly the same as when an admin does it one at a time. */
const A = '/api/admin';
const put = (col, extra) => (id, d, v) => ['PUT', `${A}/${col}/${id}`, Object.assign({}, d, typeof extra === 'function' ? extra(v) : extra)];
const del = (path) => (id) => ['DELETE', `${A}/${path}/${id}`, {}];
const MAP = {
  students: { collection: 'users', ops: {
    disable: (id) => ['POST', `${A}/users/${id}/disable`, { disabled: true }], enable: (id) => ['POST', `${A}/users/${id}/disable`, { disabled: false }],
    mute: (id) => ['POST', `${A}/users/${id}/mute`, { muted: true }], unmute: (id) => ['POST', `${A}/users/${id}/mute`, { muted: false }],
    delete: del('users') } },
  materials: { collection: 'materials', ops: {
    delete: del('materials'), hide: put('materials', { hidden: true }), show: put('materials', { hidden: false }),
    course: put('materials', (v) => ({ course: String(v || '').toUpperCase(), scope: 'course' })),
    paid: put('materials', (v) => ({ paid: true, price: v })), free: put('materials', { paid: false }) } },
  quizzes: { collection: 'quizzes', ops: {
    delete: del('quizzes'), hide: put('quizzes', { hidden: true }), show: put('quizzes', { hidden: false }),
    course: put('quizzes', (v) => ({ course: String(v || '').toUpperCase() })),
    paid: put('quizzes', (v) => ({ paid: true, price: v })), free: put('quizzes', { paid: false }) } },
  events: { collection: 'events', ops: { delete: del('events') } },
  timetable: { collection: 'timetable', ops: { delete: del('timetable') } },
  reports: { collection: 'reports', ops: { delete: del('reports') } },
  board: { collection: 'scores', ops: { delete: del('board') } },
  schedule: { collection: 'scheduled', ops: { delete: del('schedule') } },
};
const MAX = 200;
module.exports = { MAP, MAX };
