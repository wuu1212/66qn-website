/* 特殊日期日历：日期判定、自动进入、周年庆倒计时
 * 所有日期均按北京时间（UTC+8，无夏令时）计算。
 */

const TZ = 'Asia/Shanghai';
const DAY_MS = 86400000;
const CN_OFFSET_MS = 8 * 3600 * 1000;

export const SEEN_COOKIE = 'qn_special_seen';
export const FOUNDED = { year: 2026, month: 8, day: 26 };

export const SPECIAL_DAYS = [
  {
    key: '12.13', month: 12, day: 13, tone: 'memorial',
    dateLabel: '12 · 13', watermark: '1937',
    kicker: '南京大屠杀死难者国家公祭日',
    title: '铭记历史',
    slogan: '缅怀先烈 · 珍爱和平 · 开创未来',
    desc: '悼念南京大屠杀 30 万以上遇难同胞，愿逝者安息，愿和平长存。',
  },
  {
    key: '07.01', month: 7, day: 1, tone: 'party',
    dateLabel: '07 · 01', watermark: '1921',
    kicker: '七一 · 建党节',
    title: '七一建党节',
    slogan: '不忘初心 · 牢记使命',
    desc: '纪念中国共产党成立，铭记来路，继续前行。',
  },
  {
    key: '08.01', month: 8, day: 1, tone: 'army',
    dateLabel: '08 · 01', watermark: '1927',
    kicker: '八一 · 建军节',
    title: '八一建军节',
    slogan: '致敬人民子弟兵',
    desc: '纪念中国人民解放军建军，致敬守护与担当。',
  },
  {
    key: '08.26', month: 8, day: 26, tone: 'anniversary',
    dateLabel: '08 · 26', watermark: '2026',
    kicker: '66qn 官网成立日',
    title: '官网成立日',
    slogan: '创新探索 · 长期稳定存档',
    desc: '感谢每一位玩家同行，愿这片世界长久生长。',
  },
];

/* 以北京时间取年月日；Intl 不可用时回退到固定 UTC+8 偏移 */
export function beijingParts(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(now);
    const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
    return { year: get('year'), month: get('month'), day: get('day') };
  } catch (e) {
    const d = new Date(now.getTime() + CN_OFFSET_MS);
    return {
      year: String(d.getUTCFullYear()),
      month: String(d.getUTCMonth() + 1).padStart(2, '0'),
      day: String(d.getUTCDate()).padStart(2, '0'),
    };
  }
}

/* 北京时间日历日序号，用于按「日历天」而非毫秒差计算倒计时 */
export function cnDayIndex(now = new Date()) {
  return Math.floor((now.getTime() + CN_OFFSET_MS) / DAY_MS);
}

export function dayIndexOf(year, month, day) {
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

export function cnDateKey(now = new Date()) {
  const p = beijingParts(now);
  return `${p.year}-${p.month}-${p.day}`;
}

export function normalizeKey(key) {
  const m = String(key ?? '').trim().match(/^(\d{1,2})\.(\d{1,2})$/);
  if (!m) return '';
  return `${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}`;
}

export function specialByKey(key) {
  const k = normalizeKey(key);
  return SPECIAL_DAYS.find((d) => d.key === k) || null;
}

export function specialFor(now = new Date()) {
  const p = beijingParts(now);
  return SPECIAL_DAYS.find((d) => d.month === Number(p.month) && d.day === Number(p.day)) || null;
}

export function canonicalPath(key) {
  return `/special/${normalizeKey(key)}`;
}

/* 周年庆：2026-08-26 成立，此后每年 8 月 26 日为 N 周年庆 */
export function anniversaryInfo(now = new Date()) {
  const p = beijingParts(now);
  const y = Number(p.year) || new Date().getFullYear();
  const today = cnDayIndex(now);
  const idx = (yy) => dayIndexOf(yy, FOUNDED.month, FOUNDED.day);
  const targetYear = today > idx(y) ? y + 1 : y;
  const days = idx(targetYear) - today;
  const count = targetYear - FOUNDED.year;
  const isToday = days === 0;

  return {
    isToday,
    count,
    days,
    targetYear,
    label: isToday
      ? (count === 0 ? '官网成立日' : `${count} 周年庆`)
      : `距离 ${count} 周年庆还有 ${days} 天`,
  };
}

/* 仅在「直接进入首页 + 当天是特殊日期 + 当天尚未处理过」时自动进入一次 */
export function shouldAutoEnter(now = new Date()) {
  try {
    const path = String(location.pathname || '/').replace(/\/+$/, '') || '/';
    if (path !== '/') return null;
    if (new URLSearchParams(location.search || '').has('p')) return null; // 404.html 深链回退
    const day = specialFor(now);
    if (!day) return null;
    if (window.qnCookie && window.qnCookie.get(SEEN_COOKIE) === cnDateKey(now)) return null;
    return day;
  } catch (e) {
    return null; // 环境异常时不阻断常规首页
  }
}

/* 当天已看过：自动跳转与手动访问都写，避免返回首页后被再次跳回 */
export function markSpecialSeen(now = new Date()) {
  try {
    if (window.qnCookie) window.qnCookie.set(SEEN_COOKIE, cnDateKey(now), 1);
  } catch (e) { /* Cookie 不可用不影响页面 */ }
}
