/* 后台：17 个固定分区 */

import { h, toast, modal, confirmDialog, absTime, relTime, num, avatar, renderMarkdown, debounce, setSelect, copyText } from '../core/util.js?v=20261218b';
import { sb, withTimeout, normalizeError, detailError, SUPABASE_URL } from '../core/http.js?v=20261218b';
import { state, loadProfile, dropSiteCache } from '../core/store.js?v=20261218b';
import { cacheGet, cacheSet } from '../core/cache.js?v=20261218b';
import { emptyBlock, statusBadge, setFieldError, clearErrors, loadingButton } from './common.js?v=20261218b';
import { DEFAULT_ANTIFRAUD_MD } from './antifraud.js?v=20261218b';

/* 固定顺序，不可变更 */
export const SECTIONS = [
  ['dashboard', '仪表盘'],
  ['users', '用户管理'],
  ['announce', '公告发布'],
  ['comments', '历史评论'],
  ['reports', '举报管理'],
  ['bindings', '账号绑定'],
  ['banner', '顶部横幅与开关'],
  ['features', '玩法特色'],
  ['commands', '服务器指令'],
  ['applications', '注册申请审核'],
  ['openapi', '开放平台账号'],
  ['members', '成员管理'],
  ['mods', '模组管理'],
  ['launchers', '启动器管理'],
  ['events', '活动管理'],
  ['records', '游戏实录'],
  ['agreement', '协议设置'],
  ['server', '服务器设置'],
];

const ALIAS = { posts: 'announce', announcement: 'banner' };
const AI_FN = 'bright-service';

/* ---------- 草稿 ---------- */
const draftKey = (k) => `qn:draft:${k}`;

function saveDraft(root, key) {
  try {
    const data = {};
    root.querySelectorAll('[data-draft]').forEach((el) => {
      data[el.dataset.draft] = el.type === 'checkbox' ? el.checked : el.value;
    });
    localStorage.setItem(draftKey(key), JSON.stringify({ data, t: Date.now() }));
  } catch (e) { /* ignore */ }
}

function readDraft(key) {
  try {
    const raw = localStorage.getItem(draftKey(key));
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) { return null; }
}

function clearDraft(key) {
  try { localStorage.removeItem(draftKey(key)); } catch (e) { /* ignore */ }
}

function bindDraft(root, key, tipHost) {
  const rec = readDraft(key);
  if (rec && rec.data) {
    let restored = false;
    root.querySelectorAll('[data-draft]').forEach((el) => {
      const v = rec.data[el.dataset.draft];
      if (v === undefined) return;
      if (el.type === 'checkbox') el.checked = Boolean(v);
      else el.value = v;
      restored = true;
    });
    if (restored && tipHost) {
      tipHost.appendChild(h('div.draft-tip',
        h('span', '已恢复上次未提交的内容'),
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: () => { clearDraft(key); tipHost.querySelector('.draft-tip').remove(); },
        }, '清除草稿'),
      ));
    }
  }
  const saver = debounce(() => saveDraft(root, key), 400);
  root.addEventListener('input', saver);
  root.addEventListener('change', saver);
}

/* ---------- 数据小工具 ---------- */
async function countOf(table, build) {
  let q = sb().from(table).select('id', { count: 'exact', head: true });
  if (build) q = build(q);
  const { count } = await q;
  return count || 0;
}

async function settingsRows() {
  const { data, error } = await withTimeout(
    sb().from('server_settings').select('key,value').in('key', ['site', 'server']), 12000,
  );
  if (error) throw new Error(normalizeError(error));
  const map = {};
  (data || []).forEach((r) => { map[r.key] = r.value || {}; });
  return { site: map.site || {}, server: map.server || {} };
}

async function saveSetting(key, value) {
  const { error } = await sb().from('server_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw new Error(normalizeError(error));
  dropSiteCache();
  cacheDropPrefixLocal('cfg:');
}

function cacheDropPrefixLocal(p) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`qn:${p}`)) localStorage.removeItem(k);
    }
  } catch (e) { /* ignore */ }
}

/* ---------- 视图 ---------- */
export default {
  title: () => '管理后台',

  skeleton() {
    return h('div.admin',
      h('aside.admin-side', h('div.sk.sk-line', { style: { width: '60%' } })),
      h('div.admin-main', h('div.sk.sk-title'), h('div.sk', { style: { height: '240px', borderRadius: '16px' } })),
    );
  },

  async load(ctx) {
    if (!state.user) return { denied: true, reason: 'login' };
    if (!state.isAdmin) return { denied: true, reason: 'role' };
    return { section: ALIAS[ctx.params.section] || ctx.params.section || 'dashboard' };
  },

  render(el, data, ctx) {
    if (data.denied) {
      return h('div.wrap.sec', h('div.card', emptyBlock(
        data.reason === 'login' ? '需要登录' : '没有权限',
        data.reason === 'login' ? '请先登录管理员账号。' : '当前账号不是管理员，无法访问后台。',
        h('a.btn.btn-primary', { href: data.reason === 'login' ? '/login?next=/admin' : '/', 'data-link': '' },
          data.reason === 'login' ? '去登录' : '返回首页'),
      )));
    }

    const active = SECTIONS.some(([k]) => k === data.section) ? data.section : 'dashboard';
    const content = h('div.admin-main');
    const nav = h('nav.admin-nav', ...SECTIONS.map(([k, label]) => h('a', {
      href: `/admin/${k}`, 'data-link': '', class: k === active ? 'active' : '',
    }, label)));

    const view = h('div.admin', h('aside.admin-side', h('h2', '管理'), nav), content);

    // 先占位，再异步填充
    content.appendChild(h('div', h('div.sk.sk-title'), h('div.sk', { style: { height: '260px', borderRadius: '16px' } })));

    const paint = (node) => { content.replaceChildren(node); };
    const fail = (e) => paint(h('div.card', emptyBlock('加载失败', normalizeError(e),
      h('button.btn.btn-primary', { type: 'button', onClick: () => renderSection(active, paint, ctx) }, '重试'))));

    renderSection(active, paint, ctx).catch(fail);
    return view;
  },
};

async function renderSection(key, paint, ctx) {
  switch (key) {
    case 'dashboard': return paint(await dashboard());
    case 'users': return paint(await users());
    case 'announce': return paint(await announce(ctx));
    case 'comments': return paint(await comments());
    case 'reports': return paint(await reports());
    case 'bindings': return paint(await bindings());
    case 'banner': return paint(await banner());
    case 'features': return paint(await crud('features'));
    case 'commands': return paint(await crud('commands'));
    case 'applications': return paint(await applications());
    case 'openapi': return paint(await openAccounts());
    case 'members': return paint(await crud('members'));
    case 'mods': return paint(await crud('mods'));
    case 'launchers': return paint(await crud('launchers'));
    case 'events': return paint(await events());
    case 'records': return paint(await records());
    case 'agreement': return paint(await agreement());
    case 'server': return paint(await server());
    default: return paint(h('div.card', emptyBlock('未知分区', '请从左侧选择。')));
  }
}

function head(title, desc, actions) {
  return h('div.admin-head',
    h('div', h('h1', title), desc ? h('p', desc) : null),
    actions || null,
  );
}

/* ================= 1. 仪表盘 ================= */
async function dashboard() {
  const [u, a, b, r, c] = await Promise.all([
    countOf('profiles'),
    countOf('posts', (q) => q.eq('status', 'published')),
    countOf('game_bindings', (q) => q.eq('status', 'bound')),
    countOf('reports', (q) => q.eq('status', 'pending')),
    countOf('comments'),
  ]);

  const card = (label, value) => h('div.stat-card', h('div.sl', label), h('div.sv', num(value)));

  return h('div',
    head('仪表盘', '站点关键指标概览。'),
    h('div.stat-cards',
      card('注册用户数', u),
      card('在线公告数', a),
      card('已绑游戏账号', b),
      card('待处理举报', r),
      card('历史评论数', c),
    ),
    h('div.admin-card',
      h('h3', '说明'),
      h('p.small', '数据为实时查询。评论与举报为历史功能保留项，前台已不再展示评论入口。'),
    ),
  );
}

/* ================= 2. 用户管理 ================= */
async function users() {
  const { data, error } = await withTimeout(
    sb().from('profiles').select('id,username,email,role,status,power,created_at')
      .order('created_at', { ascending: false }).limit(300),
    12000,
  );
  if (error) throw new Error(normalizeError(error));

  const tbody = h('tbody');

  const paint = () => {
    tbody.replaceChildren();
    for (const u of data || []) {
      tbody.appendChild(h('tr',
        h('td', u.username),
        h('td.small', u.email || '—'),
        h('td', u.role === 'admin' ? statusBadge('brand', '管理员') : h('span.badge', '成员')),
        h('td', u.status === 'banned' ? statusBadge('danger', '已封禁') : statusBadge('ok', '正常')),
        h('td.num', num(u.power)),
        h('td.small', absTime(u.created_at, false)),
        h('td', h('div.actions',
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const next = u.status === 'banned' ? 'active' : 'banned';
              const ok = await confirmDialog({
                title: next === 'banned' ? '封禁用户' : '解封用户',
                message: `确定${next === 'banned' ? '封禁' : '解封'}「${u.username}」？`,
                danger: next === 'banned',
                okText: next === 'banned' ? '封禁' : '解封',
              });
              if (!ok) return;
              const { error: e } = await sb().from('profiles').update({ status: next }).eq('id', u.id);
              if (e) { toast(normalizeError(e), 'error'); return; }
              u.status = next; paint(); toast('已更新');
            },
          }, u.status === 'banned' ? '解封' : '封禁'),
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const next = u.role === 'admin' ? 'user' : 'admin';
              const ok = await confirmDialog({
                title: '设置角色',
                message: `把「${u.username}」设为${next === 'admin' ? '管理员' : '普通成员'}？`,
                okText: '确认',
              });
              if (!ok) return;
              const { error: e } = await sb().from('profiles').update({ role: next }).eq('id', u.id);
              if (e) { toast(normalizeError(e), 'error'); return; }
              u.role = next; paint(); toast('角色已更新');
            },
          }, '设为' + (u.role === 'admin' ? '成员' : '管理员')),
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const pwd = randomPwd();
              const ok = await confirmDialog({
                title: '重置密码',
                message: `将为「${u.username}」生成随机新密码：${pwd}。请自行记录。`,
                okText: '确认重置',
              });
              if (!ok) return;
              try {
                const { error: e } = await withTimeout(
                  sb().rpc('admin_reset_password', { p_user_id: u.id, p_new_password: pwd }), 15000,
                );
                if (e) throw e;
                modal({
                  title: '密码已重置',
                  body: h('div', h('p', '请立即保存新密码：'), h('div.invite-box', h('span.code', pwd))),
                  actions: [{ label: '知道了', kind: 'btn-primary' }],
                });
              } catch (e) { toast(normalizeError(e), 'error'); }
            },
          }, '重置密码'),
        )),
      ));
    }
  };

  paint();

  return h('div',
    head('用户管理', '封禁、角色与密码重置。'),
    h('div.admin-card',
      h('div.admin-table-wrap',
        h('table.admin-table',
          h('thead', h('tr', h('th', '用户名'), h('th', '邮箱'), h('th', '角色'), h('th', '状态'), h('th', '电力'), h('th', '注册时间'), h('th', '操作'))),
          tbody,
        ),
      ),
    ),
  );
}

function randomPwd() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  const buf = new Uint32Array(10);
  (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(buf) : buf.forEach((_, i) => { buf[i] = Math.random() * 1e9; });
  for (let i = 0; i < 10; i += 1) s += chars[buf[i] % chars.length];
  return s;
}

/* ================= 3. 公告发布 ================= */
async function announce(ctx) {
  const editingId = ctx.query.id || '';

  const [postsRes, statsRes] = await Promise.allSettled([
    withTimeout(sb().from('posts').select('id,title,category,status,is_pinned,created_at,content')
      .neq('status', 'deleted').order('created_at', { ascending: false }).limit(100), 12000),
    withTimeout(sb().rpc('admin_announcement_posts', { p_limit: 100 }), 12000),
  ]);

  const posts = postsRes.status === 'fulfilled' && postsRes.value.data ? postsRes.value.data : [];
  const statsRows = statsRes.status === 'fulfilled' && statsRes.value.data
    ? (Array.isArray(statsRes.value.data) ? statsRes.value.data : statsRes.value.data.posts || [])
    : [];

  const statMap = {};
  statsRows.forEach((r) => { statMap[r.id] = r; });

  let editing = editingId ? posts.find((p) => p.id === editingId) : null;

  /* ---- 编辑器 ---- */
  const title = h('input.input', { maxlength: '100', 'data-draft': 'title', value: editing ? editing.title : '' });
  const content = h('textarea.textarea', { style: { minHeight: '220px' }, 'data-draft': 'content' }, editing ? editing.content : '');
  const category = h('select.select', { 'data-draft': 'category' },
    h('option', { value: 'announcement' }, '公告'),
    h('option', { value: 'guide' }, '教程'),
    h('option', { value: 'changelog' }, '更新'),
    h('option', { value: 'general' }, '综合'),
  );
  setSelect(category, editing ? editing.category : 'announcement');
  const status = h('select.select', { 'data-draft': 'status' },
    h('option', { value: 'published' }, '已发布'),
    h('option', { value: 'hidden' }, '隐藏'),
  );
  setSelect(status, editing ? editing.status : 'published');
  const pinned = h('input', { type: 'checkbox', 'data-draft': 'pinned' });
  pinned.checked = editing ? Boolean(editing.is_pinned) : false;

  const tipHost = h('div');
  const form = h('div', { id: 'ann-form' },
    h('div.form-grid',
      h('div.field.full', h('label', '标题（不超过 100 字）'), title, h('span.hint', { id: 't-count' }, `${(editing ? editing.title : '').length}/100`)),
      h('div.field.full', h('label', '正文（不少于 5 字，支持 ## / ### / **加粗** / 有序列表）'), content),
      h('div.field', h('label', '分类'), category),
      h('div.field', h('label', '状态'), status),
    ),
    h('label.check', { style: { marginTop: '12px' } }, pinned, h('span', '置顶')),
    h('div.row', { style: { marginTop: '16px', gap: '10px' } },
      h('button.btn.btn-primary', { type: 'button', id: 'save-btn' }, editing ? '保存修改' : '发布公告'),
      h('button.btn.btn-ghost', { type: 'button', id: 'preview-btn' }, '预览'),
      editing ? h('a.btn.btn-ghost', { href: '/admin/announce', 'data-link': '' }, '取消编辑') : null,
    ),
  );

  title.addEventListener('input', () => {
    const el = form.querySelector('#t-count');
    if (el) el.textContent = `${title.value.length}/100`;
  });

  bindDraft(form, 'announce', tipHost);

  form.querySelector('#preview-btn').addEventListener('click', () => {
    const body = h('div.md');
    body.innerHTML = renderMarkdown(content.value || '（空）');
    modal({ title: title.value || '预览', body, wide: true, actions: [{ label: '关闭', kind: 'btn-ghost' }] });
  });

  form.querySelector('#save-btn').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    clearErrors(form);
    if (!title.value.trim()) { setFieldError(title, '请填写标题'); return; }
    if (title.value.trim().length > 100) { setFieldError(title, '标题不能超过 100 字'); return; }
    if (content.value.trim().length < 5) { setFieldError(content, '正文不少于 5 字'); return; }

    loadingButton(btn, true);
    try {
      const { error } = await withTimeout(sb().rpc('admin_publish_announcement', {
        p_id: editing ? editing.id : null,
        p_title: title.value.trim(),
        p_content: content.value,
        p_category: category.value,
        p_pinned: pinned.checked,
        p_status: status.value,
      }), 15000);
      if (error) throw error;
      clearDraft('announce');
      toast(editing ? '已保存' : '已发布');
      ctx.navigate('/admin/announce');
    } catch (e) {
      toast(normalizeError(e), 'error');
      loadingButton(btn, false);
    }
  });

  /* ---- 列表 ---- */
  const rows = h('tbody');

  const paintRows = () => {
    rows.replaceChildren();
    if (!posts.length) {
      rows.appendChild(h('tr', h('td', { colspan: '7' }, h('div.empty', { style: { padding: '24px 0' } }, h('p', '还没有公告')))));
      return;
    }
    for (const p of posts) {
      const st = statMap[p.id] || {};
      rows.appendChild(h('tr',
        h('td', h('div', { style: { maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
          p.is_pinned ? statusBadge('brand', '置顶') : null, ' ', p.title)),
        h('td.small', p.status === 'published' ? '已发布' : '隐藏'),
        h('td.num', num(st.today)),
        h('td.num', num(st.week)),
        h('td.num', num(st.total)),
        h('td.num', num(st.readers)),
        h('td', h('div.actions',
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const next = p.status === 'published' ? 'hidden' : 'published';
              const hide = next === 'hidden';
              const ok = await confirmDialog({
                title: hide ? '隐藏公告' : '发布公告',
                message: hide ? `隐藏后「${p.title}」将不再在前台展示，确定继续？` : `发布后「${p.title}」将在前台展示，确定继续？`,
                okText: hide ? '隐藏' : '发布',
                danger: hide,
              });
              if (!ok) return;
              const { error } = await withTimeout(sb().rpc('admin_publish_announcement', {
                p_id: p.id, p_title: p.title, p_content: p.content,
                p_category: p.category, p_pinned: p.is_pinned, p_status: next,
              }), 15000);
              if (error) { toast(normalizeError(error), 'error'); return; }
              toast('已更新'); ctx.navigate('/admin/announce');
            },
          }, p.status === 'published' ? '隐藏' : '发布'),
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const next = !p.is_pinned;
              const ok = await confirmDialog({
                title: next ? '置顶公告' : '取消置顶',
                message: next ? `置顶后「${p.title}」会排在公告列表前面，确定继续？` : `取消置顶后「${p.title}」将恢复普通排序，确定继续？`,
                okText: next ? '置顶' : '取消置顶',
              });
              if (!ok) return;
              const { error } = await withTimeout(sb().rpc('admin_publish_announcement', {
                p_id: p.id, p_title: p.title, p_content: p.content,
                p_category: p.category, p_pinned: next, p_status: p.status,
              }), 15000);
              if (error) { toast(normalizeError(error), 'error'); return; }
              toast('已更新'); ctx.navigate('/admin/announce');
            },
          }, p.is_pinned ? '取消置顶' : '置顶'),
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const ok = await confirmDialog({ title: '删除公告', message: `确定删除「${p.title}」？`, okText: '删除', danger: true });
              if (!ok) return;
              const { error } = await withTimeout(sb().from('posts')
                .update({ status: 'deleted' }).eq('id', p.id), 12000);
              if (error) { toast(normalizeError(error), 'error'); return; }
              toast('已删除'); ctx.navigate('/admin/announce');
            },
          }, '删除'),
        )),
      ));
    }
  };
  paintRows();

  return h('div',
    head('公告发布', '发布即生效，无需审核。'),
    tipHost,
    h('div.admin-card', h('h3', editing ? '编辑公告' : '新建公告'), form),
    h('div.admin-card',
      h('h3', '公告列表与阅读数据'),
      h('div.admin-table-wrap',
        h('table.admin-table',
          h('thead', h('tr',
            h('th', '标题'), h('th', '状态'), h('th', '今日'), h('th', '近 7 天'),
            h('th', '累计'), h('th', '读者数'), h('th', '操作'),
          )),
          rows,
        ),
      ),
      h('p.small', { style: { marginTop: '10px' } }, '阅读数据包含站内与游戏内来源（游戏内来自模组推送与游戏指令）。'),
    ),
  );
}

/* ================= 4. 历史评论 ================= */
async function comments() {
  const { data, error } = await withTimeout(
    sb().from('comments').select('id,content,status,created_at,user_id').order('created_at', { ascending: false }).limit(200),
    12000,
  );
  if (error) throw new Error(normalizeError(error));

  const tbody = h('tbody');
  const rows = (data || []).filter((c) => c.status !== 'deleted');

  if (!rows.length) {
    tbody.appendChild(h('tr', h('td', { colspan: '4' }, h('div.empty', { style: { padding: '24px 0' } }, h('p', '暂无评论')))));
  }
  rows.forEach((c) => {
    const tr = h('tr',
      h('td', { style: { maxWidth: '420px' } }, c.content),
      h('td.small', c.status),
      h('td.small', absTime(c.created_at)),
      h('td', h('button.btn.btn-ghost.btn-sm', {
        type: 'button',
        onClick: async () => {
          const ok = await confirmDialog({ title: '删除评论', message: '删除后前台不再展示，确定继续？', okText: '删除', danger: true });
          if (!ok) return;
          const { error: e } = await sb().from('comments').update({ status: 'deleted' }).eq('id', c.id);
          if (e) { toast(normalizeError(e), 'error'); return; }
          tr.remove();
          toast('已删除');
        },
      }, '删除')),
    );
    tbody.appendChild(tr);
  });

  return h('div',
    head('历史评论', '评论功能已下线，此处仅保留历史数据。'),
    h('div.admin-card', h('div.admin-table-wrap',
      h('table.admin-table', h('thead', h('tr', h('th', '内容'), h('th', '状态'), h('th', '时间'), h('th', '操作'))), tbody))),
  );
}

/* ================= 5. 举报管理 ================= */
async function reports() {
  const { data, error } = await withTimeout(
    sb().from('reports').select('id,target_type,target_id,reason,status,admin_note,created_at')
      .order('created_at', { ascending: false }).limit(200),
    12000,
  );
  if (error) throw new Error(normalizeError(error));

  const tbody = h('tbody');
  (data || []).forEach((r) => {
    const note = h('input.input', { placeholder: '处理结论', style: { height: '32px', minWidth: '160px' }, value: r.admin_note || '' });
    tbody.appendChild(h('tr',
      h('td.small', `${r.target_type} / ${String(r.target_id).slice(0, 8)}`),
      h('td', { style: { maxWidth: '220px' } }, r.reason),
      h('td', r.status === 'pending' ? statusBadge('warn', '待处理') : statusBadge('ok', r.status)),
      h('td', note),
      h('td', h('div.actions',
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: () => handleReport(r, 'delete', note.value),
        }, '删除内容'),
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: () => handleReport(r, 'ban', note.value),
        }, '封禁用户'),
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: () => handleReport(r, 'dismiss', note.value),
        }, '驳回'),
      )),
    ));
  });

  return h('div',
    head('举报管理', '填写结论后选择处置动作，动作会写入处理记录。'),
    h('div.admin-card', h('div.admin-table-wrap',
      h('table.admin-table',
        h('thead', h('tr', h('th', '对象'), h('th', '原因'), h('th', '状态'), h('th', '结论'), h('th', '动作'))),
        tbody)),
    ),
  );
}

async function handleReport(r, action, note) {
  const label = { delete: '删除内容', ban: '封禁用户', dismiss: '驳回' }[action];
  const ok = await confirmDialog({ title: label, message: '确认执行该处置？', okText: label, danger: action !== 'dismiss' });
  if (!ok) return;
  try {
    const { error } = await withTimeout(sb().rpc('resolve_report_action', { p_report: r.id, p_action: action }), 12000);
    if (error) throw error;
    if (note && note.trim()) {
      await sb().from('reports').update({ admin_note: note.trim() }).eq('id', r.id);
    }
    toast('已处理');
    location.reload();
  } catch (e) { toast(normalizeError(e), 'error'); }
}

/* ================= 6. 账号绑定 ================= */
async function bindings() {
  const [bindRes, qqRes] = await Promise.allSettled([
    withTimeout(sb().rpc('admin_list_bindings', { p_keyword: null, p_limit: 300 }), 12000),
    withTimeout(sb().rpc('admin_list_qq_bindings'), 12000),
  ]);

  const toArr = (r, key) => {
    if (r.status !== 'fulfilled' || !r.value.data) return [];
    const d = r.value.data;
    return Array.isArray(d) ? d : d[key] || [];
  };

  let rows = toArr(bindRes, 'bindings');
  const qqRows = toArr(qqRes, 'bindings');

  const tableBox = h('div');
  const keyword = h('input.input', { placeholder: '搜索 QNID / 用户名 / 游戏账号', style: { maxWidth: '320px' } });

  function paintTable(list) {
    tableBox.replaceChildren();
    if (!list.length) {
      tableBox.appendChild(h('div.empty', { style: { padding: '28px 0' } }, h('p', '没有匹配的绑定记录')));
      return;
    }
    const tbody = h('tbody');
    for (const b of list) {
      const bound = b.status !== 'unbound';
      tbody.appendChild(h('tr',
        h('td.small', b.qnid || '—'),
        h('td', b.site_username || '—'),
        h('td', h('div.row', { style: { gap: '6px' } },
          b.game_username,
          b.premium ? statusBadge('brand', '正版') : h('span.badge', '离线'),
        )),
        h('td', bound ? statusBadge('ok', '已绑定') : h('span.badge', '已解绑')),
        h('td.small', b.source === 'admin' ? '后台代绑' : '校验码'),
        h('td.small', b.bound_at ? absTime(b.bound_at, false) : '—'),
        h('td.small', b.last_seen_at ? relTime(b.last_seen_at) : '—'),
        h('td', bound ? h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: async () => {
            const ok = await confirmDialog({ title: '解绑', message: `确定解绑 ${b.game_username}？`, okText: '解绑', danger: true });
            if (!ok) return;
            try {
              const { error } = await withTimeout(sb().rpc('qnid_unbind', { p_binding: b.id }), 12000);
              if (error) throw error;
              b.status = 'unbound'; paintTable(rows); toast('已解绑');
            } catch (e) { toast(normalizeError(e), 'error'); }
          },
        }, '解绑') : null),
      ));
    }
    tableBox.appendChild(h('div.admin-table-wrap',
      h('table.admin-table',
        h('thead', h('tr', h('th', 'QNID'), h('th', '网站昵称'), h('th', '游戏账号'), h('th', '状态'),
          h('th', '来源'), h('th', '绑定时间'), h('th', '最后在线'), h('th', '操作'))),
        tbody)));
  }

  paintTable(rows);

  keyword.addEventListener('input', debounce(() => {
    const k = keyword.value.trim().toLowerCase();
    if (!k) { paintTable(rows); return; }
    paintTable(rows.filter((b) => [b.qnid, b.site_username, b.game_username, b.email_mask]
      .filter(Boolean).some((v) => String(v).toLowerCase().includes(k))));
  }, 250));

  /* 线下代绑 */
  const qnid = h('input.input', { placeholder: 'QNID 或网站昵称' });
  const game = h('input.input', { placeholder: '游戏账号（2–16 位字母数字下划线）', maxlength: '16' });
  const premium = h('input', { type: 'checkbox' });
  const bindBtn = h('button.btn.btn-primary', { type: 'button' }, '代绑');

  bindBtn.addEventListener('click', async () => {
    if (!qnid.value.trim()) { toast('请填写 QNID 或网站昵称', 'error'); return; }
    if (!/^[A-Za-z0-9_]{2,16}$/.test(game.value.trim())) { toast('游戏账号需 2–16 位字母、数字或下划线', 'error'); return; }
    bindBtn.disabled = true;
    try {
      const { data: r, error } = await withTimeout(sb().rpc('admin_bind_manually', {
        p_qnid: qnid.value.trim(),
        p_game_username: game.value.trim(),
        p_premium: premium.checked,
      }), 15000);
      if (error) throw error;
      if (r && r.ok === false) throw new Error(r.error || '代绑失败');
      toast('已代绑');
      location.reload();
    } catch (e) {
      toast(normalizeError(e), 'error');
      bindBtn.disabled = false;
    }
  });

  /* QQ 一览 */
  const qqBody = h('tbody');
  if (!qqRows.length) {
    qqBody.appendChild(h('tr', h('td', { colspan: '6' }, h('div.empty', { style: { padding: '20px 0' } }, h('p', '暂无 QQ 绑定')))));
  }
  qqRows.forEach((q) => {
    qqBody.appendChild(h('tr',
      h('td', q.qq || '—'),
      h('td.small', q.mail_to || '—'),
      h('td.small', q.qnid || '—'),
      h('td.small', q.username || '—'),
      h('td', h('div.row', { style: { gap: '6px' } },
        (q.games && q.games[0] && q.games[0].game_username) || q.game_username || '—',
        q.premium ? statusBadge('brand', '正版') : null,
      )),
      h('td.small', q.bound_at ? absTime(q.bound_at, false) : '—'),
    ));
  });

  return h('div',
    head('账号绑定', '线下代绑、检索与解绑。'),
    h('div.admin-card',
      h('h3', '线下代绑'),
      h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
        qnid, game,
        h('label.check', premium, h('span', '正版账号')),
        bindBtn,
      ),
      h('p.small', { style: { marginTop: '8px' } }, '游戏账号限 2–16 位字母、数字或下划线。'),
    ),
    h('div.admin-card',
      h('div.row-between', { style: { marginBottom: '12px' } },
        h('h3', '绑定列表'),
        keyword,
      ),
      tableBox,
    ),
    h('div.admin-card',
      h('h3', 'QQ 绑定一览'),
      h('div.admin-table-wrap',
        h('table.admin-table',
          h('thead', h('tr', h('th', 'QQ 号'), h('th', '邮箱'), h('th', 'QNID'), h('th', '用户名'), h('th', '游戏账号'), h('th', '绑定时间'))),
          qqBody)),
    ),
  );
}

/* ================= 7. 顶部横幅与开关 ================= */
async function banner() {
  const { site } = await settingsRows();

  let afMd = DEFAULT_ANTIFRAUD_MD;
  try {
    const { data: af } = await withTimeout(
      sb().from('antifraud_content').select('markdown').eq('id', 'main').maybeSingle(), 12000,
    );
    if (af && String(af.markdown || '').trim()) afMd = af.markdown;
  } catch (e) { /* SQL 未执行时保留默认内容 */ }

  const text = h('input.input', { 'data-draft': 'text', value: site.announcement || '' });
  const url = h('input.input', { 'data-draft': 'url', value: site.announcement_url || '' });
  const on = h('input', { type: 'checkbox', 'data-draft': 'on' });
  on.checked = site.announcement_enabled !== false;

  const sw = (key, label, def) => {
    const input = h('input', { type: 'checkbox', 'data-draft': key });
    input.checked = site[key] !== undefined ? Boolean(site[key]) : def;
    return { input, node: h('label.switch', input, h('span', label)) };
  };

  const s1 = sw('email_reset_enabled', '邮件自助重置密码', false);
  const s2 = sw('otp_login_enabled', '邮箱验证码登录', false);
  const s3 = sw('qnid_bind_enabled', 'QNID 绑定', true);
  const s4 = sw('game_announcement_enabled', '公告推送游戏内', true);
  const s5 = sw('qq_bind_enabled', 'QQ 绑定', false);

  const prem = h('input.input', { type: 'number', min: '0', 'data-draft': 'prem', value: String(site.qn_limit_premium_min ?? 120) });
  const off = h('input.input', { type: 'number', min: '0', 'data-draft': 'off', value: String(site.qn_limit_offline_min ?? 60) });

  const tipHost = h('div');
  const form = h('div',
    h('div.form-grid',
      h('div.field.full', h('label', '横幅文案'), text),
      h('div.field.full', h('label', '详情链接（可选）'), url),
    ),
    h('div', { style: { marginTop: '12px' } }, h('label.check', on, h('span', '启用顶部横幅'))),
  );
  bindDraft(form, 'banner', tipHost);

  const save = h('button.btn.btn-primary', { type: 'button' }, '保存设置');
  save.addEventListener('click', async () => {
    loadingButton(save, true);
    try {
      await saveSetting('site', {
        ...site,
        announcement: text.value.trim(),
        announcement_url: url.value.trim(),
        announcement_enabled: on.checked,
        email_reset_enabled: s1.input.checked,
        otp_login_enabled: s2.input.checked,
        qnid_bind_enabled: s3.input.checked,
        game_announcement_enabled: s4.input.checked,
        qq_bind_enabled: s5.input.checked,
        qn_limit_premium_min: Math.max(0, Number(prem.value) || 0),
        qn_limit_offline_min: Math.max(0, Number(off.value) || 0),
      });
      clearDraft('banner');
      toast('已保存，前台刷新即生效');
    } catch (e) { toast(normalizeError(e), 'error'); } finally { loadingButton(save, false); }
  });

  const afArea = h('textarea.textarea', {
    rows: '14', maxlength: '50000', 'data-draft': 'af',
  }, afMd);
  const afForm = h('div.field.full',
    h('label', '反诈专区内容（标准 Markdown）'),
    afArea,
    h('span.hint', '支持标题、列表、引用、代码块、表格、链接、加粗等；保存后前台 /anti-fraud 立即生效。'),
  );
  bindDraft(afForm, 'antifraud', tipHost);

  const afSave = h('button.btn.btn-primary.btn-sm', { type: 'button' }, '保存反诈内容');
  afSave.addEventListener('click', async () => {
    const md = afArea.value;
    if (md.trim().length < 10) { toast('内容不能少于 10 字', 'error'); return; }
    loadingButton(afSave, true);
    try {
      const { data: r, error: e } = await withTimeout(
        sb().rpc('admin_update_antifraud', { p_markdown: md }), 12000,
      );
      if (e) throw e;
      if (r && r.ok === false) throw new Error(r.error || '保存失败');
      clearDraft('antifraud');
      toast('反诈内容已保存');
    } catch (e) { toast(normalizeError(e), 'error'); } finally { loadingButton(afSave, false); }
  });

  return h('div',
    head('顶部横幅与开关', '横幅关闭后前台整条隐藏。'),
    tipHost,
    h('div.admin-card',
      h('h3', '横幅'),
      form,
    ),
    h('div.admin-card',
      h('h3', '反诈专区内容'),
      afForm,
      h('div', { style: { marginTop: '12px' } }, afSave),
    ),
    h('div.admin-card',
      h('h3', '功能开关'),
      h('div.stack', { style: { gap: '14px' } }, s1.node, s2.node, s3.node, s4.node, s5.node),
    ),
    h('div.admin-card',
      h('h3', '模组绑定门槛'),
      h('div.form-grid',
        h('div.field', h('label', '正版账号最低在线数'), prem, h('span.hint', '0 表示未绑定者完全不能进服')),
        h('div.field', h('label', '离线账号最低在线数'), off, h('span.hint', '0 表示未绑定者完全不能进服')),
      ),
      h('p.small', { style: { marginTop: '10px' } }, '模组每次有玩家进服时都会重新读取门槛值，修改后无需重启。'),
    ),
    h('div.admin-card',
      h('h3', '依赖说明'),
      h('p.small', 'QQ 绑定依赖邮件服务配置；未配置邮件时请保持关闭。'),
      h('p.small', { style: { marginTop: '6px' } }, '验证码登录需邮件模板包含令牌变量，否则用户收不到验证码。'),
      h('p.small', { style: { marginTop: '6px' } }, '模组每次有玩家进服时重新读取门槛值。'),
    ),
    h('div', { style: { marginTop: '16px' } }, save),
  );
}

/* ================= 8/9/11/12/13. 通用内容表 ================= */
const CRUD = {
  features: {
    table: 'game_features', label: '玩法特色',
    fields: [
      { k: 'title', label: '标题', required: true, max: 60 },
      { k: 'description', label: '说明（支持 **强调**）', type: 'textarea', max: 300 },
      { k: 'sort_order', label: '排序', type: 'number', def: 0 },
    ],
  },
  commands: {
    table: 'server_commands', label: '服务器指令',
    fields: [
      { k: 'command', label: '指令', required: true, max: 200 },
      { k: 'description', label: '说明', type: 'textarea', max: 300 },
      { k: 'permission', label: '权限标识', def: '玩家', max: 40 },
      { k: 'sort_order', label: '排序', type: 'number', def: 0, hidden: true },
    ],
  },
  members: {
    table: 'members', label: '成员管理',
    fields: [
      { k: 'name', label: '名称', required: true, max: 60 },
      { k: 'display_name', label: '显示名', max: 60 },
      { k: 'role', label: '角色', max: 40 },
      { k: 'description', label: '说明', type: 'textarea', max: 300 },
      { k: 'avatar_url', label: '头像链接', max: 300 },
      { k: 'sort_order', label: '排序', type: 'number', def: 0 },
    ],
  },
  mods: {
    table: 'mods', label: '模组管理',
    fields: [
      { k: 'name', label: '名称', required: true, max: 60 },
      { k: 'version', label: '版本（不超过 32 字符）', max: 32 },
      { k: 'url', label: '下载链接', required: true, max: 400 },
      { k: 'description', label: '说明（不超过 300 字，支持 **强调**）', type: 'textarea', max: 300 },
      { k: 'sort_order', label: '排序', type: 'number', def: 0 },
    ],
  },
  launchers: {
    table: 'launchers', label: '启动器管理',
    fields: [
      { k: 'name', label: '名称（不超过 40 字符）', required: true, max: 40 },
      { k: 'subtitle', label: '全称（不超过 80 字符）', max: 80 },
      { k: 'url', label: '下载链接', required: true, max: 400 },
      { k: 'description', label: '说明（不超过 300 字）', type: 'textarea', max: 300 },
      { k: 'tags', label: '标签（逗号分隔，总长不超过 120）', max: 120 },
      { k: 'sort_order', label: '排序', type: 'number', def: 0 },
    ],
  },
};

async function crud(key) {
  const cfg = CRUD[key];
  const { data, error } = await withTimeout(
    sb().from(cfg.table).select('*').order('sort_order', { ascending: true }), 12000,
  );
  if (error) throw new Error(normalizeError(error));

  const list = data || [];
  const tableBox = h('div');
  const formHost = h('div.admin-card', { id: 'crud-form' });
  let editing = null;

  function paintTable() {
    tableBox.replaceChildren();
    if (!list.length) {
      tableBox.appendChild(h('div.empty', { style: { padding: '28px 0' } }, h('p', '还没有内容')));
      return;
    }
    const tbody = h('tbody');
    for (const row of list) {
      tbody.appendChild(h('tr',
        h('td', row.title || row.command || row.name || row.display_name || '—'),
        h('td', row.enabled === false ? h('span.badge', '已停用') : statusBadge('ok', '启用')),
        h('td.num', row.sort_order ?? 0),
        h('td', h('div.actions',
          h('button.btn.btn-ghost.btn-sm', { type: 'button', onClick: () => openForm(row) }, '编辑'),
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const next = row.enabled === false;
              const ok = await confirmDialog({
                title: next ? '启用内容' : '停用内容',
                message: next ? '启用后前台会重新展示该内容，确定继续？' : '停用后前台不再展示该内容，确定继续？',
                okText: next ? '启用' : '停用',
                danger: !next,
              });
              if (!ok) return;
              const { error: e } = await sb().from(cfg.table).update({ enabled: next }).eq('id', row.id);
              if (e) { toast(normalizeError(e), 'error'); return; }
              row.enabled = next;
              paintTable(); toast('已更新');
            },
          }, row.enabled === false ? '启用' : '停用'),
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const ok = await confirmDialog({ title: '删除', message: '删除后不可恢复，确定继续？', okText: '删除', danger: true });
              if (!ok) return;
              const { error: e } = await sb().from(cfg.table).delete().eq('id', row.id);
              if (e) { toast(normalizeError(e), 'error'); return; }
              const i = list.indexOf(row); if (i >= 0) list.splice(i, 1);
              paintTable(); toast('已删除');
            },
          }, '删除'),
        )),
      ));
    }
    tableBox.appendChild(h('div.admin-table-wrap',
      h('table.admin-table',
        h('thead', h('tr', h('th', '名称'), h('th', '状态'), h('th', '排序'), h('th', '操作'))),
        tbody)));
  }

  function openForm(row) {
    editing = row || null;
    formHost.replaceChildren();
    formHost.appendChild(h('h3', editing ? `编辑${cfg.label}` : `新增${cfg.label}`));

    const inputs = {};
    const form = h('div', { id: 'crud-inner' });

    for (const f of cfg.fields) {
      if (f.hidden) continue;
      const val = editing ? editing[f.k] : f.def;
      let input;
      if (f.type === 'textarea') input = h('textarea.textarea', { maxlength: String(f.max || 300), 'data-draft': f.k });
      else if (f.type === 'number') input = h('input.input', { type: 'number', 'data-draft': f.k });
      else input = h('input.input', { maxlength: String(f.max || 200), 'data-draft': f.k });
      input.value = val === undefined || val === null ? '' : String(val);
      inputs[f.k] = input;
      form.appendChild(h('div.field', { style: { marginBottom: '12px' } }, h('label', f.label), input));
    }

    const enabled = h('input', { type: 'checkbox', 'data-draft': 'enabled' });
    enabled.checked = editing ? editing.enabled !== false : true;
    form.appendChild(h('label.check', enabled, h('span', '启用')));

    const tipHost = h('div');
    formHost.appendChild(tipHost);
    formHost.appendChild(form);
    bindDraft(form, `${key}:${editing ? editing.id : 'new'}`, tipHost);

    const save = h('button.btn.btn-primary', { type: 'button' }, '保存');
    save.addEventListener('click', async () => {
      clearErrors(form);
      for (const f of cfg.fields) {
        if (f.required && !String(inputs[f.k].value).trim()) {
          setFieldError(inputs[f.k], `请填写${f.label}`);
          return;
        }
        if (f.max && String(inputs[f.k].value).length > f.max) {
          setFieldError(inputs[f.k], `${f.label}不能超过 ${f.max} 字符`);
          return;
        }
      }
      const payload = { enabled: enabled.checked };
      for (const f of cfg.fields) {
        if (f.hidden) continue;
        payload[f.k] = f.type === 'number' ? Number(inputs[f.k].value) || 0 : inputs[f.k].value.trim();
      }

      loadingButton(save, true);
      try {
        const q = editing
          ? sb().from(cfg.table).update(payload).eq('id', editing.id)
          : sb().from(cfg.table).insert(payload);
        const { error: e } = await withTimeout(q, 12000);
        if (e) throw e;
        clearDraft(`${key}:${editing ? editing.id : 'new'}`);
        toast('已保存');
        location.reload();
      } catch (e) {
        toast(normalizeError(e), 'error');
        loadingButton(save, false);
      }
    });

    form.appendChild(h('div', { style: { marginTop: '14px' } }, save));
  }

  paintTable();
  openForm(null);

  return h('div',
    head(cfg.label, '新增、编辑、启用/停用与删除。'),
    h('div.admin-card', h('h3', '列表'), tableBox),
    formHost,
  );
}

/* ================= 10. 申请审核（注册申请 / 开发者申请） ================= */
async function applications() {
  const host = h('div');
  const tabBar = h('div.admin-tabs');
  const tabs = [
    ['account', '注册申请'],
    ['dev', '开发者申请'],
    ['oauth', 'OAuth 账号'],
  ];
  let active = 'account';

  const paintTabs = () => {
    tabBar.replaceChildren(...tabs.map(([k, label]) => h('button.admin-tab', {
      type: 'button',
      class: k === active ? 'active' : '',
      'aria-current': String(k === active),
      onClick: () => { if (k !== active) show(k); },
    }, label)));
  };

  async function show(kind) {
    active = kind;
    paintTabs();
    host.replaceChildren(h('div', h('div.sk.sk-title'), h('div.sk', { style: { height: '180px', borderRadius: '16px' } })));
    try {
      const node = kind === 'dev'
        ? await developerApplications(() => show('dev'))
        : kind === 'oauth'
          ? await oauthAccountApplications(() => show('oauth'))
          : await accountApplications();
      host.replaceChildren(node);
    } catch (e) {
      host.replaceChildren(h('div.card', emptyBlock('加载失败', normalizeError(e))));
    }
  }

  paintTabs();
  await show('account');
  return h('div', head('申请审核', '注册申请与开发者申请，均由管理员处理。'), tabBar, host);
}

/* ---------- 10.1 注册申请 ---------- */
async function accountApplications() {
  const { data, error } = await withTimeout(
    sb().from('account_applications')
      .select('id,nickname,contact,status,note,created_at,reviewed_at,user_id')
      .order('created_at', { ascending: false }).limit(300),
    12000,
  );
  if (error) throw new Error(normalizeError(error));

  const rows = data || [];
  const pending = rows.filter((r) => r.status === 'pending').length;
  const tbody = h('tbody');

  rows.forEach((a) => {
    const isPending = a.status === 'pending';
    const isApproved = a.status === 'approved';
    tbody.appendChild(h('tr',
      h('td', a.nickname),
      h('td.small', a.contact),
      h('td', isPending ? statusBadge('warn', '待审核') : isApproved ? statusBadge('ok', '已通过') : h('span.badge', '已驳回')),
      h('td.small', absTime(a.created_at)),
      h('td', h('div.actions',
        isPending ? h('button.btn.btn-primary.btn-sm', {
          type: 'button',
          onClick: async () => {
            const ok = await confirmDialog({ title: '通过申请', message: `将为「${a.nickname}」创建账号。`, okText: '通过并建号' });
            if (!ok) return;
            try {
              const { data: r, error: e } = await withTimeout(
                sb().functions.invoke(AI_FN, { body: { action: 'create_account', app_id: a.id } }), 25000,
              );
              if (e) throw e;
              if (r && r.error) throw new Error(r.error);
              toast('账号已创建');
              location.reload();
            } catch (e) { toast(normalizeError(e), 'error'); }
          },
        }, '通过') : null,
        isPending ? h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: () => rejectApp(a),
        }, '驳回') : null,
        isApproved ? h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: () => setPwd(a),
        }, '设置登录密码') : null,
      )),
    ));
  });

  function rejectApp(a) {
    const input = h('input.input', { placeholder: '驳回原因（可选）' });
    const m = modal({
      title: `驳回「${a.nickname}」`,
      body: input,
      actions: [
        { label: '取消', kind: 'btn-ghost' },
        {
          label: '确认驳回',
          kind: 'btn-danger',
          onClick: async (close) => {
            try {
              const { error: e } = await sb().rpc('review_application', {
                p_app: a.id, p_action: 'reject', p_note: input.value.trim(),
              });
              if (e) throw e;
              close(); toast('已驳回'); location.reload();
            } catch (e) { toast(normalizeError(e), 'error'); }
          },
        },
      ],
    });
    return m;
  }

  function setPwd(a) {
    const input = h('input.input', { type: 'password', placeholder: '不少于 6 位' });
    const m = modal({
      title: `为「${a.nickname}」设置登录密码`,
      body: input,
      actions: [
        { label: '取消', kind: 'btn-ghost' },
        {
          label: '保存',
          kind: 'btn-primary',
          onClick: async (close) => {
            if (input.value.length < 6) { toast('密码不少于 6 位', 'error'); return; }
            try {
              const { error: e } = await sb().rpc('admin_reset_password', { p_user_id: a.user_id, p_new_password: input.value });
              if (e) throw e;
              close(); toast('密码已设置');
            } catch (e) { toast(normalizeError(e), 'error'); }
          },
        },
      ],
    });
    return m;
  }

  return h('div',
    head('注册申请审核', `按时间倒序，最多 300 条；待审 ${pending} 条。`),
    pending ? h('div.draft-tip', `当前有 ${pending} 条待审核申请`) : null,
    h('div.admin-card',
      h('div.admin-table-wrap',
        h('table.admin-table',
          h('thead', h('tr', h('th', '昵称'), h('th', '联系方式'), h('th', '状态'), h('th', '提交时间'), h('th', '操作'))),
          tbody)),
    ),
  );
}

/* ---------- 10.2 开发者申请审批 ---------- */
async function developerApplications(reload) {
  const { data, error } = await withTimeout(
    sb().from('developer_applications')
      .select('id,user_id,reason,status,note,created_at,reviewed_at,reviewed_by')
      .order('created_at', { ascending: false }).limit(300),
    12000,
  );
  if (error) throw new Error(normalizeError(error));

  const rows = data || [];
  const pending = rows.filter((r) => r.status === 'pending').length;
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const names = {};
  if (ids.length) {
    const { data: ps } = await withTimeout(
      sb().from('profiles').select('id,username').in('id', ids), 12000,
    );
    (ps || []).forEach((p) => { names[p.id] = p.username; });
  }

  const tbody = h('tbody');

  async function decide(a, approve, note) {
    try {
      const { data: r, error: e } = await withTimeout(
        sb().rpc('review_developer_application', {
          p_id: a.id, p_approve: approve, p_note: note || '',
        }), 12000,
      );
      if (e) throw e;
      if (r && r.ok === false) throw new Error(r.error || '操作失败');
      toast(approve ? '已通过，账号已升级为开发者' : '已驳回');
      await reload();
    } catch (e) { toast(normalizeError(e), 'error'); }
  }

  rows.forEach((a) => {
    const name = names[a.user_id] || String(a.user_id).slice(0, 8);
    const isPending = a.status === 'pending';

    const yes = h('button.btn.btn-primary.btn-sm', { type: 'button' }, '通过');
    yes.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '通过开发者申请',
        message: `将把「${name}」升级为开发者账号，并在其个人主页显示开发者铭牌。`,
        okText: '通过并升级',
      });
      if (ok) decide(a, true, '');
    });

    const no = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '驳回');
    no.addEventListener('click', () => {
      const input = h('input.input', { placeholder: '驳回原因（可选）', maxlength: '200' });
      modal({
        title: `驳回「${name}」的开发者申请`,
        body: h('div', h('p.small', '申请原因：'), h('p', a.reason), h('div', { style: { marginTop: '14px' } }, input)),
        actions: [
          { label: '取消', kind: 'btn-ghost' },
          {
            label: '确认驳回',
            kind: 'btn-danger',
            onClick: (close) => { close(); decide(a, false, input.value.trim()); },
          },
        ],
      });
    });

    tbody.appendChild(h('tr',
      h('td', name),
      h('td.dev-reason', a.reason),
      h('td', isPending ? statusBadge('warn', '待审核')
        : a.status === 'approved' ? statusBadge('ok', '已通过') : h('span.badge', '已驳回')),
      h('td.small', absTime(a.created_at)),
      h('td.small', a.note || '—'),
      h('td', isPending ? h('div.actions', yes, no) : null),
    ));
  });

  return h('div',
    pending ? h('div.draft-tip', `当前有 ${pending} 条待审核的开发者申请`) : null,
    h('div.admin-card',
      h('div.admin-table-wrap',
        h('table.admin-table',
          h('thead', h('tr',
            h('th', '用户'), h('th', '申请原因'), h('th', '状态'),
            h('th', '提交时间'), h('th', '备注'), h('th', '操作'),
          )),
          tbody,
        ),
      ),
    ),
    h('p.small', { style: { marginTop: '12px' } }, '审批通过会由服务端原子升级账号；前端不直接写入开发者字段。'),
  );
}

/* ---------- 10.3 OAuth 登录账号申请审批 ---------- */
async function oauthAccountApplications(reload) {
  const { data, error } = await withTimeout(
    sb().from('oauth_account_applications')
      .select('id,user_id,app_name,reason,redirect_uri,status,note,open_account_id,created_at,reviewed_at')
      .order('created_at', { ascending: false }).limit(300),
    12000,
  );
  if (error) throw new Error(normalizeError(error));

  const rows = data || [];
  const pending = rows.filter((r) => r.status === 'pending').length;
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const names = {};
  if (ids.length) {
    const { data: ps } = await withTimeout(
      sb().from('profiles').select('id,username').in('id', ids), 12000,
    );
    (ps || []).forEach((p) => { names[p.id] = p.username; });
  }

  async function decide(a, approve, note) {
    try {
      const { data: r, error: e } = await withTimeout(
        sb().rpc('review_oauth_account_application', {
          p_id: a.id, p_approve: approve, p_note: note || '',
        }), 12000,
      );
      if (e) throw e;
      if (r && r.ok === false) {
        // 服务端已捕获内部异常，原样带出真实原因（含 SQLSTATE 与排查提示）
        const hint = r.hint ? `\n排查提示：${r.hint}` : '';
        throw new Error(`${r.error || '服务端处理失败'}${r.sqlstate ? `（${r.sqlstate}）` : ''}${hint}`);
      }
      toast(approve ? '已通过，OAuth 登录账号已创建' : '已驳回');
      await reload();
    } catch (e) {
      const msg = String(e && (e.message || e.details) || '');
      // RPC 未部署时（PGRST202 / 42883 / 函数不存在）改用管理员直写兜底
      if (e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(msg))) {
        const ok = await fallbackDecide(a, approve, note);
        if (ok) { toast(approve ? '已通过，OAuth 登录账号已创建' : '已驳回'); await reload(); return; }
      }
      toast(detailError(e), 'error');
      if (window.console) console.error('[review_oauth_account_application]', e);
      modal({
        title: '审批失败：服务端返回的错误',
        body: h('div',
          h('p.small', '以下为数据库返回的原始信息，可复制反馈给运维排查：'),
          h('pre', {
            style: {
              whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0,
              padding: '10px 12px', borderRadius: '8px', fontSize: '12px',
              lineHeight: 1.6, background: 'var(--bg-alt)',
            },
          }, detailError(e)),
        ),
        actions: [{ label: '关闭', kind: 'btn-ghost' }],
      });
    }
  }

  /* 兜底：RPC 不可用时由管理员会话创建开放账号
   *
   * 不能直接 insert open_accounts —— uid_enc / uid_hash 依赖服务端密钥
   * （app_secrets.account_secret）与 pgcrypto，前端无法生成，
   * 直插必然撞 NOT NULL。统一交由 admin_create_open_account 处理，
   * 它内部与 public.open_account_create_row() 共用同一套列填充逻辑。
   * 若该 RPC 不存在（PGRST202），说明线上缺补丁，需要执行
   * backend/supabase/patches/2026-12-18-open-account-create-fix.sql。 */
  async function insertOpenAccount(name) {
    const { data, error } = await withTimeout(
      sb().rpc('admin_create_open_account', {
        p_name: name,
        p_bind_username: '',
        p_caps: {},
      }), 12000,
    );
    if (error) throw error;
    if (!data) throw new Error('创建开放账号失败：服务端未返回结果');
    return data;                              // { id, public_id, uid }
  }

  async function fallbackDecide(a, approve, note) {
    try {
      let uid = null;
      if (approve) {
        const acc = await insertOpenAccount(a.app_name);
        uid = acc ? acc.id : null;
      }
      const { error: e2 } = await withTimeout(
        sb().from('oauth_account_applications').update({
          status: approve ? 'approved' : 'rejected',
          note: note || null,
          open_account_id: uid,
          reviewed_at: new Date().toISOString(),
        }).eq('id', a.id), 12000,
      );
      if (e2) throw e2;
      return true;
    } catch (e) {
      toast(detailError(e), 'error');
      if (window.console) console.error('[fallbackDecide]', e);
      return false;
    }
  }

  const tbody = h('tbody');
  rows.forEach((a) => {
    const name = names[a.user_id] || String(a.user_id).slice(0, 8);
    const isPending = a.status === 'pending';

    const yes = h('button.btn.btn-primary.btn-sm', { type: 'button' }, '通过');
    yes.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '通过 OAuth 登录账号申请',
        message: `将为「${name}」创建 OAuth 登录账号「${a.app_name}」，生成开放账号 UID（默认不开启任何权限位）。`,
        okText: '通过并创建',
      });
      if (ok) decide(a, true, '');
    });

    const no = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '驳回');
    no.addEventListener('click', () => {
      const input = h('input.input', { placeholder: '驳回原因（可选）', maxlength: '200' });
      modal({
        title: `驳回「${a.app_name}」的 OAuth 账号申请`,
        body: h('div', h('p.small', '申请人：', name), h('p.small', '用途说明：'), h('p', a.reason), h('div', { style: { marginTop: '14px' } }, input)),
        actions: [
          { label: '取消', kind: 'btn-ghost' },
          { label: '确认驳回', kind: 'btn-danger', onClick: (close) => { close(); decide(a, false, input.value.trim()); } },
        ],
      });
    });

    tbody.appendChild(h('tr',
      h('td', a.app_name),
      h('td.small', name),
      h('td.dev-reason', a.reason),
      h('td.small', a.redirect_uri || '—'),
      h('td', isPending ? statusBadge('warn', '待审核')
        : a.status === 'approved' ? statusBadge('ok', '已通过') : h('span.badge', '已驳回')),
      h('td.small', a.open_account_id ? h('code', String(a.open_account_id)) : (a.note || '—')),
      h('td.small', absTime(a.created_at)),
      h('td', isPending ? h('div.actions', yes, no) : null),
    ));
  });

  return h('div',
    pending ? h('div.draft-tip', `当前有 ${pending} 条待审核的 OAuth 登录账号申请`) : null,
    h('div.admin-card',
      h('div.admin-table-wrap',
        h('table.admin-table',
          h('thead', h('tr',
            h('th', '账号名称'), h('th', '申请人'), h('th', '用途说明'), h('th', '回调地址'),
            h('th', '状态'), h('th', '开放账号 UID / 备注'), h('th', '提交时间'), h('th', '操作'),
          )),
          tbody,
        ),
      ),
    ),
    h('p.small', { style: { marginTop: '12px' } }, '审批通过会由服务端原子创建开放账号（默认不开启任何权限位）；前端不直接写入 open_accounts。'),
  );
}

/* ================= 14. 活动管理 ================= */
/* ---------- 10.4 开放平台账号（open_api 权限位管理） ---------- */
const OPEN_PERMS = [
  ['can_get_info', 'get_info', '查询资料'],
  ['can_get_power', 'get_power', '查询电力'],
  ['can_checkin', 'checkin', '每日签到'],
  ['can_add_power', 'add_power', '增加电力'],
  ['can_deduct_power', 'deduct_power', '扣减电力'],
];

/* RLS 未就绪时给出可执行的提示，而不是一句归一化的「操作失败」 */
function rlsHint(e) {
  const code = String((e && e.code) || '');
  const msg = String((e && (e.message || e.details)) || '');
  if (code === '42501' || /permission denied|row-level security/i.test(msg)) {
    return '权限不足：请先在 SQL Editor 执行 2026-12-18-open-accounts-admin.sql（open_accounts 缺少管理员 update 策略）';
  }
  if (code === 'PGRST202' || /could not find the function|schema cache/i.test(msg)) {
    return '服务端缺少函数：请先在 SQL Editor 执行 2026-12-18-open-account-create-fix.sql（创建 open_account_create_row 并重写审批函数）';
  }
  return detailError(e);
}

function copyBtn(text, label = '复制') {
  const b = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, label);
  b.addEventListener('click', async () => {
    const ok = await copyText(text);
    if (!ok) { toast('复制失败，请手动选中后复制', 'error'); return; }
    b.textContent = '已复制';
    setTimeout(() => { b.textContent = label; }, 1400);
  });
  return b;
}

async function openAccounts() {
  const host = h('div');

  function paint(rows) {
    const tbody = h('tbody');

    if (!rows.length) {
      tbody.append(h('tr', h('td', { colspan: '5' },
        h('div.small', { style: { padding: '18px 4px', color: 'var(--text-2)' } },
          '暂无开放账号。在「注册申请审核」里通过一条 OAuth 账号申请后，新账号会出现在这里，默认不开启任何权限位；玩家也可以在 /open-api 页面自助领取。'))));
    }

    rows.forEach((r) => {
      const pid = r.public_id || '';
      const nameCell = h('td',
        h('div', { style: { fontWeight: '500' } }, r.name || '（未命名）'),
        h('div.small', { style: { color: 'var(--text-3)', marginTop: '2px' } },
          r.created_at ? `创建于 ${relTime(r.created_at)}` : ''),
      );

      const uidCell = h('td',
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          h('button.btn.btn-primary.btn-sm', {
            type: 'button',
            onClick: (ev) => viewUid(r, ev.currentTarget),
          }, '查看 UID'),
        ),
        h('div.small', { style: { color: 'var(--text-3)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' } },
          h('span', 'public_id '),
          h('code', { style: { fontSize: '11px' } }, pid || '—'),
          pid ? copyBtn(pid) : null,
        ),
        h('div.small', { style: { color: 'var(--text-3)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px' } },
          h('span', 'id '), h('code', { style: { fontSize: '11px' } }, String(r.id).slice(0, 8) + '…'),
          copyBtn(String(r.id), '复制 id'),
        ),
      );

      const disabled = String(r.status || '').toLowerCase() === 'disabled';
      const statusCell = h('td',
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          statusBadge(disabled ? 'danger' : 'ok', r.status || '未知'),
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: () => setStatus(r, disabled ? 'active' : 'disabled'),
          }, disabled ? '启用' : '停用'),
        ),
      );

      const permCell = h('td',
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(120px, 1fr))', gap: '6px 10px' } },
          ...OPEN_PERMS.map(([key, action, label]) => {
            const cb = h('input', { type: 'checkbox', checked: Boolean(r[key]) });
            cb.addEventListener('change', () => setPerm(r, key, cb.checked, cb));
            return h('label.switch', { title: `${key} → ${action}` },
              cb, h('span.small', `${label}`));
          }),
        ),
      );

      tbody.append(h('tr', nameCell, uidCell, statusCell, permCell,
        h('td.small', r.created_at ? absTime(r.created_at) : '—')));
    });

    host.replaceChildren(h('div',
      head('开放平台账号',
        `共 ${rows.length} 个账号。权限位改动立即生效，模组下一次调用 open_api 即按新权限校验。`,
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onClick: load }, '刷新')),
      h('div.admin-card',
        h('div.admin-table-wrap',
          h('table.admin-table',
            h('thead', h('tr',
              h('th', '账号名称'), h('th', 'UID（p_uid）'), h('th', '状态'),
              h('th', '权限位（对应 action）'), h('th', '创建时间'),
            )),
            tbody,
          ),
        ),
      ),
      h('p.small', { style: { marginTop: '12px' } },
        '模组调用 open_api 时使用的 p_uid，是「查看 UID」里那段以 ok_ 开头的字符串。public_id 与 id 都不能用于调用，传错值只会返回「UID 无效」。'),
      h('p.small', { style: { marginTop: '6px' } },
        '权限位逐项独立，新账号默认全部关闭；仅 ping 不需要任何权限位。'),
    ));
  }

  /* p_uid 的真实值只能由服务端解密得到（uid_enc = base64(pgp_sym_encrypt(uid))）。
   * public_id 与 id 都不能用于 open_api —— 后者按 uid_hash 匹配，
   * 传错值只会得到「UID 无效」。 */
  async function viewUid(r, btn) {
    if (btn) btn.disabled = true;
    try {
      const { data, error } = await withTimeout(
        sb().rpc('admin_view_open_uid', { p_account: r.id }), 12000,
      );
      if (error) throw error;
      if (!data) { toast('该账号没有可解密的 UID', 'error'); return; }
      const uid = String(data);
      modal({
        title: `UID · ${r.name || '未命名账号'}`,
        body: h('div',
          h('p.small', '把这段 UID 填进模组配置即可调用 open_api。它是该账号的唯一凭证，请勿公开。'),
          h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: '8px',
              marginTop: '10px', flexWrap: 'wrap',
            },
          },
          h('code', {
            style: {
              flex: '1 1 320px', wordBreak: 'break-all',
              padding: '8px 10px', borderRadius: '8px',
              background: 'var(--surface-2, rgba(255,255,255,.04))',
              fontSize: '12px', lineHeight: '1.6',
            },
          }, uid),
          copyBtn(uid, '复制 UID')),
          h('p.small', { style: { marginTop: '12px', color: 'var(--text-3)' } },
            `public_id：${r.public_id || '—'}（仅用于展示，不能当作 p_uid 调用）`),
        ),
        actions: [{ label: '关闭', kind: 'btn-ghost' }],
      });
    } catch (e) {
      toast(rlsHint(e), 'error');
      if (window.console) console.error('[viewUid]', e);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function setPerm(r, key, val, cb) {
    cb.disabled = true;
    const { error } = await withTimeout(
      sb().from('open_accounts').update({ [key]: val }).eq('id', r.id), 12000,
    );
    cb.disabled = false;
    if (error) { cb.checked = !val; toast(rlsHint(error), 'error'); return; }
    r[key] = val;
    toast(`${r.name || r.public_id || '账号'}：${key} 已${val ? '开启' : '关闭'}`);
  }

  async function setStatus(r, next) {
    const { error } = await withTimeout(
      sb().from('open_accounts').update({ status: next }).eq('id', r.id), 12000,
    );
    if (error) { toast(rlsHint(error), 'error'); return; }
    r.status = next;
    toast(`已${next === 'disabled' ? '停用' : '启用'}：${r.name || r.public_id || ''}`);
    load();
  }

  async function load() {
    host.replaceChildren(h('div', h('div.sk.sk-title'), h('div.sk', { style: { height: '220px', borderRadius: '16px' } })));
    try {
      const { data, error } = await withTimeout(
        sb().from('open_accounts').select('*').order('created_at', { ascending: false }).limit(500),
        12000,
      );
      if (error) throw new Error(normalizeError(error));
      paint(data || []);
    } catch (e) {
      host.replaceChildren(h('div.card', emptyBlock('加载失败', normalizeError(e),
        h('button.btn.btn-primary', { type: 'button', onClick: load }, '重试'))));
    }
  }

  await load();
  return host;
}

async function events() {
  const { data, error } = await withTimeout(
    sb().from('events').select('*').order('created_at', { ascending: false }).limit(200), 12000,
  );
  if (error) throw new Error(normalizeError(error));

  const list = data || [];

  let counts = {};
  if (list.length) {
    const { data: rows } = await withTimeout(
      sb().from('event_signups').select('event_id').in('event_id', list.map((e) => e.id)), 12000,
    );
    (rows || []).forEach((r) => { counts[r.event_id] = (counts[r.event_id] || 0) + 1; });
  }

  const name = h('input.input', { maxlength: '80', 'data-draft': 'name' });
  const desc = h('textarea.textarea', { 'data-draft': 'desc' });
  const start = h('input.input', { type: 'datetime-local', 'data-draft': 'start' });
  const end = h('input.input', { type: 'datetime-local', 'data-draft': 'end' });
  const signup = h('input', { type: 'checkbox', 'data-draft': 'signup' });
  signup.checked = true;   // 报名开关默认开启

  const form = h('div', { id: 'ev-form' },
    h('div.form-grid',
      h('div.field.full', h('label', '名称'), name),
      h('div.field.full', h('label', '说明'), desc),
      h('div.field', h('label', '开始时间'), start),
      h('div.field', h('label', '结束时间'), end),
    ),
    h('label.check', { style: { marginTop: '12px' } }, signup, h('span', '开放报名')),
  );
  const tipHost = h('div');
  bindDraft(form, 'events', tipHost);

  const create = h('button.btn.btn-primary', { type: 'button' }, '新建活动');
  create.addEventListener('click', async () => {
    clearErrors(form);
    if (!name.value.trim()) { setFieldError(name, '请填写名称'); return; }
    loadingButton(create, true);
    try {
      const { error: e } = await sb().from('events').insert({
        name: name.value.trim(),
        description: desc.value.trim(),
        starts_at: start.value ? new Date(start.value).toISOString() : null,
        ends_at: end.value ? new Date(end.value).toISOString() : null,
        signup_enabled: signup.checked,
        enabled: true,
      });
      if (e) throw e;
      clearDraft('events');
      toast('已创建');
      location.reload();
    } catch (e) { toast(normalizeError(e), 'error'); loadingButton(create, false); }
  });

  const tbody = h('tbody');
  list.forEach((ev) => {
    tbody.appendChild(h('tr',
      h('td', ev.name),
      h('td.small', absTime(ev.starts_at) || '—'),
      h('td.small', absTime(ev.ends_at) || '—'),
      h('td.num', counts[ev.id] || 0),
      h('td', ev.enabled ? statusBadge('ok', '启用') : h('span.badge', '停用')),
      h('td', ev.signup_enabled ? statusBadge('brand', '报名中') : h('span.badge', '关闭')),
      h('td', h('div.actions',
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: async () => {
            const next = !ev.enabled;
            const ok = await confirmDialog({
              title: next ? '启用活动' : '停用活动',
              message: next ? `启用后「${ev.name}」会重新在前台展示，确定继续？` : `停用后「${ev.name}」将不再在前台展示，确定继续？`,
              okText: next ? '启用' : '停用',
              danger: !next,
            });
            if (!ok) return;
            const { error: e } = await sb().from('events').update({ enabled: next }).eq('id', ev.id);
            if (e) { toast(normalizeError(e), 'error'); return; }
            toast('已更新'); location.reload();
          },
        }, ev.enabled ? '停用' : '启用'),
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: async () => {
            const next = !ev.signup_enabled;
            const ok = await confirmDialog({
              title: next ? '开启报名' : '关闭报名',
              message: next ? `开启后玩家可以报名「${ev.name}」，确定继续？` : `关闭后玩家将无法报名「${ev.name}」，确定继续？`,
              okText: next ? '开启报名' : '关闭报名',
              danger: !next,
            });
            if (!ok) return;
            const { error: e } = await sb().from('events').update({ signup_enabled: next }).eq('id', ev.id);
            if (e) { toast(normalizeError(e), 'error'); return; }
            toast('已更新'); location.reload();
          },
        }, ev.signup_enabled ? '关闭报名' : '开启报名'),
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: async () => {
            const ok = await confirmDialog({
              title: '删除活动',
              message: `将删除「${ev.name}」及其全部报名记录，不可恢复。`,
              okText: '删除', danger: true,
            });
            if (!ok) return;
            const { error: e } = await sb().from('events').delete().eq('id', ev.id);
            if (e) { toast(normalizeError(e), 'error'); return; }
            toast('已删除'); location.reload();
          },
        }, '删除'),
      )),
    ));
  });

  return h('div',
    head('活动管理', '报名开关默认开启。'),
    tipHost,
    h('div.admin-card', h('h3', '新建活动'), form, h('div', { style: { marginTop: '14px' } }, create)),
    h('div.admin-card',
      h('h3', '活动列表'),
      h('div.admin-table-wrap',
        h('table.admin-table',
          h('thead', h('tr', h('th', '名称'), h('th', '开始'), h('th', '结束'), h('th', '报名人数'),
            h('th', '活动开关'), h('th', '报名开关'), h('th', '操作'))),
          tbody)),
    ),
  );
}

/* ================= 15. 游戏实录审核 ================= */
async function records() {
  const { data, error } = await withTimeout(
    sb().from('game_records')
      .select('id,player_name,coordinates,image_url,status,created_at,user_id')
      .order('created_at', { ascending: false }).limit(200),
    12000,
  );
  if (error) throw new Error(normalizeError(error));

  const list = data || [];
  const tbody = h('tbody');

  list.forEach((r) => {
    tbody.appendChild(h('tr',
      h('td', h('img', { src: r.image_url, alt: '', width: 96, height: 60, loading: 'lazy', style: { borderRadius: '6px', objectFit: 'cover' } })),
      h('td', r.player_name),
      h('td.mono.small', r.coordinates),
      h('td.small', String(r.user_id).slice(0, 8)),
      h('td', r.status === 'approved' ? statusBadge('ok', '已通过') : r.status === 'rejected' ? h('span.badge', '已拒绝') : statusBadge('warn', '待审核')),
      h('td', h('div.actions',
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: () => setStatus(r, 'approved'),
        }, '通过'),
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: () => setStatus(r, 'rejected'),
        }, '拒绝'),
        h('button.btn.btn-ghost.btn-sm', {
          type: 'button',
          onClick: async () => {
            const ok = await confirmDialog({ title: '删除实录', message: '删除后不可恢复。', okText: '删除', danger: true });
            if (!ok) return;
            const { error: e } = await sb().from('game_records').delete().eq('id', r.id);
            if (e) { toast(normalizeError(e), 'error'); return; }
            toast('已删除'); location.reload();
          },
        }, '删除'),
      )),
    ));
  });

  async function setStatus(r, s) {
    const approved = s === 'approved';
    const ok = await confirmDialog({
      title: approved ? '通过实录' : '拒绝实录',
      message: approved
        ? `通过后「${r.player_name}」的实录将在前台公开展示，确定继续？`
        : `拒绝后「${r.player_name}」的实录不会在前台展示，确定继续？`,
      okText: approved ? '通过' : '拒绝',
      danger: !approved,
    });
    if (!ok) return;
    const { error: e } = await sb().from('game_records').update({ status: s }).eq('id', r.id);
    if (e) { toast(normalizeError(e), 'error'); return; }
    cacheDropPrefixLocal('records');
    toast('已更新');
    location.reload();
  }

  return h('div',
    head('游戏实录', '审核通过后才会在前台展示。'),
    h('div.admin-card',
      h('div.admin-table-wrap',
        h('table.admin-table',
          h('thead', h('tr', h('th', '截图'), h('th', '玩家名'), h('th', '坐标'), h('th', '提交人'), h('th', '状态'), h('th', '操作'))),
          tbody)),
    ),
  );
}

/* ================= 16. 协议设置 ================= */
async function agreement() {
  const { site } = await settingsRows();
  const title = h('input.input', { 'data-draft': 'title', value: site.agreement_title || '服务协议与免责声明' });
  const text = h('textarea.textarea', { style: { minHeight: '240px' }, 'data-draft': 'text' }, site.agreement_text || '');
  const required = h('input', { type: 'checkbox', 'data-draft': 'required' });
  required.checked = site.agreement_required !== false;

  const tipHost = h('div');
  const form = h('div',
    h('div.field', h('label', '协议标题'), title),
    h('div', { style: { height: '12px' } }),
    h('div.field', h('label', '协议正文'), text),
    h('label.check', { style: { marginTop: '12px' } }, required, h('span', '首次访问必须同意')),
  );
  bindDraft(form, 'agreement', tipHost);

  const save = h('button.btn.btn-primary', { type: 'button' }, '保存协议');
  save.addEventListener('click', async () => {
    loadingButton(save, true);
    try {
      await saveSetting('site', {
        ...site,
        agreement_title: title.value.trim() || '服务协议与免责声明',
        agreement_text: text.value,
        agreement_required: required.checked,
      });
      clearDraft('agreement');
      toast('已保存，前台立即生效');
    } catch (e) { toast(normalizeError(e), 'error'); } finally { loadingButton(save, false); }
  });

  return h('div',
    head('协议设置', '保存后前台立即生效。'),
    tipHost,
    h('div.admin-card',
      form,
      h('p.small', { style: { marginTop: '10px' } }, '保存后前台立即生效。'),
      h('div', { style: { marginTop: '16px' } }, save),
    ),
  );
}

/* ================= 17. 服务器设置 ================= */
async function server() {
  const { site, server: s } = await settingsRows();

  const name = h('input.input', { 'data-draft': 'name', value: s.name || '66qn 我的世界服务器' });
  const ip = h('input.input', { 'data-draft': 'ip', value: s.ip || '' });
  const port = h('input.input', { type: 'number', min: '0', 'data-draft': 'port', value: String(s.port ?? '') });
  const version = h('input.input', { 'data-draft': 'version', value: s.version || '' });
  const edition = h('input.input', { 'data-draft': 'edition', value: s.edition || 'Java 创新探索' });
  const online = h('input.input', { type: 'number', 'data-draft': 'online', value: String(s.online ?? '') });
  const maxPlayers = h('input.input', { type: 'number', 'data-draft': 'max', value: String(s.maxPlayers || 20) });
  const motd = h('input.input', { 'data-draft': 'motd', value: s.motd || '' });

  const siteTitle = h('input.input', { 'data-draft': 'siteTitle', value: site.title || '66qn' });
  const slogan = h('input.input', { 'data-draft': 'slogan', value: site.slogan || '创新探索 · 自由建造' });

  const tipHost = h('div');
  const form = h('div',
    h('div.form-grid',
      h('div.field.full', h('label', '服务器名称'), name),
      h('div.field', h('label', 'IP'), ip),
      h('div.field', h('label', '端口'), port, h('span.hint', '留空、填 0 或 25565 均不显示端口')),
      h('div.field', h('label', '版本'), version),
      h('div.field', h('label', '服务器类型（展示用）'), edition),
      h('div.field', h('label', '在线人数（手动值，可留空）'), online),
      h('div.field', h('label', '最大人数（默认 20）'), maxPlayers),
      h('div.field.full', h('label', 'MOTD'), motd),
    ),
    h('h3', { style: { marginTop: '24px' } }, '站点文案'),
    h('div.form-grid',
      h('div.field', h('label', '站点标题'), siteTitle),
      h('div.field', h('label', '副标题（首页大标题第二行）'), slogan),
    ),
  );
  bindDraft(form, 'server', tipHost);

  const save = h('button.btn.btn-primary', { type: 'button' }, '保存设置');
  save.addEventListener('click', async () => {
    if (!ip.value.trim()) { toast('请填写服务器 IP', 'error'); return; }
    loadingButton(save, true);
    try {
      await saveSetting('server', {
        ...s,
        name: name.value.trim(),
        ip: ip.value.trim(),
        port: String(port.value).trim(),
        version: version.value.trim(),
        edition: edition.value.trim() || 'Java 创新探索',
        online: online.value === '' ? null : Number(online.value),
        maxPlayers: Number(maxPlayers.value) || 20,
        motd: motd.value.trim(),
      });
      await saveSetting('site', {
        ...site,
        title: siteTitle.value.trim() || '66qn',
        slogan: slogan.value.trim(),
      });
      clearDraft('server');
      toast('已保存，前台刷新即生效');
    } catch (e) { toast(normalizeError(e), 'error'); } finally { loadingButton(save, false); }
  });

  return h('div',
    head('服务器设置', '保存后前台立即生效。'),
    tipHost,
    h('div.admin-card',
      form,
      h('p.small', { style: { marginTop: '10px' } }, '在线人数优先使用实时查询结果，查询失败时回退为手动值。'),
      h('div', { style: { marginTop: '16px' } }, save),
    ),
  );
}
