/* 成员页 */

import { h, avatar } from '../core/util.js?v=20261216s';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261216s';
import { serverInfo } from '../core/store.js?v=20261216s';
import { emptyBlock } from './common.js?v=20261216s';

async function livePlayers(addr, signal) {
  if (!addr) return null;
  try {
    const r = await fetch(`https://api.mcsrvstat.us/3/${encodeURIComponent(addr)}`, { cache: 'no-store', signal });
    if (!r.ok) throw new Error('bad');
    const j = await r.json();
    if (!j.online) return { online: false, names: [] };
    const names = (j.players && j.players.list ? j.players.list : []).map((x) => String(x).toLowerCase());
    return { online: true, names };
  } catch (e) {
    return null; // 未知
  }
}

export default {
  title: () => '成员',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      h('div.member-grid', ...Array.from({ length: 12 }, () => h('div.sk', { style: { height: '132px', borderRadius: '16px' } }))),
    );
  },

  async load(ctx) {
    const c = sb();
    const { data, error } = await withTimeout(
      c.from('profiles').select('id,username,avatar_url,status,is_developer,created_at')
        .neq('status', 'banned').order('created_at', { ascending: true }).limit(500),
      12000,
    );
    if (error) throw new Error(normalizeError(error));

    const srv = serverInfo();
    const live = await livePlayers(srv.address, ctx.signal);
    return { members: data || [], live };
  },

  render(el, data) {
    const { members, live } = data;

    if (!members.length) {
      return h('div',
        h('div.wrap', h('div.page-head', h('h1', '成员'), h('p', '已注册的玩家。'))),
        h('div.wrap', h('div.card', emptyBlock('还没有成员', '暂时没有可展示的注册用户。'))),
      );
    }

    const lower = live && live.online ? new Set(live.names) : null;

    return h('div',
      h('div.wrap',
        h('div.page-head',
          h('h1', '成员'),
          h('p', live === null ? '共 ' + members.length + ' 位成员，在线状态暂不可用。' : `共 ${members.length} 位成员，当前在线 ${live.online ? live.names.length : 0} 人。`),
        ),
      ),
      h('div.wrap', { style: { paddingBottom: '48px' } },
        h('div.member-grid', ...members.map((m) => {
          const name = String(m.username || '');
          let st = 'unknown';
          if (lower) st = lower.has(name.toLowerCase()) ? 'online' : 'offline';

          const av = avatar(m, 56);
          av.appendChild(h('span.st', { class: `st ${st}`, title: st === 'online' ? '在线' : st === 'offline' ? '离线' : '状态未知' }));

          const devBadge = m.is_developer
            ? h('span.dev-badge.dev-badge-sm', { title: '开发者账号' },
              h('span.dev-badge-icon', '</>'), '开发者')
            : null;

          return h('a.member', { href: `/profile/${m.id}`, 'data-link': '' },
            av,
            h('span.mn-row', h('span.mn', name), devBadge),
            h('span.small', { style: { fontSize: '11px' } },
              st === 'online' ? '在线' : st === 'offline' ? '离线' : '状态未知'),
          );
        })),
      ),
    );
  },
};
