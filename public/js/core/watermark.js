/* A small, light mark with the student's name and a short code, tiled over paid pages (like the mark on an official register).
   For pages it is drawn into the picture itself, so it cannot be removed by editing the page. It stops leaks by making them traceable. */
const clean = (s) => String(s || '').replace(/[^\w .\-@]/g, '').slice(0, 30);
export const wmLabel = (user) => (user && user.username ? clean(user.username) + ' · ' + String(user.id || '').slice(-4).toUpperCase() : 'Altidian');

// Draws the mark on a canvas that already holds the page. The text size follows the page width, so it stays small and quiet.
export function stamp(ctx, w, h, label) {
  const fs = Math.max(11, Math.round(w / 78));
  ctx.save();
  ctx.font = '500 ' + fs + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(95, 95, 95, 0.14)';
  const sx = Math.round(fs * 15); const sy = Math.round(fs * 6);
  ctx.translate(w / 2, h / 2); ctx.rotate(-0.42);
  const R = Math.hypot(w, h) / 2 + sx;
  let row = 0;
  for (let y = -R; y < R; y += sy, row++) {
    for (let x = -R - (row % 2 ? sx / 2 : 0); x < R; x += sx) ctx.fillText(label, x, y);
  }
  ctx.restore();
}

// The same mark as a faint background for paid note text.
export function wmStyle(user) {
  if (!user || !user.username) return '';
  const esc = wmLabel(user).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='230' height='110'><text x='8' y='64' transform='rotate(-22 115 55)' font-family='sans-serif' font-size='11' font-weight='500' fill='rgba(95,95,95,0.15)'>" + esc + '</text></svg>';
  const url = encodeURIComponent(svg).replace(/[()']/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return 'background-image:url(data:image/svg+xml,' + url + ');background-repeat:repeat';
}
