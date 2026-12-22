/* A small × on notices so a student can close what they do not want to see. A closed card stays closed for a day, then comes back. */
import { html, icon } from './ui.js';
export const KEY = 'alt-dismissed'; // { id: time it was closed }
export const HIDE_MS = 24 * 60 * 60 * 1000; // closed cards return after about a day
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
export const isHidden = (id) => { const t = Number(read()[id]); return t > 1 && Date.now() - t < HIDE_MS; };
export const hide = (id) => { const o = read(); o[id] = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* storage blocked: it closes for this view only */ } };
export const xBtn = (id) => html`<button class="x-close" data-action="dismiss" data-id="${id}" type="button" aria-label="Close this for a day" title="Close for a day">${icon('x', 16)}</button>`;
export const actions = {
  dismiss(el) { hide(el.dataset.id); const box = el.closest('.dismissable'); if (box) box.remove(); },
};
