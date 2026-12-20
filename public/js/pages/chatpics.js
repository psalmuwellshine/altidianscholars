/* Pictures in study group chats: the phone shrinks the photo first, then sends it. */
import { api, toast } from '../core/ui.js';
import { getCur, pushMsg } from './chat.js';

// Shrinks a photo on the phone before sending: at most 1280 pixels wide, as a JPEG that stays small.
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.74, 0.62, 0.5, 0.4]) {
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size <= 420 * 1024) return blob;
  }
  throw new Error('That picture is too detailed to send. Crop it or take a smaller one.');
}
const toBase64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(new Error('Could not read the picture.')); r.readAsDataURL(blob); });

export const actions = {
  'chat-pic'() { document.getElementById('chat-pic-in')?.click(); },
  async 'chat-pic-pick'(el) {
    const file = el.files && el.files[0]; el.value = ''; const cur = getCur(); if (!file || !cur) return;
    if (!/^image\//.test(file.type)) return toast('Please choose a picture.', 'bad');
    const btn = document.querySelector('.pic-btn'); if (btn) btn.disabled = true; toast('Sending picture…');
    try {
      const blob = await shrink(file); const data = await toBase64(blob);
      const caption = (document.getElementById('chat-in') || {}).value || '';
      const r = await api('POST', '/api/chat/image', { room: cur.id, type: 'image/jpeg', data, caption: caption.trim() });
      const ta = document.getElementById('chat-in'); if (ta) { ta.value = ''; ta.style.height = '46px'; }
      pushMsg(r.message);
    } catch (e) { toast(e.message, 'bad'); }
    if (btn) btn.disabled = false;
  },
};
