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
  // 第二个参数是节点、字符串或数组时，按子节点处理（例如 h('div', list.map(...))）
  if (props && (props.nodeType || typeof props === 'string' || Array.isArray(props))) {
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
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;

  const inline = (s) => {
    const codes = [];
    let e = escText(s);
    // 行内代码先占位，避免内部符号被后续规则改写
    e = e.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0001${codes.length - 1}\u0001`; });
    e = e.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    e = e.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    e = e.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
      const u = safeUrl(String(href).replace(/&amp;/g, '&'), '#');
      return `<a href="${escAttr(u)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });
    return e.replace(/\u0001(\d+)\u0001/g, (_, n) => `<code>${codes[Number(n)] || ''}</code>`);
  };

  const isSpecial = (l) => /^\s*(#{1,6}\s|>|```|[-*+]\s|\d+\.\s|---\s*$|\|)/.test(l);

  while (i < lines.length) {
    const line = lines[i];

    // 围栏代码块
    if (/^\s*```/.test(line)) {
      const buf = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) { buf.push(lines[i]); i += 1; }
      if (i < lines.length) i += 1;
      out.push(`<pre><code>${escText(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // 标题
    const hm = line.match(/^\s*(#{1,6})\s+(.+)$/);
    if (hm) { out.push(`<h${hm[1].length}>${inline(hm[2])}</h${hm[1].length}>`); i += 1; continue; }

    // 分隔线
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) { out.push('<hr>'); i += 1; continue; }

    // 引用块
    if (/^\s*>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote>${inline(buf.join('\n')).replace(/\n/g, '<br>')}</blockquote>`);
      continue;
    }

    // 表格：首行含 |，次行为分隔行
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|')) { rows.push(cells(lines[i])); i += 1; }
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
        rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')
      }</tbody></table>`);
      continue;
    }

    // 列表（无序 / 有序，单层）
    const um = line.match(/^\s*([-*+])\s+(.+)$/);
    const om = line.match(/^\s*(\d+)\.\s+(.+)$/);
    if (um || om) {
      const ordered = Boolean(om);
      const items = [];
      while (i < lines.length) {
        const m = ordered ? lines[i].match(/^\s*\d+\.\s+(.+)$/) : lines[i].match(/^\s*[-*+]\s+(.+)$/);
        if (!m) break;
        items.push(`<li>${inline(m[1])}</li>`);
        i += 1;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }

    if (!line.trim()) { i += 1; continue; }

    // 段落：合并到空行或下一个块级语法
    const buf = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isSpecial(lines[i])) { buf.push(lines[i]); i += 1; }
    out.push(`<p>${inline(buf.join('\n')).replace(/\n/g, '<br>')}</p>`);
  }

  return out.join('');
}

/* 描述文本的 **强调**：先转义再处理，输出安全 HTML */
export function emphasis(text) {
  return escText(String(text ?? '')).replace(/\*\*(.+?)\*\*/g, '<strong class="em">$1</strong>');
}
