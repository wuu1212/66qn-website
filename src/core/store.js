/* 全局状态：会话、档案、站点配置、协议 */

import { clientReady, sb, withTimeout, normalizeError } from './http.js?v=20261216h';
import { cacheGet, cacheSet, cacheDropPrefix, saveSiteSnapshot, readSiteSnapshot, TTL } from './cache.js?v=20261216h';
import { h, toast, confirmDialog } from './util.js?v=20261216h';

export const state = {
  user: null,      // auth user
  profile: null,   // profiles 行
  isAdmin: false,
  site: null,      // server_settings.site
  server: null,    // server_settings.server
  ready: false,
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(evt) { for (const fn of [...listeners]) { try { fn(evt, state); } catch (e) { /* 单个订阅异常不影响其他 */ } } }

/* ---------- 会话 ---------- */
export async function initSession() {
  const c = await clientReady();
  try {
    const { data } = await withTimeout(c.auth.getSession(), 12000);
    const session = data && data.session;
    if (session && session.user) {
      state.user = session.user;
      await loadProfile(session.user.id);
    }
  } catch (e) { /* 会话读取失败按未登录处理 */ }
  state.ready = true;
  emit('session');
  return state.user;
}

export async function loadProfile(uid) {
  try {
    const c = sb();
    const { data, error } = await withTimeout(
      c.from('profiles').select('*').eq('id', uid).maybeSingle(), 12000,
    );
    if (error) throw error;
    state.profile = data || null;
    state.isAdmin = Boolean(data && data.role === 'admin' && data.status === 'active');
  } catch (e) {
    state.profile = null;
    state.isAdmin = false;
  }
  emit('profile');
  return state.profile;
}

export function onAuthChange(handler) {
  clientReady().then((c) => {
    c.auth.onAuthStateChange(async (event, session) => {
      // TOKEN_REFRESHED 只在标签页获得焦点时触发：只刷导航，绝不重绘页面
      if (event === 'TOKEN_REFRESHED') {
        if (session && session.user) {
          state.user = session.user;
          await loadProfile(session.user.id);
        }
        emit('token');
        return;
      }
      if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        if (session && session.user) {
          state.user = session.user;
          await loadProfile(session.user.id);
          emit('signin');
          if (handler) handler(event);
        }
        return;
      }
      if (event === 'SIGNED_OUT') {
        state.user = null; state.profile = null; state.isAdmin = false;
        emit('signout');
        if (handler) handler(event);
        return;
      }
      if (event === 'PASSWORD_RECOVERY') {
        emit('recovery');
        if (handler) handler(event);
      }
    });
  }).catch(() => { /* 依赖不可用时不阻断页面 */ });
}

export async function signOut() {
  try { await sb().auth.signOut(); } catch (e) { /* 即使失败也要清本地态 */ }
  state.user = null; state.profile = null; state.isAdmin = false;
  cacheDropPrefix('me:');
  emit('signout');
}

/* ---------- 站点配置 ---------- */
export function siteSnapshot() {
  return readSiteSnapshot();
}

export async function loadSite(force = false) {
  const key = 'cfg:site';
  if (!force) {
    const hit = cacheGet(key);
    if (hit && hit.site) {
      state.site = hit.site;
      state.server = hit.server;
      emit('site');
      return hit;
    }
  }

  try {
    const c = sb();
    const { data, error } = await withTimeout(
      c.from('server_settings').select('key,value').in('key', ['site', 'server']), 12000,
    );
    if (error) throw error;
    const map = {};
    (data || []).forEach((r) => { map[r.key] = r.value || {}; });
    state.site = map.site || {};
    state.server = map.server || {};
    cacheSet(key, { site: state.site, server: state.server }, TTL);
    saveSiteSnapshot(state.site);
    emit('site');
    return { site: state.site, server: state.server };
  } catch (e) {
    // 网络失败：退回 Cookie 快照，保证页面仍有基本内容
    const snap = readSiteSnapshot();
    if (snap) { state.site = snap; emit('site'); }
    return { site: state.site, server: state.server };
  }
}

export function dropSiteCache() {
  cacheDropPrefix('cfg:');
}

/* ---------- 站点文案快捷取值 ---------- */
// 历史文案里遗留的「原版生存」统一修正为「创新探索」，避免前台出现错误定位
function fixCopy(text) {
  return String(text ?? '').replace(/原版生存/g, '创新探索');
}

export function siteText() {
  const s = state.site || {};
  return {
    title: s.title || '66qn',
    slogan: fixCopy(s.slogan) || '创新探索 · 自由建造',
    qq: s.qq_group || 'https://qm.qq.com/q/bZNAGK8Rs4',
    bilibili: s.bilibili || 'https://space.bilibili.com/3546783978359356',
    landmarks: s.landmarks || 'https://gaox.s.gy/66qn',
  };
}

export function serverInfo() {
  const s = state.server || {};
  const ip = s.ip && s.ip !== '待填写' ? s.ip : '';

  // 端口可选：留空、填 0、或使用默认 25565 时都不显示端口后缀
  // （域名已配置 SRV 或走默认端口时，客户端只填域名即可连入）
  const rawPort = String(s.port ?? '').trim();
  const noPort = rawPort === '' || rawPort === '0' || rawPort === '25565';
  const port = noPort ? '' : rawPort;

  return {
    name: s.name || '66qn 我的世界服务器',
    edition: fixCopy(s.edition) || 'Java 创新探索',
    ip,
    port,
    version: s.version && s.version !== '待填写' ? s.version : '',
    motd: s.motd || '',
    maxPlayers: Number(s.maxPlayers) || 20,
    address: ip ? (port ? `${ip}:${port}` : ip) : '',
  };
}

export function flag(key, fallback) {
  const s = state.site || {};
  const v = s[key];
  return v === undefined || v === null ? fallback : v;
}

/* ---------- 协议 ---------- */
const AGREE_KEY = 'qn_agreed_v';
const AGREE_VERSION = '1';

export function agreed() {
  return window.qnCookie.get(AGREE_KEY) === AGREE_VERSION;
}

export async function agree() {
  window.qnCookie.set(AGREE_KEY, AGREE_VERSION, 3650);
  try { localStorage.setItem('qn_agreed_at', new Date().toISOString()); } catch (e) { /* ignore */ }
  if (state.user) {
    try {
      await sb().from('agreements').upsert(
        { user_id: state.user.id, version: AGREE_VERSION, accepted_at: new Date().toISOString() },
        { onConflict: 'user_id,version' },
      );
    } catch (e) { /* 游客或策略限制：本地已记录即可 */ }
  }
  emit('agree');
}

/* ---------- 权限守卫 ---------- */
export function requireLogin(navigate, next) {
  if (state.user) return true;
  toast('请先登录', 'error');
  navigate('/login' + (next ? `?next=${encodeURIComponent(next)}` : ''));
  return false;
}

export function requireAdmin() {
  return state.isAdmin;
}

/* ---------- 导航区渲染 ---------- */
export function renderNavUser(navigate) {
  const el = document.getElementById('nav-user');
  if (!el) return;
  el.replaceChildren();

  if (state.user) {
    const p = state.profile || {};
    const name = p.username || (state.user.email || '玩家');
    const chip = h('a.user-chip', { href: `/profile/${state.user.id}`, 'data-link': '' },
      h('span.avatar', { style: { width: '28px', height: '28px', fontSize: '12px' } },
        p.avatar_url ? h('img', { src: p.avatar_url, alt: '', width: 28, height: 28, loading: 'lazy' }) : String(name).slice(0, 1).toUpperCase()),
      h('span.name', name),
    );
    const img = chip.querySelector('img');
    if (img) img.addEventListener('error', () => { img.remove(); chip.querySelector('.avatar').textContent = String(name).slice(0, 1).toUpperCase(); }, { once: true });

    el.appendChild(chip);
    if (state.isAdmin) {
      el.appendChild(h('a.btn.btn-ghost.btn-sm', { href: '/admin', 'data-link': '' }, '管理'));
    }
    el.appendChild(h('button.btn.btn-ghost.btn-sm', {
      type: 'button',
      onClick: async () => {
        const ok = await confirmDialog({ title: '退出登录', message: '确定退出当前账号？', okText: '退出' });
        if (!ok) return;
        await signOut();
        toast('已退出登录');
        navigate(location.pathname + location.search, { force: true });
      },
    }, '退出'));
  } else {
    el.appendChild(h('a.btn.btn-ghost.btn-sm', { href: '/login', 'data-link': '' }, '登录'));
    el.appendChild(h('a.btn.btn-primary.btn-sm', { href: '/register', 'data-link': '' }, '注册'));
  }
}
