/* 视图公共件 */

import { h, copyText, toast, toastErr, safeUrl, emphasis } from '../core/util.js?v=20261212g';

export function pageHead(title, sub, actions) {
  return h('div.wrap',
    h('div.page-head',
      h('div.row-between',
        h('div',
          h('h1', title),
          sub ? h('p', sub) : null,
        ),
        actions || null,
      ),
    ),
  );
}

export function emptyBlock(title, desc, action) {
  return h('div.empty',
    h('div.ei', h('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' },
      h('path', { d: 'M4 7h16M4 12h16M4 17h10' }))),
    h('h3', title),
    desc ? h('p', desc) : null,
    action || null,
  );
}

export function errorBlock(message, retry) {
  return h('div.empty',
    h('div.ei', '!'),
    h('h3', '加载失败'),
    h('p', message || '网络异常，请稍后重试'),
    retry ? h('button.btn.btn-primary', { type: 'button', onClick: retry }, '重试') : null,
  );
}

export function skList(n = 5, height = 72) {
  return h('div.wrap.sec',
    h('div.sk.sk-title'),
    ...Array.from({ length: n }, () => h('div.sk', { style: { height: `${height}px`, marginBottom: '10px', borderRadius: '16px' } })),
  );
}

export function skGrid(n = 6) {
  return h('div.wrap.sec',
    h('div.sk.sk-title'),
    h('div.grid-3', ...Array.from({ length: n }, () => h('div.sk.sk-card'))),
  );
}

export function copyButton(text, label = '复制', opts = {}) {
  const btn = h(`button.btn.${opts.kind || 'btn-ghost'}${opts.small === false ? '' : '.btn-sm'}`,
    { type: 'button' }, label);

  btn.addEventListener('click', async () => {
    const ok = await copyText(text);
    if (ok) {
      const old = btn.textContent;
      btn.textContent = '已复制';
      btn.classList.add('btn-soft');
      setTimeout(() => { btn.textContent = old; btn.classList.remove('btn-soft'); }, 1500);
    }
    // 复制失败时 copyText 内部已给出可手动选择的弹窗
  });
  return btn;
}

export function emphasisText(text) {
  const span = h('span');
  span.innerHTML = emphasis(text); // 内部已先转义
  return span;
}

export function externalLink(url, label, cls = 'btn btn-ghost btn-sm') {
  const safe = safeUrl(url, '');
  if (!safe) return h('span.badge', '未配置');
  return h(`a.${cls.split(' ').join('.')}`, { href: safe, target: '_blank', rel: 'noopener noreferrer' }, label);
}

export function statusBadge(kind, text) {
  const map = { ok: 'badge-ok', warn: 'badge-warn', danger: 'badge-danger', brand: 'badge-brand' };
  return h(`span.badge.${map[kind] || ''}`, text);
}

export function guard(err) {
  toastErr(err && err.message ? err.message : '操作失败');
}

export function formField(label, input, hint) {
  return h('div.field',
    h('label', label),
    input,
    hint ? h('span.hint', hint) : null,
  );
}

export function setFieldError(input, msg) {
  const field = input.closest('.field');
  if (!field) return;
  let err = field.querySelector('.err');
  if (!err) { err = h('span.err'); field.appendChild(err); }
  err.textContent = msg || '';
  if (msg) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

export function clearErrors(form) {
  form.querySelectorAll('.err').forEach((e) => { e.textContent = ''; });
  form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
}

export function loadingButton(btn, on) {
  if (on) {
    btn.dataset.label = btn.textContent;
    btn.disabled = true;
    btn.classList.add('is-loading');
    btn.replaceChildren(h('span.spin'), document.createTextNode('处理中'));
  } else {
    btn.disabled = false;
    btn.classList.remove('is-loading');
    btn.textContent = btn.dataset.label || '提交';
  }
}

export function toastOk(msg) { toast(msg, 'ok'); }
