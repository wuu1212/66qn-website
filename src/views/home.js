/* 首页 */

import { h } from '../core/util.js?v=20261218b';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261218b';
import { state, loadSite, siteText, serverInfo } from '../core/store.js?v=20261218b';
import { startPoll, stopPoll } from '../core/polls.js?v=20261218b';
import { copyButton } from './common.js?v=20261218b';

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
  // 首页标题即站点主标题：关键词前置，品牌与定位在后
  title: () => '66QN 我的世界服务器｜Minecraft Java 版公益服 · 创新探索',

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
        row('版本', h('dd', srv.version || '—')),
        row('在线人数', h('dd', h('span.small', { style: { fontWeight: 400, color: 'var(--text-3)' } }, '检测中…'))),
        row('备注', h('dd', { style: { fontWeight: 400, fontSize: '13px', textAlign: 'right', maxWidth: '18ch' } }, srv.motd || '正在获取服务器状态')),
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
    const mascot = h('div.hero-mascot',
      h('img', {
        src: '/assets/xiaon.webp?v=20261218b',
        alt: '66QN 服务器拟人形象小N',
        width: 220,
        height: 220,
        loading: 'eager',
        decoding: 'async',
        fetchpriority: 'high',
      }),
      h('div.hero-hello',
        h('span.hello-tag', '小N'),
        h('p', '欢迎来到66QN服务器', h('br'), '我是小N'),
      ),
    );

    const hero = h('section.hero',
      h('div.wrap.hero-inner',
        h('div.hero-copy',
          h('span.badge.badge-brand', srv.edition),
          h('h1', { style: { marginTop: '16px' } },
            t.title,
            h('br'),
            lead ? h('span.grad', lead) : null,
          ),
          h('p.hero-sub', rest || t.slogan),
          h('p.hero-intro', '66QN 是一个长期稳定的 Minecraft Java 版公益服务器，主打创新探索与自由建造。你可以从生存起步，逐步搭建自己的基地，也可以和群友一起参与活动、记录建筑与地标。'),
          h('div.hero-actions',
            h('a.btn.btn-primary.btn-lg', { href: '/download', 'data-link': '' }, '下载客户端'),
            h('a.btn.btn-ghost.btn-lg', {
              href: state.user ? '/bind' : '/login?next=/bind',
              'data-link': '',
            }, state.user ? '绑定 QNID' : '登录并绑定 QNID'),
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
        h('div.hero-side', mascot, statusCard),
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

    /* ---- 加入我们 ---- */
    const links = h('section.sec.sec-alt',
      h('div.wrap',
        h('div.sec-head',
          h('h2', '加入我们'),
          h('p', '加入社群、关注动态、浏览地标。'),
        ),
        h('div.link-cards',
          linkCard('QQ 群', '加入交流群', t.qq, 'qq',
            'M12 3.2c-4.9 0-8.9 3.4-8.9 7.6 0 2.2 1.1 4.2 2.8 5.6L5.3 20l3.9-1.7c.9.2 1.8.3 2.8.3 4.9 0 8.9-3.4 8.9-7.6S16.9 3.2 12 3.2z', true),
          linkCard('哔哩哔哩', '视频与直播', t.bilibili, 'bili',
            'M4 8.5h16a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17v-7A1.5 1.5 0 0 1 4 8.5zM8 3l3 3M16 3l-3 3', false),
          linkCard('地标总览', '查看建筑地图', t.landmarks, 'map',
            'M3 6.5 9 3.5l6 3 6-3v14l-6 3-6-3-6 3zM9 3.5v14M15 6.5v14', false),
        ),
      ),
    );

    return h('div', hero, featureSec, links);
  },

  dispose() {
    stopPoll(POLL_KEY);
  },
};

function linkCard(title, desc, url, kind, pathD, filled = false) {
  const safe = /^(https?:\/\/|\/)/i.test(String(url || '')) ? url : '#';
  return h('a.link-card', { href: safe, target: '_blank', rel: 'noopener noreferrer' },
    h(`span.lc-ico.solid.${kind}`,
      h('svg', {
        width: 22,
        height: 22,
        viewBox: '0 0 24 24',
        fill: filled ? 'currentColor' : 'none',
        stroke: filled ? 'none' : 'currentColor',
        'stroke-width': 1.9,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }, h('path', { d: pathD })),
    ),
    h('div',
      h('div.lc-t', title),
      h('div.lc-d', desc),
    ),
    h('span.lc-arrow', '→'),
  );
}

async function copyButtonClick(text) {
  const { copyText } = await import('../core/util.js?v=20261218b');
  return copyText(text);
}
