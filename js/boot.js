/* 首屏引导：主题、旧地址、外链安全基线。同步执行，早于样式表绘制，避免闪白与闪深。 */
(function () {
  var d = document.documentElement;

  /* ---------- Cookie 读写（首屏同步可用，无网络等待） ---------- */
  function getCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function setCookie(name, value, days) {
    var exp = new Date(Date.now() + (days || 30) * 864e5).toUTCString();
    document.cookie = name + '=' + encodeURIComponent(value) + '; path=/; expires=' + exp + '; SameSite=Lax';
  }
  window.qnCookie = { get: getCookie, set: setCookie };

  /* ---------- 主题：默认跟随系统，可显式锁定 ---------- */
  var pref = getCookie('qn_theme') || 'system';
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function effective(p) {
    if (p === 'light' || p === 'dark') return p;
    return mq && mq.matches ? 'dark' : 'light';
  }
  function apply(p) {
    pref = p || 'system';
    var t = effective(pref);
    d.setAttribute('data-theme', t);
    d.style.colorScheme = t;
    d.setAttribute('data-theme-pref', pref);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0B0C12' : '#9CC9EB');
  }
  apply(pref);

  window.qnTheme = {
    get: function () { return pref; },
    set: function (p) { setCookie('qn_theme', p, 365); apply(p); },
    effective: function () { return effective(pref); }
  };

  if (mq) {
    var onChange = function () { if (pref === 'system') apply('system'); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  /* ---------- 旧地址：#/xxx → /xxx（OAuth 回调的 hash 不动） ---------- */
  try {
    var h = location.hash || '';
    if (h.indexOf('#/') === 0 && h.indexOf('access_token') === -1 && h.indexOf('error_description') === -1) {
      var path = h.slice(1);
      history.replaceState(null, '', path + location.search);
    }
  } catch (e) { /* 忽略：不影响渲染 */ }

  /* ---------- 外链统一加 rel，避免 window.opener 泄漏 ---------- */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[target="_blank"]') : null;
    if (a && !a.rel) a.rel = 'noopener noreferrer';
  }, true);
})();
