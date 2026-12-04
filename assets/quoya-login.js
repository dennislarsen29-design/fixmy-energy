/* Quoya immersive sign-in (2026-12-04, per Dennis). Higgsfield "Quoya Dark/Light — Immersive Login" videos.
   1. Sign-in: the video (dark or light, following PvTheme) loops behind the frosted sign-in box.
   2. Loading: once the sign-in box hides, the same video keeps playing with a short list of what is loading.
      Each line ticks only when the portal calls QuoyaLogin.tick(key) for real data (no fake delays).
   3. Hand-off: when the dashboard has rendered, the energy core flies into Quoya's S.U.N. portrait (admin) or
      simply fades (everyone else), then the video stops and is removed. S.U.N. itself has no video.
   Reduced motion / Save-Data / 2G: the still image only. Never blocks sign-in; any error just removes the layer. */
(function () {
  var mode = 'other', st, vid, panel, list, core, started = false, ended = false, steps = [], done = {}, obs, endTimer;
  var conn = navigator.connection || {};
  var still = (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '');
  function theme() { try { return window.PvTheme ? PvTheme.effective() : 'dark'; } catch (e) { return 'dark'; } }
  function src(t) { return '/assets/video/quoya-' + t + '-' + (innerWidth <= 880 ? '854' : '1280') + '.mp4'; }
  function setTheme() {
    if (!st) return;
    var t = theme();
    st.className = 'q-stage q-' + t + (st.classList.contains('q-loading') ? ' q-loading' : '');
    st.style.backgroundImage = 'url(/assets/quoya-' + t + '-poster.jpg)';
    document.body.classList.toggle('q-imm-light', t === 'light');
    if (vid && !still && vid.dataset.t !== t) { vid.dataset.t = t; vid.classList.remove('on'); vid.src = src(t); vid.play().catch(function () {}); }
  }
  function build() {
    st = document.createElement('div'); st.id = 'qStage'; st.setAttribute('aria-hidden', 'true');
    st.innerHTML = '<video muted playsinline loop preload="auto"></video><div class="q-shade"></div><div class="q-core"></div>';
    document.body.insertBefore(st, document.body.firstChild);
    vid = st.querySelector('video'); core = st.querySelector('.q-core');
    vid.addEventListener('playing', function () { vid.classList.add('on'); });
    document.body.classList.add('q-imm');
    setTheme();
    // theme changes (device or the Auto/Light/Dark switch) swap the video
    new MutationObserver(setTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-pv-theme'] });
  }
  function showLoading() {
    if (started || ended) return; started = true;
    if (!st) build();
    st.classList.add('q-loading'); document.body.classList.add('q-loading-on');
    var admin = mode === 'admin';
    steps = admin ? [['signin', 'Signed in'], ['leads', 'Leads and jobs'], ['payments', 'Payments'], ['commissions', 'Commissions'], ['briefing', 'Your briefing']]
                  : [['signin', 'Signed in'], ['account', 'Your account'], ['ready', 'Your dashboard']];
    panel = document.createElement('div'); panel.className = 'q-panel'; panel.setAttribute('role', 'status');
    var hr = new Date().getHours();
    panel.innerHTML = '<p class="q-big">' + (hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening') + '</p><p class="q-sub">Quoya is getting your day ready.</p><ul class="q-steps">'
      + steps.map(function (s) { return '<li data-k="' + s[0] + '">' + s[1] + '</li>'; }).join('') + '</ul>';
    st.appendChild(panel); list = panel.querySelector('ul');
    Object.keys(done).forEach(function (k) { var li = list.querySelector('li[data-k="' + k + '"]'); if (li) li.classList.add('done'); });
    tick('signin'); markNow();
    // the dashboard replacing its "Loading..." placeholder = rendered
    var body = document.getElementById('dashBody');
    if (body) { obs = new MutationObserver(check); obs.observe(body, { childList: true, subtree: true }); setTimeout(check, 0); }
    endTimer = setTimeout(function () { finish(); }, 15000);   // never hold anyone behind the video
  }
  function markNow() { if (!list) return; var next = list.querySelector('li:not(.done)'); list.querySelectorAll('li').forEach(function (l) { l.classList.toggle('now', l === next); }); }
  function tick(k) { done[k] = 1; if (list) { var li = list.querySelector('li[data-k="' + k + '"]'); if (li) li.classList.add('done'); markNow(); } }
  function check() {
    var body = document.getElementById('dashBody'); if (!body) return;
    var txt = (body.textContent || '').trim();
    if (!txt || /^Loading[\w\s]*\.*$/.test(txt)) return;
    if (document.querySelector('.sun-brief')) { tick('briefing'); finish(); return; }
    if (mode !== 'admin') { tick('account'); tick('ready'); finish(); return; }
    // admin, but not S.U.N. (classic view or an error message): give S.U.N. a moment, then let go
    clearTimeout(window._qBriefWait); window._qBriefWait = setTimeout(finish, 2500);
  }
  function finish() {
    if (ended) return; ended = true;
    clearTimeout(endTimer); if (obs) obs.disconnect();
    if (!st) return;
    steps.forEach(function (s) { tick(s[0]); });
    var brief = document.querySelector('.sun-brief');
    var go = function () {
      st.classList.add('q-out'); document.body.classList.remove('q-imm', 'q-imm-light', 'q-loading-on');
      setTimeout(function () { try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch (e) {} if (st && st.parentNode) st.parentNode.removeChild(st); st = null; }, 800);
    };
    if (brief && !still) {
      try {
        var b = brief.getBoundingClientRect(), c = core.getBoundingClientRect();
        var size = Math.min(b.height * 0.8, 300), tx = b.right - size / 2 - b.width * 0.06, ty = b.top + b.height / 2;
        core.style.opacity = 1;
        requestAnimationFrame(function () {
          core.style.transition = 'transform .9s cubic-bezier(.6,0,.2,1), opacity .9s .2s';
          core.style.transform = 'translate(' + (tx - (c.left + c.width / 2)) + 'px,' + (ty - (c.top + c.height / 2)) + 'px) scale(' + (size / c.width) + ')';
          if (panel) panel.style.opacity = 0;
          setTimeout(function () { core.style.opacity = 0; go(); }, 500);
        });
      } catch (e) { go(); }
    } else go();
  }
  function init() {
    try {
      var box = document.getElementById('loginBox'); if (!box) return;
      var hidden = getComputedStyle(box).display === 'none';
      if (!hidden) build();
      // sign-in box hiding (manual or auto sign-in) = the loading phase starts
      new MutationObserver(function () { if (box.style.display === 'none') showLoading(); }).observe(box, { attributes: true, attributeFilter: ['style'] });
      if (hidden && document.getElementById('dashboard') && getComputedStyle(document.getElementById('dashboard')).display !== 'none') showLoading();
    } catch (e) { if (st && st.parentNode) st.parentNode.removeChild(st); }
  }
  window.QuoyaLogin = { mode: function (m) { mode = m; }, tick: function (k) { try { tick(k); } catch (e) {} }, finish: function () { try { finish(); } catch (e) {} } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
