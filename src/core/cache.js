/* 缓存：内存 + localStorage（30 分钟 TTL）+ Cookie 首屏快照 */

const NS = 'qn:';
export const TTL = 30 * 60 * 1000;
const mem = new Map();

function safeParse(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}

export function cacheGet(key) {
  const k = NS + key;
  const now = Date.now();

  const m = mem.get(k);
  if (m && m.exp > now) return m.val;
  if (m) mem.delete(k);

  try {
    const raw = localStorage.getItem(k);
    if (!raw) return null;
    const rec = safeParse(raw);
    if (!rec || typeof rec !== 'object') return null;
    if (!rec.exp || rec.exp <= now) { localStorage.removeItem(k); return null; }
    mem.set(k, rec);
    return rec.val;
  } catch (e) { return null; }
}

export function cacheSet(key, val, ttl = TTL) {
  const k = NS + key;
  const rec = { val, exp: Date.now() + ttl };
  mem.set(k, rec);
  try { localStorage.setItem(k, JSON.stringify(rec)); } catch (e) { /* 配额满则忽略 */ }
  return val;
}

export function cacheDrop(key) {
  const k = NS + key;
  mem.delete(k);
  try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
}

export function cacheDropPrefix(prefix) {
  const p = NS + prefix;
  for (const k of [...mem.keys()]) if (k.startsWith(p)) mem.delete(k);
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(p)) localStorage.removeItem(k);
    }
  } catch (e) { /* ignore */ }
}

/* 读缓存优先，未命中再请求并回写（stale-while-revalidate 的简化版） */
export async function cached(key, loader, ttl = TTL) {
  const hit = cacheGet(key);
  if (hit !== null && hit !== undefined) return hit;
  const val = await loader();
  if (val !== undefined) cacheSet(key, val, ttl);
  return val;
}

/* ---------- Cookie 快照：首屏同步可读，避免每次等待 ---------- */
const SITE_COOKIE = 'qn_site';

export function saveSiteSnapshot(cfg) {
  try {
    const slim = {
      title: cfg.title || '',
      slogan: cfg.slogan || '',
      announcement: cfg.announcement || '',
      announcement_url: cfg.announcement_url || '',
      announcement_enabled: cfg.announcement_enabled !== false,
      server: cfg.server || {},
      t: Date.now(),
    };
    window.qnCookie.set(SITE_COOKIE, JSON.stringify(slim), 7);
  } catch (e) { /* ignore */ }
}

export function readSiteSnapshot() {
  try {
    const raw = window.qnCookie.get(SITE_COOKIE);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !obj.t) return null;
    return obj;
  } catch (e) { return null; }
}
