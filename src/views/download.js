/* 下载页 */

import { h, emphasis, safeUrl } from '../core/util.js?v=20261212g';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261212g';
import { emptyBlock } from './common.js?v=20261212g';

function descNode(text) {
  const p = h('p.item-desc');
  p.innerHTML = emphasis(text); // 先转义再处理 **强调**
  return p;
}

function tagList(tags) {
  const arr = String(tags || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!arr.length) return null;
  return h('div.tag-list', ...arr.map((t) => h('span.tag', t)));
}

export default {
  title: () => '下载',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      ...Array.from({ length: 3 }, () => h('div.sk', { style: { height: '96px', marginBottom: '10px', borderRadius: '16px' } })),
      h('div.sk.sk-title', { style: { marginTop: '32px' } }),
      ...Array.from({ length: 3 }, () => h('div.sk', { style: { height: '76px', marginBottom: '10px', borderRadius: '16px' } })),
    );
  },

  async load() {
    const c = sb();
    const [l, m] = await Promise.all([
      withTimeout(c.from('launchers').select('*').eq('enabled', true).order('sort_order', { ascending: true }), 12000),
      withTimeout(c.from('mods').select('*').eq('enabled', true).order('sort_order', { ascending: true }), 12000),
    ]);
    if (l.error) throw new Error(normalizeError(l.error));
    if (m.error) throw new Error(normalizeError(m.error));
    return { launchers: l.data || [], mods: m.data || [] };
  },

  render(el, data) {
    const { launchers, mods } = data;

    const launcherSec = h('section.sec',
      h('div.wrap',
        h('div.sec-head',
          h('h2', '启动器'),
          h('p', '选择任意启动器均可进入服务器；除 QNCL 启动器外，其余均为第三方作品，本站仅提供跳转。'),
        ),
        launchers.length
          ? h('div.list', ...launchers.map((l) => h('div.item',
            h('div.item-main',
              h('div.item-title', l.name, l.subtitle ? h('span.badge', l.subtitle) : null),
              descNode(l.description),
              tagList(l.tags),
            ),
            h('div.item-actions',
              h('a.btn.btn-primary.btn-sm', {
                href: safeUrl(l.url, '#'), target: '_blank', rel: 'noopener noreferrer',
              }, '下载'),
            ),
          )))
          : h('div.card', emptyBlock('暂无启动器', '管理员还没有上架启动器。')),
      ),
    );

    const modSec = h('section.sec.sec-alt',
      h('div.wrap',
        h('div.sec-head',
          h('h2', '服务器模组'),
          h('p', '可选安装，按需下载。资源刚更新时若未看到新版本，请稍后刷新页面。'),
        ),
        mods.length
          ? h('div.list', ...mods.map((m) => h('div.item',
            h('div.item-main',
              h('div.item-title', m.name, m.version ? h('span.badge.badge-brand', `v${m.version}`) : null),
              descNode(m.description),
            ),
            h('div.item-actions',
              h('a.btn.btn-ghost.btn-sm', {
                href: safeUrl(m.url, '#'), target: '_blank', rel: 'noopener noreferrer',
              }, '下载'),
            ),
          )))
          : h('div.card', emptyBlock('暂无模组', '管理员还没有上架模组。')),
      ),
    );

    return h('div',
      h('div.wrap',
        h('div.page-head',
          h('h1', '下载'),
          h('p', '客户端与服务器模组都在这里。若刚上传的资源没有出现，请稍后刷新。'),
        ),
      ),
      launcherSec,
      modSec,
      h('div.wrap', { style: { paddingBottom: '24px' } },
        h('p.small', '免责声明：除 QNCL 启动器外，本站列出的其他启动器及服务器模组均为第三方资源，本站仅提供跳转服务；不参与其开发、托管、分发与更新，也不对内容准确性、安全性、可用性及版权作出保证。相关责任由资源提供方承担，下载与使用风险由使用者自行承担。'),
      ),
    );
  },
};
