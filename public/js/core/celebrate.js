/* A short, light celebration for real milestones: a new personal best, a finished document, a streak milestone, a new rank.
   Plain DOM and CSS (no library), about 2 seconds, tap to close, never stacked, and only a calm card when the phone asks for reduced motion.
   Students can switch it off in their profile (kept on this device). */
const KEY = 'alt-celebrate-off';
const COLORS = ['#f5b301', '#2f6bff', '#18b26b', '#ef476f', '#8a5cf6'];
let open = null; let lastAt = 0;

export const celebrationsOn = () => { try { return localStorage.getItem(KEY) !== '1'; } catch (e) { return true; } };
export const setCelebrations = (on) => { try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '1'); } catch (e) { /* private mode */ } };
const calm = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

// kind: 'best' | 'done' | 'streak' | 'rank'. Returns false when nothing was shown.
export function celebrate({ kind = 'best', title, text = '' }) {
  if (!celebrationsOn() || open || !title) return false;
  if (Date.now() - lastAt < 4000) return false; // never two in a row
  lastAt = Date.now();
  const root = document.createElement('div'); root.className = 'cele' + (calm() ? ' calm' : ''); root.setAttribute('role', 'status'); root.setAttribute('aria-live', 'polite');
  const card = document.createElement('div'); card.className = 'cele-card';
  const em = { best: '🏆', done: '📖', streak: '🔥', rank: '⭐' }[kind] || '🎉';
  const e = document.createElement('div'); e.className = 'cele-em'; e.textContent = em;
  const h = document.createElement('b'); h.textContent = title;
  const p = document.createElement('span'); p.textContent = text;
  card.append(e, h, p); root.appendChild(card);
  if (!calm()) {
    const n = 26; // few pieces keep cheap phones smooth
    for (let i = 0; i < n; i++) {
      const s = document.createElement('i'); const a = (i / n) * Math.PI * 2; const d = 90 + Math.random() * 120;
      s.style.cssText = `--x:${Math.round(Math.cos(a) * d)}px;--y:${Math.round(Math.sin(a) * d - 40)}px;--r:${Math.round(Math.random() * 540 - 270)}deg;background:${COLORS[i % COLORS.length]};animation-delay:${Math.round(Math.random() * 120)}ms`;
      root.appendChild(s);
    }
  }
  const done = () => { if (!root.parentNode) return; root.classList.add('out'); setTimeout(() => { root.remove(); open = null; }, 250); clearTimeout(t); };
  const t = setTimeout(done, calm() ? 2600 : 2200);
  root.addEventListener('click', done);
  document.body.appendChild(root); open = root;
  return true;
}

export const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100];
