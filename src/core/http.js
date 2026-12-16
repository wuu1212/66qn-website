/* 数据访问：Supabase 客户端、统一超时、错误归一化 */

const CFG = window.APP_CONFIG || {};
export const SUPABASE_URL = CFG.SUPABASE_URL || '';
export const SUPABASE_KEY = CFG.SUPABASE_ANON_KEY || '';
export const OPEN_API_BASE = CFG.OPEN_API_BASE || '';
export const CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_KEY);

let client = null;
let readyPromise = null;

function create() {
  client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    global: { headers: { 'x-application-name': '66qn-web' } },
  });
  return client;
}

export function clientReady() {
  if (client) return Promise.resolve(client);
  if (readyPromise) return readyPromise;

  readyPromise = new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      if (window.supabase && typeof window.supabase.createClient === 'function') {
        resolve(create());
        return;
      }
      if (Date.now() - t0 > 12000) { reject(new Error('依赖加载失败，请刷新重试')); return; }
      setTimeout(tick, 40);
    };
    tick();
  });
  return readyPromise;
}

export function sb() {
  if (client) return client;
  // 依赖已就绪时直接建客户端，避免首屏视图因等待会话而报错
  if (window.supabase && typeof window.supabase.createClient === 'function') return create();
  throw new Error('客户端尚未就绪');
}

/* 统一超时：避免请求悬挂导致骨架屏永久停留 */
export function withTimeout(promise, ms = 15000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('TIMEOUT'), { code: 'TIMEOUT' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/* 错误归一化：不把原始英文/SQL 抛给用户 */
const CODE_TEXT = {
  TIMEOUT: '请求超时，请检查网络后重试',
  '23505': '该内容已存在',
  '23503': '关联数据不存在或已被删除',
  '23514': '提交的内容不符合要求',
  '42501': '没有权限执行此操作',
  PGRST301: '登录状态已失效，请重新登录',
  PGRST116: '没有找到对应数据',
  '42P01': '数据表不存在，请联系管理员',
  PGRST205: '数据表尚未就绪，请联系管理员',
  '42703': '数据字段尚未就绪，请联系管理员',
  '42883': '服务端接口缺失，请联系管理员',
};

const MSG_HINTS = [
  [/could not find the function|function .* does not exist/i, '服务端接口缺失，请联系管理员执行对应 SQL 补丁'],
  [/violates check constraint/i, '提交的内容不符合要求'],
  [/violates not-null constraint|null value in column/i, '数据字段缺失，请联系管理员'],
  [/violates foreign key constraint/i, '关联数据不存在或已被删除'],
  [/invalid input syntax for type/i, '提交的数据格式不正确'],
  [/duplicate key|already exists|unique constraint/i, '该内容已存在'],
  [/permission denied|row-level security|not authorized|insufficient privilege/i, '没有权限执行此操作'],
  [/jwt expired|invalid claim|token is expired/i, '登录状态已失效，请重新登录'],
  [/failed to fetch|networkerror|load failed/i, '网络异常，请稍后重试'],
  [/invalid login credentials/i, '用户名或密码错误'],
  [/email not confirmed/i, '邮箱尚未验证'],
  [/rate limit|too many requests/i, '操作过于频繁，请稍后再试'],
  [/payload too large|exceeded the maximum/i, '内容过大，请精简后重试'],
];

export function normalizeError(err) {
  if (!err) return '操作失败，请稍后重试';
  if (typeof err === 'string') return err;
  if (err.code === 'TIMEOUT') return CODE_TEXT.TIMEOUT;

  const code = String(err.code || err.status || '');
  if (CODE_TEXT[code]) return CODE_TEXT[code];

  const raw = String(err.message || err.error_description || err.msg || '');
  for (const [re, text] of MSG_HINTS) if (re.test(raw)) return text;
  if (!raw) return '操作失败，请稍后重试';
  if (/^[\x00-\x7F]+$/.test(raw)) return '操作失败，请稍后重试';
  return raw;
}

export class AppError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

export function fail(message, code) {
  throw new AppError(message, code);
}

/* 断言查询结果，失败即抛归一化错误 */
export function must(res) {
  if (res && res.error) throw new AppError(normalizeError(res.error), res.error.code);
  return res ? res.data : null;
}

/* 原始错误详情：仅供后台（管理员）排查使用，保留英文报错与错误码 */
export function detailError(err) {
  if (!err) return '操作失败（无错误信息）';
  const code = String(err.code || err.status || '');
  const raw = String(
    (err.error_description || err.message || err.details || err.hint || ''),
  ).trim();
  if (!raw) return `操作失败${code ? `（${code}）` : ''}`;
  const readable = normalizeError(err);
  // 归一化后已给出中文说明且与原文不同 → 中文在前，原文作为排查线索附后
  if (readable && readable !== raw) return `${readable}：${raw}${code ? `（${code}）` : ''}`;
  return `${raw}${code ? `（${code}）` : ''}`;
}
