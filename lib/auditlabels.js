// Turns an admin request into a sentence the main admin can read in the Admin activity page.
const RULES = [
  ['POST', /\/users\/[^/]+\/password$/, "Reset a student's password"],
  ['POST', /\/users\/[^/]+\/disable$/, 'Switched a student account off or on'],
  ['DELETE', /\/users\/[^/]+\/avatar$/, "Removed a student's profile picture"],
  ['POST', /\/users\/[^/]+\/mute$/, 'Muted or unmuted a student in chat'],
  ['POST', /\/materials$/, 'Added a resource'], ['PUT', /\/materials\/[^/]+$/, 'Edited a resource'], ['DELETE', /\/materials\/[^/]+$/, 'Deleted a resource'],
  ['POST', /\/quizzes$/, 'Added a quiz'], ['PUT', /\/quizzes\/[^/]+$/, 'Edited a quiz'], ['DELETE', /\/quizzes\/[^/]+$/, 'Deleted a quiz'],
  ['POST', /\/faculties$/, 'Added a faculty'], ['PUT', /\/faculties\/[^/]+$/, 'Edited a faculty'], ['DELETE', /\/faculties\/[^/]+$/, 'Deleted a faculty'],
  ['POST', /\/departments$/, 'Added a department'], ['PUT', /\/departments\/[^/]+$/, 'Edited a department'], ['DELETE', /\/departments\/[^/]+$/, 'Deleted a department'],
  ['POST', /\/courses(\/bulk)?$/, 'Added course(s)'], ['PUT', /\/courses\/[^/]+$/, 'Edited a course'], ['DELETE', /\/courses\/[^/]+$/, 'Deleted a course'],
  ['POST', /\/academics\/import$/, 'Imported faculties, departments and courses'],
  ['PUT', /\/notice$/, 'Changed the notice banner'],
  ['POST', /\/events$/, 'Added an event'], ['PUT', /\/events\/[^/]+$/, 'Edited an event'], ['DELETE', /\/events\/[^/]+$/, 'Deleted an event'],
  ['POST', /\/timetable$/, 'Added a timetable'], ['DELETE', /\/timetable\/[^/]+$/, 'Deleted a timetable'],
  ['POST', /\/schedule$/, 'Scheduled a post'], ['DELETE', /\/schedule\/[^/]+$/, 'Cancelled a scheduled post'],
  ['POST', /\/uploads\/[^/]+\/review$/, 'Reviewed a student upload'],
  ['POST', /\/reports\/[^/]+\/resolve$/, 'Resolved a report'], ['DELETE', /\/reports\/[^/]+$/, 'Deleted a report'],
  ['POST', /\/chat\/delete$/, 'Deleted a chat message'], ['POST', /\/chat\/dismiss$/, 'Dismissed a chat report'], ['POST', /\/chat\/send$/, 'Posted in chat as admin'],
  ['DELETE', /\/board\/[^/]+$/, 'Removed a leaderboard entry'],
  ['POST', /\/push\/send$/, 'Sent a push notification'],
  ['PUT', /\/semester$/, 'Changed the current semester'], ['POST', /\/courses\/semester$/, 'Set the semester of courses'],
  ['POST', /\/trash\/[^/]+\/restore$/, 'Restored an item from the recycle bin'],
];
const describe = (method, path) => { const r = RULES.find((x) => x[0] === method && x[1].test(path)); return r ? r[2] : method + ' ' + path.replace('/api/admin/', ''); };
// Where to find a name for the thing that was changed (looked up before the change, so deletes still have a name).
const TARGETS = [[/\/users\/([^/]+)/, 'users', 'username'], [/\/materials\/([^/]+)/, 'materials', 'title'], [/\/quizzes\/([^/]+)/, 'quizzes', 'title'],
  [/\/events\/([^/]+)/, 'events', 'title'], [/\/courses\/([^/]+)/, 'courses', 'code'], [/\/departments\/([^/]+)/, 'departments', 'name'], [/\/faculties\/([^/]+)/, 'faculties', 'name']];
// Never writes secrets: only a few harmless fields of the request are kept, cut short.
const detailOf = (body) => { const b = body || {}; const v = b.title || b.name || b.username || b.text || b.message || b.code && 'course ' + b.code; if (b.disabled !== undefined) return b.disabled ? 'switched off' : 'switched on'; return v ? String(v).replace(/\s+/g, ' ').slice(0, 90) : ''; };
module.exports = { describe, TARGETS, detailOf };
