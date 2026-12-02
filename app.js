(function () {
  'use strict';
  var root = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
  function isDark() { var t = root.getAttribute('data-theme'); return t ? t === 'dark' : darkMQ.matches; }

  /* ---------- theme toggle ---------- */
  document.getElementById('themeBtn').addEventListener('click', function () {
    var next = isDark() ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('genie-theme', next); } catch (e) {}
    redrawAll();
  });
  if (darkMQ.addEventListener) darkMQ.addEventListener('change', redrawAll);

  /* ---------- signup (no backend yet) ---------- */
  document.getElementById('signup').addEventListener('submit', function (e) {
    e.preventDefault();
    document.getElementById('signupMsg').textContent = "Sign-ups aren't open yet. This form will start working at launch.";
  });

  /* ---------- header: transparent over cover, glass after; hides on scroll down, returns on scroll up ---------- */
  var header = document.getElementById('header');
  var jump = document.getElementById('jumplinks');
  var cover = document.getElementById('top');
  var lastY = window.scrollY, ticking = false;
  function onScroll() {
    var y = window.scrollY, coverEnd = cover.offsetHeight - 64;
    header.classList.toggle('header--scrolled', y > coverEnd);
    var down = y > lastY;
    if (Math.abs(y - lastY) > 4) {
      var hide = down && y > coverEnd;
      header.classList.toggle('header--hidden', hide);
      jump.classList.toggle('jumplinks--with-header', !hide && y > coverEnd);
      lastY = y;
    }
    if (y <= coverEnd) { header.classList.remove('header--hidden'); jump.classList.remove('jumplinks--with-header'); }
    updateActive();
    ticking = false;
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });

  /* ---------- jumplinks active state ---------- */
  var links = Array.prototype.slice.call(document.querySelectorAll('.jumplinks__link'));
  var targets = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
  var lastActive = null;
  function updateActive() {
    var probe = window.scrollY + window.innerHeight * 0.35, idx = -1;
    targets.forEach(function (t, i) { if (t && t.getBoundingClientRect().top + window.scrollY <= probe) idx = i; });
    if (idx === -1) idx = 0;
    var a = links[idx];
    if (a === lastActive) return;
    links.forEach(function (l) { l.classList.remove('jumplinks__link--active'); l.removeAttribute('aria-current'); });
    a.classList.add('jumplinks__link--active'); a.setAttribute('aria-current', 'true');
    lastActive = a;
    var list = a.parentNode.parentNode;
    var off = a.offsetLeft - (list.clientWidth - a.offsetWidth) / 2;
    if (list.scrollWidth > list.clientWidth) list.scrollTo({ left: off, behavior: reduce.matches ? 'auto' : 'smooth' });
  }
  links.forEach(function (a) {
    a.addEventListener('click', function (e) {
      var t = document.getElementById(a.getAttribute('href').slice(1));
      if (!t) return;
      e.preventDefault();
      var top = t.getBoundingClientRect().top + window.scrollY - 110;
      window.scrollTo({ top: top, behavior: reduce.matches ? 'auto' : 'smooth' });
      history.replaceState(null, '', a.getAttribute('href'));
    });
  });

  /* ---------- generative media (original; no external assets) ---------- */
  function rnd(seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
  function rgba(h, a) { var n = parseInt(h.slice(1), 16); return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; }
  var GOLD = '#F4B740';

  function orb(ctx, x, y, R, t) {
    var b = 1 + Math.sin(t * 0.9) * 0.035;
    var g = ctx.createRadialGradient(x, y, 0, x, y, R * 3.4 * b);
    g.addColorStop(0, 'rgba(255,214,120,.55)'); g.addColorStop(0.35, 'rgba(244,183,64,.16)'); g.addColorStop(1, 'rgba(244,183,64,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 3.4 * b, 0, 6.2832); ctx.fill();
    var c = ctx.createRadialGradient(x - R * 0.28, y - R * 0.32, R * 0.08, x, y, R * b);
    c.addColorStop(0, '#FFF8E6'); c.addColorStop(0.55, GOLD); c.addColorStop(1, '#C9780F');
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, R * b, 0, 6.2832); ctx.fill();
  }

  /* cover: saturated sky-blue field with cyan and pale-gold cloud masses, hairline frame grid, one large circle, orbiting agents */
  function Cover() {
    var r = rnd(11); this.blobs = [];
    var pal = ['#1238d6', '#2b6cff', '#36c6ff', '#8fe3ff', '#f3f0a2', '#2457f5', '#55d6ff', '#1a45e0', '#c9f3ff', '#3b7bff'];
    for (var i = 0; i < 46; i++) {
      var k = i % pal.length, low = r();
      this.blobs.push({ x: r() * 1.1 - 0.05, y: (k === 4 || k === 8) ? 0.62 + low * 0.45 : r() * 1.1 - 0.05,
        r: 0.06 + Math.pow(r(), 1.6) * 0.3, c: pal[k], a: (k === 4) ? 0.85 : (k === 8) ? 0.7 : (k === 0 || k === 7) ? 0.8 : 0.55,
        sx: 0.015 + r() * 0.03, sy: 0.015 + r() * 0.03, p: r() * 6.28 });
    }
    this.agents = []; for (var j = 0; j < 9; j++) this.agents.push({ a: j / 9 * 6.2832 + r() * 0.3, ring: 0.5 + (j % 3) * 0.19, sp: (0.03 + r() * 0.025) * (j % 2 ? 1 : -1), s: 2.5 + r() * 2.5 });
  }
  Cover.prototype.draw = function (ctx, w, h, t) {
    ctx.fillStyle = '#1f55ee'; ctx.fillRect(0, 0, w, h);
    var m = Math.max(w, h);
    this.blobs.forEach(function (b) {
      var x = (b.x + Math.sin(t * b.sx + b.p) * 0.05) * w, y = (b.y + Math.cos(t * b.sy + b.p) * 0.04) * h, R = b.r * m;
      var g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, rgba(b.c, b.a)); g.addColorStop(0.55, rgba(b.c, b.a * 0.45)); g.addColorStop(1, rgba(b.c, 0));
      ctx.fillStyle = g; ctx.fillRect(x - R, y - R, R * 2, R * 2);
    });
    var mob = w < 768;
    // hairline frame grid
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1;
    var xs = mob ? [0.63, 0.867] : [0.087, 0.537, 0.605, 0.818, 0.898];
    var ys = mob ? [0.103, 0.18, 0.73, 0.8] : [0.103, 0.18, 0.733, 0.798];
    ctx.beginPath();
    ys.forEach(function (fy) { ctx.moveTo(0, Math.round(fy * h) + 0.5); ctx.lineTo(w, Math.round(fy * h) + 0.5); });
    xs.forEach(function (fx) { ctx.moveTo(Math.round(fx * w) + 0.5, 0); ctx.lineTo(Math.round(fx * w) + 0.5, h); });
    ctx.stroke();
    var cx = w / 2, cy = h / 2, CR = mob ? w * 0.62 : Math.min(w * 0.3, h * 0.49);
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.arc(cx, cy, CR, 0, 6.2832); ctx.stroke();
    var pts = [];
    this.agents.forEach(function (a) {
      var ang = a.a + t * a.sp; pts.push([cx + Math.cos(ang) * CR * a.ring, cy + Math.sin(ang) * CR * a.ring * 0.92, a.s]);
    });
    ctx.strokeStyle = 'rgba(255,255,255,.22)';
    pts.forEach(function (p, i) { var q = pts[(i + 2) % pts.length]; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); });
    pts.forEach(function (p) {
      ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.beginPath(); ctx.arc(p[0], p[1], p[2] * 3, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(p[0], p[1], p[2], 0, 6.2832); ctx.fill();
    });
    orb(ctx, pts[0][0], pts[0][1], 7, t);
  };

  /* link: phone -> code -> genie (16:9 media slot) */
  function Link() {}
  Link.prototype.draw = function (ctx, w, h, t) {
    var g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#1B1E7A'); g.addColorStop(0.55, '#3A2A9E'); g.addColorStop(1, '#14164F');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    var s = h / 477;
    var px = w * 0.2, py = h * 0.5, pw = 150 * s, ph = 290 * s;
    // thread
    var gx = w * 0.74, gy = h * 0.5;
    ctx.save(); ctx.setLineDash([4 * s, 10 * s]); ctx.lineDashOffset = -t * 18;
    var lg = ctx.createLinearGradient(px, 0, gx, 0); lg.addColorStop(0, 'rgba(180,170,255,.9)'); lg.addColorStop(1, 'rgba(244,183,64,.95)');
    ctx.strokeStyle = lg; ctx.lineWidth = 2.5 * s; ctx.beginPath(); ctx.moveTo(px + pw / 2, py);
    ctx.bezierCurveTo(w * 0.4, h * 0.18, w * 0.55, h * 0.82, gx, gy); ctx.stroke(); ctx.restore();
    // travelling packet
    var f = (t * 0.28) % 1, u = 1 - f;
    var x0 = px + pw / 2, x1 = w * 0.4, x2 = w * 0.55, x3 = gx, y0 = py, y1 = h * 0.18, y2 = h * 0.82, y3 = gy;
    var bx = u * u * u * x0 + 3 * u * u * f * x1 + 3 * u * f * f * x2 + f * f * f * x3;
    var by = u * u * u * y0 + 3 * u * u * f * y1 + 3 * u * f * f * y2 + f * f * f * y3;
    ctx.fillStyle = 'rgba(255,214,120,' + (0.9 * Math.sin(f * Math.PI)) + ')'; ctx.beginPath(); ctx.arc(bx, by, 7 * s, 0, 6.2832); ctx.fill();
    // phone
    ctx.fillStyle = 'rgba(255,255,255,.96)'; roundRect(ctx, px - pw / 2, py - ph / 2, pw, ph, 24 * s); ctx.fill();
    ctx.fillStyle = '#121317'; roundRect(ctx, px - 18 * s, py - ph / 2 + 12 * s, 36 * s, 6 * s, 3 * s); ctx.fill();
    ctx.textAlign = 'center'; ctx.fillStyle = '#45474d';
    ctx.font = '400 ' + (12 * s) + 'px "Google Sans Flex", Arial, sans-serif'; ctx.fillText('Pair with my Genie', px, py - 50 * s);
    ctx.fillStyle = '#f0f1f6'; roundRect(ctx, px - 56 * s, py - 36 * s, 112 * s, 48 * s, 12 * s); ctx.fill();
    ctx.fillStyle = '#121317'; ctx.font = '500 ' + (21 * s) + 'px "Google Sans Flex", Arial, sans-serif'; ctx.fillText('K7Q2MX', px, py - 4 * s);
    ctx.fillStyle = '#121317'; roundRect(ctx, px - 64 * s, py + 28 * s, 128 * s, 34 * s, 17 * s); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '500 ' + (10.5 * s) + 'px "Google Sans Flex", Arial, sans-serif'; ctx.fillText('Share with my genie', px, py + 49 * s);
    // labels
    ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.font = '400 ' + (14 * s) + 'px "Google Sans Flex", Arial, sans-serif';
    ctx.fillText('6-character code, shown once', w * 0.44, h * 0.2);
    ctx.fillText('43-character token, kept privately', w * 0.6, h * 0.86);
    // genie
    orb(ctx, gx, gy, 44 * s, t);
    ctx.strokeStyle = 'rgba(190,180,255,.8)'; ctx.lineWidth = 2 * s;
    ctx.beginPath(); ctx.ellipse(gx, gy + 4 * s, 92 * s, 28 * s, -0.25, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '500 ' + (18 * s) + 'px "Google Sans Flex", Arial, sans-serif'; ctx.fillText('Your Genie', gx, gy + 92 * s);
  };

  /* storage: promo background — a phone's storage bar shrinking as files move to Trash */
  function Storage() { var r = rnd(5); this.stars = []; for (var i = 0; i < 120; i++) this.stars.push([r(), r(), r() * 1.3 + 0.3, r() * 6.28]); }
  Storage.prototype.draw = function (ctx, w, h, t) {
    var g = ctx.createRadialGradient(w * 0.7, h * 0.45, 0, w * 0.7, h * 0.45, Math.max(w, h) * 0.8);
    g.addColorStop(0, '#5B3FD0'); g.addColorStop(0.45, '#24237E'); g.addColorStop(1, '#0E1036');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    this.stars.forEach(function (s) { ctx.fillStyle = 'rgba(255,255,255,' + (0.25 + 0.25 * Math.sin(t + s[3])) + ')'; ctx.beginPath(); ctx.arc(s[0] * w, s[1] * h, s[2], 0, 6.2832); ctx.fill(); });
    var mob = w < 600, s = mob ? h / 520 : h / 729;
    var px = mob ? w * 0.7 : w * 0.66, py = mob ? h * 0.5 + 250 * s : h * 0.54, pw = 230 * s, ph = 460 * s;
    ctx.fillStyle = 'rgba(255,255,255,.95)'; roundRect(ctx, px - pw / 2, py - ph / 2, pw, ph, 34 * s); ctx.fill();
    ctx.textAlign = 'left'; ctx.fillStyle = '#45474d'; ctx.font = '400 ' + (17 * s) + 'px "Google Sans Flex", Arial, sans-serif';
    var lx = px - pw / 2 + 24 * s; ctx.fillText('Storage', lx, py - ph / 2 + 80 * s);
    var bw = pw - 48 * s, by = py - ph / 2 + 98 * s;
    ctx.fillStyle = '#e6eaf0'; roundRect(ctx, lx, by, bw, 14 * s, 7 * s); ctx.fill();
    var k = reduce.matches ? 1 : (Math.sin(t * 0.5) + 1) / 2, fill = bw * (0.95 - 0.26 * k);
    var bg = ctx.createLinearGradient(lx, 0, lx + bw, 0); bg.addColorStop(0, '#8C7CFF'); bg.addColorStop(1, GOLD);
    ctx.fillStyle = bg; roundRect(ctx, lx, by, fill, 14 * s, 7 * s); ctx.fill();
    for (var i = 0; i < 5; i++) {
      var ry = by + 40 * s + i * 50 * s, gone = k * 5 > i + 0.3;
      ctx.fillStyle = '#f0f1f6'; roundRect(ctx, lx, ry, bw, 40 * s, 10 * s); ctx.fill();
      ctx.fillStyle = gone ? '#8a8d96' : '#121317'; ctx.font = '400 ' + (14 * s) + 'px "Google Sans Flex", Arial, sans-serif';
      ctx.textAlign = 'left'; ctx.fillText('Film ' + (i + 1), lx + 14 * s, ry + 25 * s);
      ctx.textAlign = 'right'; ctx.fillText(gone ? 'In Trash' : 'Selected', lx + bw - 14 * s, ry + 25 * s);
    }
    if (mob) orb(ctx, w * 0.24, h * 0.8, 30 * s, t); else orb(ctx, px + pw / 2 + 110 * s, py - ph / 2 + 70 * s, 36 * s, t);
  };

  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  var kinds = { cover: Cover, link: Link, storage: Storage };
  var scenes = [];
  Array.prototype.forEach.call(document.querySelectorAll('canvas[data-scene]'), function (c) {
    var S = kinds[c.getAttribute('data-scene')]; if (!S) return;
    scenes.push({ c: c, ctx: c.getContext('2d'), s: new S(), vis: true, w: 0, h: 0 });
  });
  function size(sc) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2), b = sc.c.getBoundingClientRect();
    sc.w = b.width; sc.h = b.height; sc.c.width = Math.max(1, Math.round(b.width * dpr)); sc.c.height = Math.max(1, Math.round(b.height * dpr));
    sc.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  var t0 = performance.now();
  function draw(sc, now) { if (!sc.w) return; sc.s.draw(sc.ctx, sc.w, sc.h, reduce.matches ? 3 : (now - t0) / 1000); }
  function redrawAll() { scenes.forEach(function (sc) { draw(sc, performance.now()); }); }
  scenes.forEach(size);
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { scenes.forEach(function (sc) { if (sc.c === e.target) sc.vis = e.isIntersecting; }); }); });
    scenes.forEach(function (sc) { io.observe(sc.c); });
  }
  var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { scenes.forEach(size); redrawAll(); onScroll(); }, 120); });
  function loop(now) { if (!reduce.matches) scenes.forEach(function (sc) { if (sc.vis) draw(sc, now); }); requestAnimationFrame(loop); }
  redrawAll();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redrawAll);
  if (reduce.addEventListener) reduce.addEventListener('change', redrawAll);
  requestAnimationFrame(loop);
  onScroll();
})();
