'use strict';
/* Which phones or computers a student is signed in on. The newest devices stay; the oldest is signed out. */
const crypto = require('crypto');
const H = require('./helpers');
const D = require('./domain');

function labelOf(req) {
  const ua = String(req.headers['user-agent'] || '');
  const os = /Android/.test(ua) ? 'Android phone' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows computer' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux computer' : 'Device';
  return (H.isApp(req) ? 'Altidian app, ' : '') + os;
}

module.exports = function createDevices(store) {
  // The Set-Cookie text for a student's session on this device (and the device list saved on the account).
  async function cookieFor(req, user, opts) {
    const cfg = await D.loadConfig(store);
    const max = Math.floor(Number(cfg.maxDevices));
    const ttl = H.USER_SESSION_DAYS * 86400;
    if (!(max > 0)) return H.makeCookie(req, 'ew_user', 'user', user.id, user.sv || 0, ttl);
    const cur = H.readSession(req, 'ew_user', 'user');
    let list = opts && opts.fresh ? [] : (Array.isArray(user.devices) ? user.devices.slice() : []);
    const same = cur && cur.id === user.id && cur.did && list.some((d) => d.id === cur.did);
    const did = same ? cur.did : crypto.randomBytes(6).toString('hex');
    list = list.filter((d) => d.id !== did); // an existing device keeps one entry, moved to the newest place
    list.push({ id: did, at: Date.now(), label: labelOf(req) });
    while (list.length > max) list.shift();
    user.devices = list;
    await store.put('users', user);
    return H.makeCookie(req, 'ew_user', 'user', user.id, (user.sv || 0) + '-' + did, ttl);
  }
  return { cookieFor, labelOf };
};
