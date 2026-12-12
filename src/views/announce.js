/* 公告：列表 + 详情 */

import { h, relTime, absTime, renderMarkdown, avatar, visitorId } from '../core/util.js?v=20261212d';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261212d';
import { state } from '../core/store.js?v=20261212d';
import { emptyBlock, statusBadge } from './common.js?v=20261212d';

export const CATEGORIES = [
  { key: '', label: '全部' },
  { key: 'announcement', label: '公告' },
  { key: 'guide', label: '教程' },
  { key: 'changelog', label: '更新' },
  { key: 'general', label: '综合' },
];

const CAT_LABEL = {
  announcement: '公告', guide: '教程', changelog: '更新', general: '综合',
  build: '建筑', discussion: '讨论',
};

export function catLabel(key) {
  return CAT_LABEL[key] || '综合';
}

function summaryOf(text, n = 110) {
  return String(text || '')
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/\*\*/g, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);
}

async function fetchAuthors(ids) {
  const uniq = [...new Set(ids)].filter(Boolean);
  if (!uniq.length) return {};
  try {
    const { data } = await withTimeout(
      sb().from('profiles').select('id,username,avatar_url').in('id', uniq), 10000,
    );
    const map = {};
    (data || []).forEach((p) => { map[p.id] = p; });
    return map;
  } catch (e) { return {}; }
}

/* ---------------- 列表 ---------------- */
export const list = {
  title: () => '公告',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      ...Array.from({ length: 5 }, () => h('div.sk', { style: { height: '92px', marginBottom: '10px', borderRadius: '16px' } })),
    );
  },

  async load() {
    const { data, error } = await withTimeout(
      sb().from('posts')
        .select('id,user_id,title,content,category,is_pinned,status,created_at')
        .eq('status', 'published')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(100),
      12000,
    );
    if (error) throw new Error(normalizeError(error));
    const authors = await fetchAuthors((data || []).map((p) => p.user_id));
    return { posts: data || [], authors };
  },

  render(el, data, ctx) {
    const all = data.posts;
    const body = h('div.list');
    const chips = h('div.filter-bar');

    let active = ctx.query.cat && CATEGORIES.some((c) => c.key === ctx.query.cat) ? ctx.query.cat : '';

    function paint() {
      const listData = active ? all.filter((p) => (p.category || 'general') === active) : all;
      body.replaceChildren();

      if (!listData.length) {
        body.appendChild(h('div.card', emptyBlock(
          active ? '该分类下暂无公告' : '暂无公告',
          active ? '换个分类看看，或查看全部公告。' : '管理员还没有发布公告。',
        )));
        return;
      }

      for (const p of listData) {
        const author = data.authors[p.user_id] || { username: '管理员' };
        body.appendChild(h('a.post-row' + (p.is_pinned ? '.pinned' : ''), { href: `/announce/${p.id}`, 'data-link': '' },
          h('div.pr-main',
            h('div.pr-title',
              p.is_pinned ? statusBadge('brand', '置顶') : null,
              p.title,
            ),
            h('div.pr-sum', summaryOf(p.content)),
            h('div.pr-meta',
              h('span', catLabel(p.category)),
              h('span', '·'),
              h('span', author.username || '管理员'),
            ),
          ),
          h('span.pr-time', relTime(p.created_at)),
        ));
      }
    }

    for (const c of CATEGORIES) {
      const chip = h('button.chip', { type: 'button', 'aria-pressed': String(c.key === active) }, c.label);
      chip.addEventListener('click', () => {
        active = c.key;
        chips.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', 'false'));
        chip.setAttribute('aria-pressed', 'true');
        paint(); // 本地过滤，不重新请求
      });
      chips.appendChild(chip);
    }

    paint();

    return h('div',
      h('div.wrap',
        h('div.page-head',
          h('div.row-between',
            h('div',
              h('h1', '公告'),
              h('p', '服务器公告、教程与更新记录。'),
            ),
            state.isAdmin
              ? h('a.btn.btn-primary', { href: '/admin/announce', 'data-link': '' }, '发布公告')
              : null,
          ),
        ),
      ),
      h('div.wrap', { style: { paddingBottom: '24px' } }, chips, body),
      h('div.wrap', { style: { paddingBottom: '48px' } },
        h('p.small', '本站不支持评论与点赞（历史功能已下线），与“私信已下线”口径一致。'),
      ),
    );
  },
};

/* ---------------- 详情 ---------------- */
export const detail = {
  title: (data) => (data && data.post ? data.post.title : '公告'),

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title', { style: { width: '62%', height: '38px' } }),
      ...Array.from({ length: 7 }, (_, i) => h('div.sk.sk-line', { style: { width: i % 3 === 2 ? '72%' : '100%' } })),
    );
  },

  async load(ctx) {
    const id = ctx.params.id;
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { post: null };

    const { data, error } = await withTimeout(
      sb().from('posts')
        .select('id,user_id,title,content,category,is_pinned,status,created_at,updated_at,view_count')
        .eq('id', id).maybeSingle(),
      12000,
    );
    if (error && error.code !== 'PGRST116') throw new Error(normalizeError(error));
    if (!data || data.status !== 'published') return { post: null };

    const authors = await fetchAuthors([data.user_id]);
    return { post: data, author: authors[data.user_id] || { username: '管理员' } };
  },

  render(el, data, ctx) {
    if (!data.post) {
      return h('div.wrap.sec',
        h('div.card', emptyBlock('公告不存在或已下线', '这条公告可能已被删除或隐藏。',
          h('a.btn.btn-primary', { href: '/announce', 'data-link': '' }, '返回公告列表'))),
      );
    }

    const p = data.post;
    const author = data.author;

    // 阅读量上报：非阻塞、30 分钟内去重、失败不影响页面
    reportRead(p.id);

    const av = avatar(author, 32);
    const body = h('div.md');
    body.innerHTML = renderMarkdown(p.content); // 内部先转义再变换

    return h('div',
      h('div.wrap.wrap-narrow',
        h('div.page-head',
          h('div.row', { style: { gap: '8px', marginBottom: '12px', flexWrap: 'wrap' } },
            p.is_pinned ? statusBadge('brand', '置顶') : null,
            h('span.badge', catLabel(p.category)),
          ),
          h('h1', p.title),
          h('div.row', { style: { marginTop: '16px', gap: '10px' } },
            av,
            h('div',
              h('div', { style: { fontSize: '13px', fontWeight: '500' } }, author.username || '管理员'),
              h('div', { style: { fontSize: '12px', color: 'var(--text-3)' } }, absTime(p.created_at)),
            ),
            state.isAdmin
              ? h('a.btn.btn-ghost.btn-sm', { href: `/admin/announce?id=${p.id}`, 'data-link': '', style: { marginLeft: 'auto' } }, '编辑这条公告')
              : null,
          ),
        ),
        h('div.card', body),
        h('div', { style: { marginTop: '20px' } },
          h('a.btn.btn-ghost.btn-sm', { href: '/announce', 'data-link': '' }, '← 返回公告列表'),
        ),
        h('p.small', { style: { marginTop: '24px' } },
          '本站不支持评论与点赞（历史功能已下线），与“私信已下线”口径一致。'),
      ),
      h('div', { style: { height: '48px' } }),
    );
  },
};

function reportRead(id) {
  const key = `qn_rv_${id}`;
  const last = Number(window.qnCookie.get(key) || 0);
  if (last && Date.now() - last < 30 * 60 * 1000) return; // 30 分钟内重复打开只计一次

  window.qnCookie.set(key, String(Date.now()), 1);
  try {
    sb().rpc('view_announcement', { p_id: id, p_visitor: visitorId(), p_source: 'web' })
      .then(() => {}).catch(() => {});
  } catch (e) { /* 上报失败不影响页面 */ }
}
