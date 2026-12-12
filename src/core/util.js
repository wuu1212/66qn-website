/* 基础工具：DOM 构建、转义、时间、通知、弹窗、复制 */

/* ---------- 转义：四种上下文分离 ---------- */
export const escText = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export function safeUrl(u, fallback = '#') {
  const s = String(u ?? '').trim();
  if (!s) return fallback;
  return /^(https?:\/\/|mailto:|\/|#)/i.test(s) ? s : fallback;
}

/* ---------- DOM 构建：文本节点默认走 textContent ---------- */
const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set([
  'svg', 'path', 'circle', 'line', 'rect', 'polyline', 'polygon',
  'g', 'defs', 'use', 'ellipse', 'text', 'tspan', 'lineargradient', 'stop',
]);

function parseTag(tag) {
  const [name, ...cls] = tag.split('.');
  return { name: (name || 'div').toLowerCase(), cls: cls.join(' ') };
}

function applyProps(el, props) {
  const isSvg = el.namespaceURI === SVG_NS;

  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;

    if (k === 'class' || k === 'className') {
      const next = [el.getAttribute('class'), v].filter(Boolean).join(' ');
      el.setAttribute('class', next);
      continue;
    }
    if (k === 'style' && typeof v === 'object') { Object.assign(el.style, v); continue; }
    if (k === 'dataset') { Object.assign(el.dataset, v); continue; }
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v);
      continue;
    }
    if (k === 'html') { el.innerHTML = v; continue; }

    // SVG 的 fill/stroke/viewBox 等是只读访问器，必须走属性
    if (isSvg) { el.setAttribute(k, v === true ? '' : String(v)); continue; }

    if (k in el && k !== 'list' && k !== 'form' && k !== 'type') {
      try { el[k] = v; continue; } catch (e) { /* 只读属性回退到 setAttribute */ }
    }
    el.setAttribute(k, v === true ? '' : String(v));
  }
}

export function h(tag, props, ...children) {
  const { name, cls } = parseTag(tag);
  const el = SVG_TAGS.has(name)
    ? document.createElementNS(SVG_NS, name)
    : document.createElement(name);
  if (cls) el.setAttribute('class', cls);
  if (props && (props.nodeType || typeof props === 'string')) {
    children.unshift(props);
    props = null;
  }
  applyProps(el, props);
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(4)) {
    if (c === null || c === undefined || c === false || c === '') continue;
    el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const frag = (...children) => append(document.createDocumentFragment(), children);

export function clear(el) {
  el.replaceChildren();
  return el;
}

/* ---------- 时间 ---------- */
const pad = (n) => String(n).padStart(2, '0');

export function relTime(input) {
  if (!input) return '';
  const t = new Date(input).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Date.now() - t;
  if (diff < 0) return '刚刚';
  const m = Math.floor(diff / 6e4);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const hr = Math.floor(m / 60);
  if (hr < 24) return `${hr} 小时前`;
  const d = Math.floor(hr / 24);
  if (d < 30) return `${d} 天前`;
  return absTime(input);
}

export function absTime(input, withTime = true) {
  if (!input) return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
}

export function countdown(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

/* ---------- 通知 ---------- */
const TOAST_MAX = 4;

export function toast(msg, type = 'ok', ms = 3000) {
  const root = document.getElementById('toasts');
  if (!root) return;
  while (root.children.length >= TOAST_MAX) root.firstElementChild.remove();

  const el = h(`div.toast.toast-${type === 'error' || type === 'err' ? 'err' : 'ok'}`,
    h('span.toast-ico', type === 'error' || type === 'err' ? '!' : '✓'),
    h('span', String(msg ?? '')),
  );
  root.appendChild(el);
  const kill = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  };
  const timer = setTimeout(kill, ms);
  el.addEventListener('click', () => { clearTimeout(timer); kill(); });
}

export const toastErr = (m) => toast(m, 'error');

/* ---------- 弹窗 ---------- */
let openModal = null;

export function modal({ title, body, actions = [], wide = false, onClose }) {
  if (openModal) openModal.close();

  const root = document.getElementById('modal-root');
  const prevFocus = document.activeElement;

  const close = () => {
    if (!mask.isConnected) return;
    mask.remove();
    document.removeEventListener('keydown', onKey);
    openModal = null;
    if (prevFocus && prevFocus.focus) prevFocus.focus();
    if (onClose) onClose();
  };

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const f = box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])');
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const box = h(`div.modal${wide ? '.modal-wide' : ''}`, { role: 'dialog', 'aria-modal': 'true' },
    title ? h('h3', String(title)) : null,
    h('div.modal-body', body),
    actions.length ? h('div.modal-actions', actions.map((a) => h(
      `button.btn.${a.kind || 'btn-ghost'}${a.small ? '.btn-sm' : ''}`,
      { type: 'button', onClick: () => { if (a.onClick) a.onClick(close); else close(); } },
      a.label,
    ))) : null,
  );

  const mask = h('div.modal-mask', {
    onClick: (e) => { if (e.target === mask) close(); },
  }, box);

  root.appendChild(mask);
  document.addEventListener('keydown', onKey);
  openModal = { close };

  const focusable = box.querySelector('input,textarea,select,button');
  if (focusable) focusable.focus();
  return { close, box };
}

export function confirmDialog({ title = '确认操作', message, okText = '确认', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title,
      body: h('p', message),
      actions: [
        { label: '取消', kind: 'btn-ghost', onClick: (close) => { done = true; close(); resolve(false); } },
        { label: okText, kind: danger ? 'btn-danger' : 'btn-primary', onClick: (close) => { done = true; close(); resolve(true); } },
      ],
      onClose: () => { if (!done) resolve(false); },
    });
    return m;
  });
}

/* ---------- 复制 ---------- */
export async function copyText(text) {
  const val = String(text ?? '');
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (e) { /* 落到降级方案 */ }

  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, val.length);
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) return true;
  } catch (e) { /* 落到手动选择 */ }

  // 最终降级：给出可手动选择的文本
  modal({
    title: '请手动复制',
    body: h('div.stack',
      h('p.small', '当前浏览器不允许自动复制，请选中下面内容后按 Ctrl/⌘ + C。'),
      h('div.invite-box', h('span.code', val)),
    ),
    actions: [{ label: '知道了', kind: 'btn-primary' }],
  });
  return false;
}

/* ---------- 杂项 ---------- */
export function setSelect(el, value) {
  if (!el) return;
  try {
    el.value = value;
    if (el.value === value) return;
  } catch (e) { /* 部分环境 value 只读，走下面的兜底 */ }
  const opts = el.options ? Array.from(el.options) : [];
  opts.forEach((o) => { o.selected = o.value === value; });
}

export function debounce(fn, ms = 300) {
  let t = 0;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function num(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString('zh-CN') : '0';
}

export function initial(name) {
  const s = String(name ?? '').trim();
  return s ? s.slice(0, 1).toUpperCase() : '?';
}

export function avatar(user, size = 40) {
  const url = user && user.avatar_url ? safeUrl(user.avatar_url, '') : '';
  const el = h('div.avatar', { style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size / 2.6)}px` } });
  if (url) {
    const img = h('img', { src: url, alt: '', loading: 'lazy', width: size, height: size });
    img.addEventListener('error', () => { img.remove(); el.appendChild(document.createTextNode(initial(user.username))); }, { once: true });
    el.appendChild(img);
  } else {
    el.appendChild(document.createTextNode(initial(user && user.username)));
  }
  return el;
}

export function visitorId() {
  let v = window.qnCookie.get('qn_vid');
  if (!v) {
    v = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    window.qnCookie.set('qn_vid', v, 365);
  }
  return v;
}

/* 轻量 Markdown：先转义再变换，仅支持规格要求的语法 */
export function renderMarkdown(text) {
  const src = escText(String(text ?? ''));
  const blocks = src.split(/\n{2,}/);
  const out = [];
  let list = null;

  for (const raw of blocks) {
    const block = raw.trim();
    if (!block) continue;

    if (/^###\s/.test(block)) { out.push(`<h3>${block.replace(/^###\s/, '')}</h3>`); list = null; continue; }
    if (/^##\s/.test(block)) { out.push(`<h2>${block.replace(/^##\s/, '')}</h2>`); list = null; continue; }

    const lines = block.split('\n');
    if (lines.every((l) => /^\d+\.\s/.test(l.trim()))) {
      if (!list) { list = []; }
      list.push(...lines.map((l) => `<li>${l.trim().replace(/^\d+\.\s/, '')}</li>`));
      continue;
    }
    if (list) { out.push(`<ol>${list.join('')}</ol>`); list = null; }
    out.push(`<p>${block.replace(/\n/g, '<br>')}</p>`);
  }
  if (list) out.push(`<ol>${list.join('')}</ol>`);

  return out.join('').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

/* 描述文本的 **强调**：先转义再处理，输出安全 HTML */
export function emphasis(text) {
  return escText(String(text ?? '')).replace(/\*\*(.+?)\*\*/g, '<strong class="em">$1</strong>');
}
