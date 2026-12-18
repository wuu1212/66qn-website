/* 路由：History API、单次 DOM 提交、骨架延迟、路由令牌 */

import { h, toastErr } from './util.js?v=20261218b';
import { stopAllPolls } from './polls.js?v=20261218b';

const routes = [];
let current = null;      // { view, dispose }
let token = 0;
let controller = null;
let navHandler = null;

export function defineRoutes(list) {
  for (const r of list) routes.push(r);
}

function compile(path) {
  const keys = [];
  let p = path.replace(/\/+$/, '');
  if (!p) p = '/';

  // 先转义正则元字符，再把 :param 换成捕获组
  let out = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  out = out.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; });

  return { re: new RegExp(`^${out}$`), keys };
}

function match(pathname) {
  const p = pathname.replace(/\/+$/, '') || '/';
  for (const r of routes) {
    const { re, keys } = r._c || (r._c = compile(r.path));
    const m = p.match(re);
    if (m) {
      const params = {};
      keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
  }
  return null;
}

export function currentPath() {
  return location.pathname.replace(/\/+$/, '') || '/';
}

/* 骨架：延迟 120ms 出现，出现后至少停留 300ms，避免「闪一下」 */
function skeletonStage(el, view, ctx) {
  let shown = false;
  let shownAt = 0;
  // 首屏 index.html 已内联静态内容：加载期间保留，不要用骨架屏把它盖掉
  const hasStatic = el.getAttribute('data-static') === '1';
  const timer = setTimeout(() => {
    if (!el.isConnected || hasStatic) return;
    shown = true;
    shownAt = Date.now();
    try {
      const sk = view.skeleton ? view.skeleton(ctx) : h('div.wrap.sec', h('div.sk.sk-hero'));
      el.replaceChildren(sk);
    } catch (e) { /* 骨架异常不阻断 */ }
  }, 120);

  return {
    cancel: () => clearTimeout(timer),
    async settle(fn) {
      clearTimeout(timer);
      if (shown) {
        const rest = 300 - (Date.now() - shownAt);
        if (rest > 0) await new Promise((r) => setTimeout(r, rest));
      }
      fn();
    },
  };
}

function commit(fn) {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && !reduce) {
    try { document.startViewTransition(fn); return; } catch (e) { /* 回退 */ }
  }
  fn();
}

function errorView(ctx, err, retry) {
  return h('div.wrap.sec',
    h('div.empty',
      h('div.ei', '!'),
      h('h3', '加载失败'),
      h('p', err && err.message ? err.message : '网络异常，请稍后重试'),
      h('button.btn.btn-primary', { type: 'button', onClick: retry }, '重试'),
    ),
  );
}

export async function navigate(to, opts = {}) {
  const url = new URL(to, location.origin);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const search = url.search;

  if (opts.replace) history.replaceState({}, '', path + search);
  else if (path + search !== location.pathname + location.search) history.pushState({}, '', path + search);

  await render(path, search, opts);
}

export async function render(path, search = location.search, opts = {}) {
  const myToken = ++token;

  // 上一个视图清理
  stopAllPolls();
  if (current && current.dispose) { try { current.dispose(); } catch (e) { /* ignore */ } }
  current = null;

  if (controller) controller.abort();
  controller = new AbortController();

  const el = document.getElementById('view');
  if (!el) return;

  const found = match(path);
  const route = found ? found.route : null;
  const params = found ? found.params : {};
  const query = Object.fromEntries(new URLSearchParams(search));

  highlight(path);
  closeDrawer();
  window.scrollTo(0, 0);

  if (!route) {
    const v = (await import('../views/notfound.js?v=20261218b')).default;
    current = { view: v, dispose: null };
    commit(() => { el.removeAttribute('data-static'); el.replaceChildren(v.render(el, {}, { params, query, navigate, path })); });
    document.title = '页面不存在 · 66qn';
    return;
  }

  const view = route.view;
  const ctx = { params, query, navigate, path, search, signal: controller.signal, opts };
  const stage = skeletonStage(el, view, ctx);

  try {
    const data = view.load ? await view.load(ctx) : null;
    if (myToken !== token) return;             // 过期响应直接丢弃

    await stage.settle(() => {
      if (myToken !== token) return;
      commit(() => {
        const node = view.render(el, data, ctx);
        el.removeAttribute('data-static');
        if (node) el.replaceChildren(node);
      });
      // 标题后缀带上关键词：路由标题在前（便于识别），品牌与定位在后（便于收录）；
      // 首页标题本身已含品牌与关键词，不再重复拼接
      if (view.title) {
        const t = String(view.title(data, ctx));
        document.title = t.includes('66QN') ? t : `${t} · 66QN 我的世界服务器`;
      }
    });

    current = { view, dispose: view.dispose ? () => view.dispose(ctx) : null };
    document.documentElement.dataset.route = path;
    if (navHandler) navHandler(path);
  } catch (err) {
    if (myToken !== token) return;
    stage.cancel();
    const msg = err && err.name === 'AbortError' ? '已取消' : (err && err.message) || '网络异常';
    if (err && err.name !== 'AbortError') {
      commit(() => { el.removeAttribute('data-static'); el.replaceChildren(errorView(ctx, { message: msg }, () => render(path, search))); });
    }
  }
}

function highlight(path) {
  const base = '/' + (path.split('/')[1] || '');
  document.querySelectorAll('.nav-links a,.drawer-links a').forEach((a) => {
    const r = a.getAttribute('data-route');
    a.classList.toggle('active', r === base || (base === '/' && r === '/'));
  });
}

/* ---------- 移动抽屉 ---------- */
export function openDrawer() {
  const d = document.getElementById('drawer');
  const m = document.getElementById('drawer-mask');
  const b = document.getElementById('burger');
  if (!d || !m) return;
  d.hidden = false; m.hidden = false;
  if (b) b.setAttribute('aria-expanded', 'true');
  document.body.style.overflow = 'hidden';
}

export function closeDrawer() {
  const d = document.getElementById('drawer');
  const m = document.getElementById('drawer-mask');
  const b = document.getElementById('burger');
  if (!d || !m) return;
  d.hidden = true; m.hidden = true;
  if (b) b.setAttribute('aria-expanded', 'false');
  document.body.style.overflow = '';
}

/* ---------- 启动 ---------- */
export function boot(onNav, initialPath) {
  navHandler = onNav;

  // 404.html 兜底：/?p=/download
  const q = new URLSearchParams(location.search);
  if (q.has('p')) {
    const target = q.get('p') || '/';
    history.replaceState({}, '', target + (q.has('q') ? `?${q.get('q')}` : ''));
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest ? e.target.closest('a[data-link]') : null;
    if (!a) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const href = a.getAttribute('href');
    if (!href || href.startsWith('http') || href.startsWith('mailto:')) return;
    e.preventDefault();
    navigate(href);
  });

  window.addEventListener('popstate', () => { render(currentPath(), location.search); });

  render(initialPath || currentPath(), location.search);
}
