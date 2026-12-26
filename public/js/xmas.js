/* Christmas theme. One switch (admin Settings > Christmas theme) turns the whole look on or off:
   hat logo, lights, snow, tree decorations and a one-time greeting. Nothing here runs when the theme is off. */
(function () {
  var root = document.documentElement, KEY = 'altidian-xmas', SNOW = 'altidian-xmas-snow', SEEN = 'altidian-xmas-seen-' + new Date().getFullYear();
  var isAdmin = /^\/admin/.test(location.pathname), on = false, obs = null, popped = false;
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } }
  var SWAP = [['/logo-full.png', '/logo-full-xmas.png'], ['/logo.png', '/logo-xmas.png']];

  function swapImg(img, toXmas) {
    if (img.closest && img.closest('.rc-head, .rcpt-logo, .rcpt, .receipt')) return; // receipts keep the plain logo
    if (img.classList && (img.classList.contains('rc-logo') || img.classList.contains('rcpt-logo'))) return;
    var src = img.getAttribute('src') || '';
    for (var i = 0; i < SWAP.length; i++) {
      var a = toXmas ? SWAP[i][0] : SWAP[i][1], b = toXmas ? SWAP[i][1] : SWAP[i][0];
      if (src === a) { img.setAttribute('src', b); if (toXmas) img.removeAttribute('height'); return; }
    }
  }
  function swapAll(toXmas) { var l = document.getElementsByTagName('img'); for (var i = 0; i < l.length; i++) swapImg(l[i], toXmas); icons(toXmas); }
  function icons(toXmas) {
    var ic = document.querySelector('link[rel="icon"]'); if (ic) ic.setAttribute('href', toXmas ? '/logo-xmas.png' : '/logo.png');
    var ap = document.querySelector('link[rel="apple-touch-icon"]'); if (ap) ap.setAttribute('href', toXmas ? '/apple-touch-icon-xmas.png' : '/apple-touch-icon.png');
  }
  function watch() {
    if (obs || !window.MutationObserver) return;
    obs = new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'attributes') { if (m.target.tagName === 'IMG') swapImg(m.target, true); continue; }
        for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j]; if (n.nodeType !== 1) continue;
          if (n.matches && (n.matches('.top-end') || n.querySelector('.top-end'))) snowBtn();
          if (n.tagName === 'IMG') swapImg(n, true); else if (n.getElementsByTagName) { var im = n.getElementsByTagName('img'); for (var k = 0; k < im.length; k++) swapImg(im[k], true); }
        }
      }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }
  function unwatch() { if (obs) { obs.disconnect(); obs = null; } }

  /* snow: plain CSS animation, no scripts per frame. Two in three are snowflakes, the rest are soft round dots. */
  var ARMS = [
    'M0 0V-46M0-20L-11-31M0-20L11-31M0-33L-8-41M0-33L8-41', // classic
    'M0 0V-46M0-13L-10-21M0-13L10-21M0-24L-13-35M0-24L13-35M0-36L-7-43M0-36L7-43', // fern
    'M0 0V-44M0-30L-10-38L0-46L10-38ZM0-10L9-16L0-22L-9-16Z', // star
    'M0 0V-45M-13-23L0-31L13-23M-4-45a4 4 0 1 0 8 0a4 4 0 1 0-8 0' // crystal
  ];
  function flake(k) {
    var g = '';
    for (var r = 0; r < 360; r += 60) g += '<path transform="rotate(' + r + ')" d="' + ARMS[k] + '"/>';
    // glow, blue rim and white flake are drawn as three strokes: a CSS filter had to be redrawn on every frame and made the fall jerky
    var layer = function (c, w) { return '<g stroke="' + c + '" stroke-width="' + w + '">' + g + '</g>'; };
    return '<svg viewBox="-52 -52 104 104" fill="none" stroke-linecap="round" stroke-linejoin="round">' + layer('rgba(255,255,255,.22)', 36) + layer('rgba(96,132,196,.6)', 20) + layer('#fff', 9) + '</svg>';
  }

  function snow() {
    if (document.getElementById('xm-snow')) return;
    var d = document.createElement('div'); d.id = 'xm-snow'; d.setAttribute('aria-hidden', 'true');
    for (var i = 0, n = 0; i < 26; i++) {
      var dot = i % 3 === 2, f = document.createElement('i'), s = dot ? 4 + Math.random() * 5 : 8 + Math.random() * 6;
      if (!dot) { f.className = 'xm-flake'; f.innerHTML = flake(n++ % ARMS.length); f.firstChild.style.transform = 'rotate(' + Math.round(Math.random() * 60) + 'deg)'; }
      f.style.cssText = 'left:' + (Math.random() * 100).toFixed(1) + '%;width:' + s.toFixed(1) + 'px;height:' + s.toFixed(1) + 'px;animation-duration:' + (9 + Math.random() * 11).toFixed(1) + 's,' + (3 + Math.random() * 3).toFixed(1) + 's;animation-delay:-' + (Math.random() * 18).toFixed(1) + 's,-' + (Math.random() * 5).toFixed(1) + 's;opacity:' + (0.55 + Math.random() * 0.4).toFixed(2);
      d.appendChild(f);
    }
    document.body.appendChild(d);
  }
  /* hold the snow: a finger (or mouse button) on a piece keeps it where it is; it falls again 0.7s after letting go.
     The snow layer never takes the tap itself, so buttons and links under a flake keep working. */
  var REACH = 26, FREE_AFTER = 700; // the touch area is bigger than the flake, which is tiny
  function catchAt(x, y) {
    var best = null, near = REACH, l = document.querySelectorAll('#xm-snow i');
    if (root.classList.contains('xm-nosnow')) return null;
    for (var i = 0; i < l.length; i++) {
      var r = l[i].getBoundingClientRect(); if (!r.width) continue;
      var d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
      if (d < near) { near = d; best = l[i]; }
    }
    if (best) { clearTimeout(best.xmFree); best.xmHands = (best.xmHands || 0) + 1; best.classList.add('xm-held'); }
    return best;
  }
  function letGo(f) {
    if (!f || --f.xmHands > 0) return;
    clearTimeout(f.xmFree); f.xmFree = setTimeout(function () { f.classList.remove('xm-held'); }, FREE_AFTER);
  }
  // listen on the touched element itself too: if the tap redraws the page, the lift never reaches the document
  function until(node, types, match, done) {
    function end(e) { if (!match(e)) return; types.forEach(function (t) { node.removeEventListener(t, end); }); done(); }
    types.forEach(function (t) { node.addEventListener(t, end, { passive: true }); });
  }
  document.addEventListener('touchstart', function (e) {
    Array.prototype.forEach.call(e.changedTouches, function (t) {
      var f = catchAt(t.clientX, t.clientY); if (!f) return;
      until(t.target, ['touchend', 'touchcancel'], function (ev) { return Array.prototype.some.call(ev.changedTouches, function (c) { return c.identifier === t.identifier; }); }, function () { letGo(f); });
    });
  }, { passive: true, capture: true });
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    var f = catchAt(e.clientX, e.clientY); if (f) until(window, ['pointerup', 'blur'], function () { return true; }, function () { letGo(f); });
  }, true);
  // a long press on a flake should not open the phone's copy or image menu
  document.addEventListener('contextmenu', function (e) { if (document.querySelector('#xm-snow i.xm-held')) e.preventDefault(); });

  function snowOn() { return get(SNOW) !== 'off'; }
  /* the snow switch: a snowflake button in the top bar, beside the light/dark button */
  var SNOWICON = '<svg viewBox="-24 -24 48 48" width="20" height="20" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M0-19V19M-16.5-9.5L16.5 9.5M-16.5 9.5L16.5-9.5M-5-15L0-10L5-15M-5 15L0 10L5 15M-16-2.5L-9-4.5L-9 4.5M16-2.5L9-4.5L9 4.5"/></svg><svg class="xm-slash" viewBox="-24 -24 48 48" width="20" height="20" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" aria-hidden="true"><path d="M-19 19L19-19"/></svg>';
  function snowBtn() {
    if (isAdmin || !on) return;
    var end = document.querySelector('.top-end'); if (!end || end.querySelector('.xm-snowicon')) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'icon-btn xm-snowicon'; b.innerHTML = SNOWICON;
    b.addEventListener('click', function () { put(SNOW, snowOn() ? 'off' : 'on'); applySnow(); });
    var theme = end.querySelector('[data-action="theme"]'); end.insertBefore(b, theme || end.firstChild); applySnow();
  }
  function applySnow() {
    var s = snowOn(); root.classList.toggle('xm-nosnow', !s);
    var b = document.querySelectorAll('.xm-snowicon'); for (var i = 0; i < b.length; i++) { b[i].classList.toggle('off', !s); b[i].setAttribute('aria-pressed', s ? 'true' : 'false'); b[i].setAttribute('aria-label', s ? 'Turn the falling snow off' : 'Turn the falling snow on'); b[i].title = s ? 'Snow: on' : 'Snow: off'; }
  }

  /* the snow heap: a thin drift on the ground. It shows only when the student has scrolled to the end of a page
     (and always on the login, register and forgot-password pages, which have nothing to scroll). It never takes a tap. */
  function heap() {
    if (isAdmin || document.getElementById('xm-heap')) return;
    var h = 36, w = 390, pts = [];
    for (var x = 0; x <= w; x += 6) { var t = x / w; pts.push(x + ',' + (h - (h * 0.42 + h * 0.58 * (Math.sin(t * 6.6 + 0.7) * 0.5 + 0.5)) * (0.78 + 0.22 * Math.sin(t * 23))).toFixed(1)); }
    var d = document.createElement('div'); d.id = 'xm-heap'; d.setAttribute('aria-hidden', 'true');
    d.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" width="100%" height="' + h + '"><defs><linearGradient id="xm-hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#dfe9ff"/></linearGradient></defs>'
      + '<polygon points="0,' + (h + 1) + ' ' + pts.join(' ') + ' ' + w + ',' + (h + 1) + '" fill="url(#xm-hg)" stroke="rgba(96,132,196,.55)" stroke-width="1"/></svg>';
    document.body.appendChild(d);
    var queued = false;
    function update() {
      queued = false;
      var auth = /^#\/(login|register|forgot)(\?|$)/.test(location.hash);
      var el = document.scrollingElement || document.documentElement;
      var atEnd = (window.innerHeight + (window.pageYOffset || el.scrollTop)) >= el.scrollHeight - 8;
      var busy = /^#\/(chat|ask|quiz\/|group\/)/.test(location.hash); // screens with a box to type in or a quiz to answer
      d.classList.toggle('on', !busy && (auth || atEnd));
    }
    function ask() { if (!queued) { queued = true; setTimeout(update, 60); } }
    window.addEventListener('scroll', ask, { passive: true }); window.addEventListener('resize', ask); window.addEventListener('hashchange', ask);
    if (window.ResizeObserver) new ResizeObserver(ask).observe(document.body);
    d._xm = ask; update();
  }

  /* the one-time greeting */
  var TREE = '<svg viewBox="0 0 120 120" width="96" height="96" aria-hidden="true"><path d="M60 14l9 18H51z" fill="#2f8f4e"/><path d="M60 22l22 34H38z" fill="#2f8f4e"/><path d="M60 40l30 40H30z" fill="#27793f"/><path d="M60 62l38 40H22z" fill="#1f6a37"/><rect x="54" y="102" width="12" height="9" rx="2" fill="#7a4a24"/><path d="M60 2l3 7 7 .5-5.5 4.5 2 7-6.5-4-6.5 4 2-7L50 9.5l7-.5z" fill="#ffc233"/><circle cx="50" cy="50" r="4.5" fill="#e63946"/><circle cx="70" cy="64" r="4.5" fill="#ffc233"/><circle cx="46" cy="82" r="4.5" fill="#4aa8ff"/><circle cx="76" cy="94" r="4.5" fill="#e63946"/><circle cx="60" cy="74" r="4" fill="#fff" opacity=".9"/></svg>';
  function popup() {
    if (popped || isAdmin || get(SEEN)) return; popped = true;
    var back = document.createElement('div'); back.className = 'xm-pop-back';
    back.innerHTML = '<div class="xm-pop" role="dialog" aria-modal="true" aria-labelledby="xm-t"><div class="xm-pop-art">' + TREE + '</div><h2 id="xm-t">Merry Christmas!</h2>'
      + '<p>From all of us at Altidian: thank you for studying with us this year. Rest well, enjoy the day with the people you love, and come back ready to rise to your highest point.</p>'
      + '<p class="xm-sign">Altiora et Meridies</p><button type="button" class="btn primary xm-ok">Merry Christmas to you too</button></div>';
    function close() { put(SEEN, '1'); back.classList.add('out'); document.removeEventListener('keydown', key); setTimeout(function () { back.remove(); }, 250); }
    function key(e) { if (e.key === 'Escape') close(); }
    back.addEventListener('click', function (e) { if (e.target === back) close(); });
    document.body.appendChild(back); var ok = back.querySelector('.xm-ok'); ok.addEventListener('click', close); document.addEventListener('keydown', key); ok.focus();
  }
  function later() {
    var go = function () { setTimeout(function () { if (on) popup(); }, 900); };
    if (document.getElementById('splash')) { var t = 0, iv = setInterval(function () { t += 200; if (!document.getElementById('splash') || t > 3200) { clearInterval(iv); go(); } }, 200); } else go();
  }

  function set(v, quiet) {
    v = !!v; put(KEY, v ? '1' : '0');
    if (v === on && quiet) return; on = v; root.classList.toggle('xmas', v);
    if (v) { var ready = function () { snow(); applySnow(); heap(); swapAll(true); watch(); snowBtn(); }; if (document.body) ready(); else document.addEventListener('DOMContentLoaded', ready); }
    else { unwatch(); if (document.body) { swapAll(false); var s = document.getElementById('xm-snow'); if (s) s.remove(); var p = document.querySelector('.xm-pop-back'); if (p) p.remove(); var sb = document.querySelectorAll('.xm-snowicon'); for (var q = 0; q < sb.length; q++) sb[q].remove(); var hp = document.getElementById('xm-heap'); if (hp) hp.remove(); } else icons(false); }
  }
  window.Xmas = { set: function (v) { set(v); if (v) later(); }, snow: function () { return snowOn(); } };

  // paint at once from what we remembered, then ask the server whether the theme is still on
  if (get(KEY) === '1') { set(true, true); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later); else later(); }
  fetch('/api/xmas', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (!j) return; var was = on; set(j.on, false); if (j.on && !was) later(); }).catch(function () { /* offline: keep what we remembered */ });
})();
