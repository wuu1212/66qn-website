/* 首页 */

import { h } from '../core/util.js';
import { sb, withTimeout, normalizeError } from '../core/http.js';
import { state, loadSite, siteText, serverInfo } from '../core/store.js';
import { startPoll, stopPoll } from '../core/polls.js';
import { copyButton } from './common.js';

const POLL_KEY = 'home-status';

async function fetchLive(addr, signal) {
  try {
    const r = await fetch(`https://api.mcsrvstat.us/3/${encodeURIComponent(addr)}`, { cache: 'no-store', signal });
    if (r.ok) {
      const j = await r.json();
      return {
        online: Boolean(j.online),
        players: Number(j.players && j.players.online) || 0,
        version: j.version || '',
        motd: (j.motd && j.motd.clean ? j.motd.clean.join(' ') : ''),
      };
    }
  } catch (e) { /* 落到备用接口 */ }

  const r2 = await fetch(`https://api.mcstatus.io/v2/status/java/${encodeURIComponent(addr)}`, { cache: 'no-store', signal });
  if (!r2.ok) throw new Error('状态接口不可用');
  const j2 = await r2.json();
  return {
    online: Boolean(j2.online),
    players: Number(j2.players && j2.players.online) || 0,
    version: (j2.version && j2.version.name) || '',
    motd: (j2.motd && j2.motd.clean) || '',
  };
}

function row(dt, dd) {
  return h('div.status-row', h('dt', dt), dd);
}

export default {
  title: () => '首页',

  skeleton() {
    return h('div',
      h('div.wrap', { style: { paddingTop: '64px' } },
        h('div.sk.sk-hero'),
      ),
      h('div.wrap.sec',
        h('div.grid-3', ...Array.from({ length: 6 }, () => h('div.sk.sk-card'))),
      ),
    );
  },

  async load(ctx) {
    await loadSite();
    const c = sb();
    const { data, error } = await withTimeout(
      c.from('game_features').select('id,title,description,sort_order,enabled')
        .eq('enabled', true).order('sort_order', { ascending: true }).limit(12),
      12000,
    );
    if (error) throw new Error(normalizeError(error));
    return { features: data || [] };
  },

  render(el, data, ctx) {
    const t = siteText();
    const srv = serverInfo();
    const sloganParts = String(t.slogan).split('·');
    const lead = (sloganParts[0] || '').trim();
    const rest = sloganParts.slice(1).join('·').trim();

    /* ---- 状态卡 ---- */
    const statusBody = h('div.status-rows');
    const statusHead = h('div.sc-head',
      h('h3', '服务器状态'),
      h('span.badge', { id: 'st-badge' }, h('span.dot'), '检测中'),
    );
    const statusCard = h('div.glass.status-card', statusHead, statusBody);

    function paintLoading() {
      statusBody.replaceChildren(
        row('版本', h('dd', h('span.sk.sk-line', { style: { width: '70px', margin: 0 } }))),
        row('在线人数', h('dd', h('span.sk.sk-line', { style: { width: '90px', margin: 0 } }))),
        row('备注', h('dd', h('span.sk.sk-line', { style: { width: '130px', margin: 0 } }))),
      );
      const b = statusHead.querySelector('.badge');
      b.className = 'badge';
      b.replaceChildren(h('span.dot'), '检测中');
    }

    function paintOk(live) {
      statusBody.replaceChildren(
        row('版本', h('dd', live.version || srv.version || '未知')),
        row('在线人数', h('dd.big',
          String(live.players),
          h('span.small', { style: { fontWeight: '400', color: 'var(--text-3)' } }, ` / ${srv.maxPlayers}`),
        )),
        row('备注', h('dd', { style: { fontWeight: '400', fontSize: '13px', textAlign: 'right', maxWidth: '18ch' } }, live.motd || srv.motd || '—')),
      );
      const b = statusHead.querySelector('.badge');
      b.className = live.online ? 'badge badge-ok' : 'badge';
      b.replaceChildren(h('span.dot', { class: live.online ? 'dot dot-live' : 'dot' }), live.online ? '在线' : '离线');
    }

    function paintFail(msg) {
      statusBody.replaceChildren(
        row('版本', h('dd', srv.version || '—')),
        row('在线人数', h('dd', h('span.small', { style: { fontWeight: 400 } }, '获取失败'))),
        row('备注', h('dd', { style: { fontWeight: 400, fontSize: '13px', textAlign: 'right', maxWidth: '20ch' } }, srv.motd || '—')),
      );
      const b = statusHead.querySelector('.badge');
      b.className = 'badge badge-warn';
      b.replaceChildren(h('span.dot'), '获取失败');
      statusCard.title = msg || '';
    }

    async function refresh() {
      if (!srv.address) { paintFail('未配置服务器地址'); return; }
      try {
        const live = await fetchLive(srv.address, ctx.signal);
        paintOk(live);
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        paintFail(e && e.message);
      }
    }

    paintLoading();
    // 渲染已提交后再取数：先出界面，后填数据，避免白屏
    setTimeout(() => {
      refresh();
      startPoll(POLL_KEY, refresh, 30000);
    }, 0);

    /* ---- 主视觉 ---- */
    const hero = h('section.hero',
      h('div.wrap.hero-inner',
        h('div',
          h('span.badge.badge-brand', srv.edition),
          h('h1', { style: { marginTop: '16px' } },
            t.title,
            h('br'),
            lead ? h('span.grad', lead) : null,
          ),
          h('p.hero-sub', rest || t.slogan),
          h('div.hero-actions',
            h('a.btn.btn-primary.btn-lg', { href: '/download', 'data-link': '' }, '下载客户端'),
            h('a.btn.btn-ghost.btn-lg', { href: '/announce', 'data-link': '' }, '查看公告'),
          ),
          srv.address
            ? h('div.term',
              h('span.prompt', '$'),
              h('code', srv.address),
              h('span.term-copy', { role: 'button', tabindex: '0', id: 'copy-addr' }, '复制'),
            )
            : h('div.term', h('span.prompt', '!'), h('code', '服务器地址尚未配置')),
          h('div.hero-meta',
            h('span', 'Java 版'),
            h('span', `最大 ${srv.maxPlayers} 人`),
            srv.version ? h('span', srv.version) : null,
          ),
        ),
        statusCard,
      ),
    );

    // 终端复制：失败降级为手动选择
    const copyEl = hero.querySelector('#copy-addr');
    if (copyEl) {
      const doCopy = async () => {
        const ok = await copyButtonClick(srv.address);
        if (ok) { copyEl.textContent = '已复制'; setTimeout(() => { copyEl.textContent = '复制'; }, 1500); }
      };
      copyEl.addEventListener('click', doCopy);
      copyEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doCopy(); } });
    }

    /* ---- 玩法特色 ---- */
    const features = data.features || [];
    const featureSec = h('section.sec',
      h('div.wrap',
        h('div.sec-head',
          h('h2', '玩法特色'),
          h('p', '服务器当前启用的玩法模块，按后台排序展示。'),
        ),
        features.length
          ? h('div.grid-3', ...features.map((f, i) => h('div.card.card-hover.feature',
            h('div.fi', String(i + 1).padStart(2, '0')),
            h('h3', f.title),
            h('p', f.description || ''),
          )))
          : h('div.card', h('div.empty',
            h('h3', '暂无玩法说明'),
            h('p', '管理员还没有配置玩法特色。'),
          )),
      ),
    );

    /* ---- 友情链接 ---- */
    const links = h('section.sec.sec-alt',
      h('div.wrap',
        h('div.sec-head',
          h('h2', '找到我们'),
          h('p', '加入社群、关注动态、浏览地标。'),
        ),
        h('div.link-cards',
          linkCard('QQ 群', '加入交流群', t.qq, 'M21 11.5a8.4 8.4 0 0 1-9 8.4L3 21l1.1-3.3A8.4 8.4 0 1 1 21 11.5z'),
          linkCard('哔哩哔哩', '视频与直播', t.bilibili, 'M4 6h16v12H4zM8 3v3M16 3v3'),
          linkCard('地标总览', '查看建筑地图', t.landmarks, 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z'),
        ),
      ),
    );

    return h('div', hero, featureSec, links);
  },

  dispose() {
    stopPoll(POLL_KEY);
  },
};

function linkCard(title, desc, url, path) {
  const safe = /^(https?:\/\/|\/)/i.test(String(url || '')) ? url : '#';
  return h('a.link-card', { href: safe, target: '_blank', rel: 'noopener noreferrer' },
    h('span.lc-ico', h('svg', { width: 19, height: 19, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      h('path', { d: path }))),
    h('div',
      h('div.lc-t', title),
      h('div.lc-d', desc),
    ),
    h('span.lc-arrow', '→'),
  );
}

async function copyButtonClick(text) {
  const { copyText } = await import('../core/util.js');
  return copyText(text);
}
