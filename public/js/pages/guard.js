/* Student rules, "open in the app" prompt, the list of signed-in devices, and the link to admin tools for staff. */
import { html, icon, api, toast, dialog, ago, confirmBox } from '../core/ui.js';
import { celebrationsOn, setCelebrations } from '../core/celebrate.js';

export const RULES_V = 1; // keep in step with RULES_VERSION on the server

const RULES = [
  ['Your account is yours', 'Do not share your password or let a friend log in as you. You can be signed in on up to 2 devices at once, for example a phone and a laptop. Signing in on a third device signs out the oldest one.'],
  ['Paid notes and quizzes are for you only', 'Do not screenshot, screen-record, photograph, copy, re-type, forward, post or sell paid material, in any group or app. Every paid page carries a faint mark with your username and a short code, so a leaked page can be traced back to the account it came from.'],
  ['What happens if paid material leaks', 'If a leak is traced to your account, an admin can suspend the account and remove your paid access without a refund. The same applies to anyone who sells or shares their login.'],
  ['Be respectful in chat and study rooms', 'No bullying, hate, threats, scams or spam. Admins can mute an account and act on reports. The person who makes a study room can remove members.'],
  ['Keep study rooms about studying', 'Pictures should be notes, diagrams, boards or questions. Do not post private photos of other people. Pictures are deleted automatically after 30 days.'],
  ['Share honestly', 'Only upload notes and past questions that are yours to share. Do not upload material that belongs to someone who has not agreed.'],
  ['Report problems', 'Use the Report button on a message, note or question that looks wrong or unsafe. Admins look at every report.'],
];

const rulesBody = () => html`<ol class="rules-list">${RULES.map(([t, b]) => html`<li><b>${t}</b><p>${b}</p></li>`)}</ol>`;

export const rules = {
  needsLogin: true,
  render({ user }) {
    const u = user(); const done = u && (u.rulesV || 0) >= RULES_V;
    return html`<div class="rules-page"><div class="sec-head"><div><h2>Altidian student rules</h2><p>Altidian runs on notes and quizzes shared by students and lecturers. These rules keep it fair, and keep paid material worth paying for.</p></div></div>
      <div class="card">${rulesBody()}</div>
      <div class="card flat" style="margin-top:14px">
        ${done ? html`<p class="small muted">You agreed to these rules. They apply to every student.</p><p style="margin-top:10px"><a class="btn ghost" href="#/profile">Back to my profile</a></p>`
        : html`<p class="small">By tapping the button you agree to follow these rules while you use Altidian.</p>
          <div class="row gap wrap-r" style="margin-top:12px"><button class="btn primary" data-action="rules-accept" type="button">I agree and continue</button><button class="btn ghost" data-action="do-logout" type="button">Log out</button></div>`}
      </div></div>`;
  },
};

export const actions = {
  async 'force-pw-save'(form, ev, { load }) {
    const f = new FormData(form); const bad = form.parentElement.querySelector('.msg'); if (bad) bad.hidden = true;
    try { await api('POST', '/api/user/update', { currentPassword: String(f.get('cur')), newPassword: String(f.get('pw')) }); const back = form.closest('.modal-back') || form.closest('dialog'); if (back) back.remove(); toast('Your new password is saved.'); await load(); }
    catch (e) { if (bad) { bad.textContent = e.message; bad.hidden = false; } else toast(e.message, 'bad'); }
  },
  async 'rules-accept'(el, ev, { load, go }) {
    el.disabled = true;
    try { await api('POST', '/api/user/accept-rules', {}); await load(); toast('Thank you. Welcome to Altidian.'); go('/'); } catch (e) { el.disabled = false; toast(e.message, 'bad'); }
  },
  'get-app'(el, ev, { S }) {
    const link = (S.state.config && S.state.config.appLink) || '';
    dialog(html`<div class="sheet"><h3>Open this note in the Altidian app</h3>
      <p class="muted" style="margin:6px 0 12px">To protect paid notes from being copied, this one opens only inside the Altidian Android app. Your login, purchases and progress are the same there.</p>
      <p class="small muted" style="margin-bottom:14px">The app is for Android phones. If you use an iPhone, contact support and we will help you.</p>
      <div class="row end gap-s wrap-r">${link ? html`<a class="btn primary" href="${link}" target="_blank" rel="noopener noreferrer">${icon('download', 16)} Get the app</a>` : html`<span class="small muted">The app link is not ready yet. Please check back soon.</span>`}<button class="btn ghost" data-close type="button">Close</button></div></div>`);
  },
  'cele-toggle'(el) { const on = !celebrationsOn(); setCelebrations(on); const s = el.querySelector('#cele-state'); if (s) s.textContent = on ? 'On: a short cheer for new bests and finished notes' : 'Off'; toast(on ? 'Celebrations on.' : 'Celebrations off.'); },
  async 'devices-open'() {
    let d;
    try { d = await api('GET', '/api/user/devices'); } catch (e) { toast(e.message, 'bad'); return; }
    const many = d.devices.length > 1;
    dialog(html`<div class="sheet"><h3>Devices signed in to your account</h3>
      <p class="small muted" style="margin:4px 0 12px">${d.max ? 'You can be signed in on ' + d.max + ' device' + (d.max === 1 ? '' : 's') + ' at once. Signing in on another one signs out the oldest.' : 'There is no limit on devices right now.'}</p>
      ${d.devices.length ? html`<ul class="dev-list">${d.devices.map((x) => html`<li><span class="ico-box">${icon('phone', 18)}</span><span class="grow"><b>${x.label}</b>${x.here ? html` <span class="chip good">This device</span>` : ''}<br><span class="tiny muted">Last signed in ${ago(x.at)}</span></span></li>`)}</ul>` : html`<p class="small muted">No devices to show yet.</p>`}
      <div class="row end gap-s wrap-r" style="margin-top:14px">${many ? html`<button class="btn ghost" data-action="devices-out" data-close type="button">Sign out my other devices</button>` : ''}<button class="btn primary" data-close type="button">Close</button></div></div>`);
  },
  async 'devices-out'() {
    if (!(await confirmBox({ title: 'Sign out your other devices?', text: 'Every other phone or computer signed in to your account will be logged out. This one stays signed in.', yes: 'Sign them out' }))) return;
    try { await api('POST', '/api/user/devices/signout-others', {}); toast('Other devices were signed out.'); } catch (e) { toast(e.message, 'bad'); }
  },
};

// Cards on the profile page: rules, devices, and admin tools for staff.
export function extras(user) {
  const staff = user && user.staff;
  return html`<section class="sec"><div class="card flat guard-card">
    <a class="g-row" href="#/rules"><span class="ico-box">${icon('shield', 20)}</span><span class="grow"><b>Student rules</b><br><span class="tiny muted">What is allowed, and what happens to leaked notes</span></span>${icon('arrow', 18)}</a>
    <button class="g-row" data-action="cele-toggle" type="button"><span class="ico-box">${icon('star', 20)}</span><span class="grow"><b>Celebrations</b><br><span class="tiny muted" id="cele-state">${celebrationsOn() ? 'On: a short cheer for new bests and finished notes' : 'Off'}</span></span></button>
    <button class="g-row" data-action="devices-open" type="button"><span class="ico-box">${icon('phone', 20)}</span><span class="grow"><b>My devices</b><br><span class="tiny muted">See where you are signed in</span></span>${icon('arrow', 18)}</button>
    ${staff ? html`<a class="g-row" href="/admin"><span class="ico-box brand">${icon('shield', 20)}</span><span class="grow"><b>Admin tools</b>${staff.title ? html` <span class="chip gold-tag">${staff.title}</span>` : ''}<br><span class="tiny muted">The parts of the admin panel you have been given</span></span>${icon('arrow', 18)}</a>` : ''}
  </div></section>`;
}

// Told once, the first time a student opens the app after being made an admin (and again if their permissions change).
export function tellAdmin(user) {
  const st = user && user.staff; if (!st) return;
  const key = 'alt-admin-told-' + user.id + ':' + (st.perms || []).slice().sort().join(',');
  try { if (localStorage.getItem(key)) return; } catch (e) { /* tell them each time instead */ }
  setTimeout(() => { try { localStorage.setItem(key, '1'); } catch (e) { /* ignore */ } dialog(html`<div class="sheet"><h3>You are now an Altidian admin</h3>
    <p class="small muted" style="margin:6px 0 14px">${st.title ? 'Title: ' + st.title + '. ' : ''}You can still use the app like any student. To do your admin work, tap the shield at the top of the screen, or open Admin tools on your profile. Everything you do there is logged.</p>
    <div class="row end gap-s wrap-r"><button class="btn ghost" data-close type="button">Later</button><a class="btn primary" href="/admin">Open Admin tools</a></div></div>`); }, 900);
}

// After an admin resets a password, the temporary one only works to get in: the student must pick their own straight away.
export function forceNewPassword(user) {
  if (!user || !user.mustChange || document.getElementById('force-pw')) return;
  setTimeout(() => { if (document.getElementById('force-pw')) return; dialog(html`<div class="sheet" id="force-pw"><h3>Choose a new password</h3>
    <p class="small muted" style="margin:6px 0 12px">An admin gave you a temporary password. Pick your own now. Only you should know it.</p>
    <div class="msg alert bad" hidden role="alert"></div>
    <form data-submit="force-pw-save" novalidate><label class="field"><span>Temporary password</span><input type="password" name="cur" autocomplete="current-password" required></label>
    <label class="field"><span>New password (6+ characters)</span><input type="password" name="pw" autocomplete="new-password" minlength="6" required></label>
    <button class="btn primary block" type="submit">Save my new password</button></form></div>`); }, 500);
}
