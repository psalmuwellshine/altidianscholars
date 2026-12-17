/* A small × on notices so a student can close what they do not want to see. A closed notice stays closed until the next login. */
import { html, icon } from './ui.js';
export const KEY = 'alt-dismissed'; // idle.js clears this on every fresh login
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
export const isHidden = (id) => !!read()[id];
export const hide = (id) => { const o = read(); o[id] = 1; try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* storage blocked: it closes for this view only */ } };
export const xBtn = (id) => html`<button class="x-close" data-action="dismiss" data-id="${id}" type="button" aria-label="Close this until you log in again" title="Close">${icon('x', 16)}</button>`;
export const actions = {
  dismiss(el) { hide(el.dataset.id); const box = el.closest('.dismissable'); if (box) box.remove(); },
};
