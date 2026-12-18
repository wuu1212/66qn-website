/* 特殊日期日历：日期判定、自动进入、服务器周年庆倒计时
 * 所有日期均按北京时间（UTC+8，无夏令时）计算。
 *
 * 覆盖面（《全国年节及纪念日放假办法》2024 年 11 月修订，2025-01-01 施行）：
 *   全体公民放假：元旦、春节、清明、劳动节、端午、中秋、国庆
 *   部分公民放假：妇女节、青年节、儿童节、建军节
 *   另含站内纪念日：建党节、国家公祭日、服务器纪念日
 *
 * 农历节日与清明节气不写死农历算法，改为按年维护日期表，
 * 数据取自国务院办公厅 2026 / 2027 年部分节假日安排通知。
 * 表外年份仍可手动访问页面，但不做自动跳转，避免日期误判。
 */

const TZ = 'Asia/Shanghai';
const DAY_MS = 86400000;
const CN_OFFSET_MS = 8 * 3600 * 1000;

export const SEEN_COOKIE = 'qn_special_seen';
export const FOUNDED = { year: 2026, month: 8, day: 26 }; // 服务器成立日

export const SPECIAL_DAYS = [
  {
    key: '12.13', tone: 'memorial', dates: ['12-13'],
    dateLabel: '12 · 13', watermark: '1937', auto: '12 月 13 日',
    kicker: '南京大屠杀死难者国家公祭日',
    title: '铭记历史',
    slogan: '缅怀先烈 · 珍爱和平 · 开创未来',
    desc: '悼念南京大屠杀 30 万以上遇难同胞，愿逝者安息，愿和平长存。',
    photo: '/assets/12-13.webp',
  },
  {
    key: '01.01', tone: 'party', dates: ['01-01'],
    dateLabel: '01 · 01', watermark: '元旦', auto: '1 月 1 日',
    kicker: '元旦 · 法定节假日',
    title: '元旦',
    slogan: '新岁启封 · 继续探索',
    desc: '新的一年，愿每一位玩家都能在这片世界里找到自己的节奏。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: 'spring', tone: 'party',
    table: {
      2026: ['02-16', '02-17', '02-18', '02-19'], // 除夕至正月初三
      2027: ['02-05', '02-06', '02-07', '02-08'],
    },
    dateLabel: '除夕 · 新春', watermark: '春节', auto: '农历除夕至正月初三',
    kicker: '春节 · 法定节假日',
    title: '春节',
    slogan: '辞旧迎新 · 阖家安康',
    desc: '春节放假 4 天（农历除夕、正月初一至初三）。愿你带着好心情回到熟悉的世界。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: 'qingming', tone: 'qing',
    table: { 2026: ['04-05'], 2027: ['04-05'] },
    dateLabel: '四月 · 清明', watermark: '清明', auto: '清明当日',
    kicker: '清明节 · 法定节假日',
    title: '清明',
    slogan: '慎终追远 · 踏青而行',
    desc: '既是节气，也是传统节日。追思与新生，都在这一天安静地发生。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: '05.01', tone: 'party', dates: ['05-01', '05-02'],
    dateLabel: '05 · 01', watermark: '劳动', auto: '5 月 1 日、2 日',
    kicker: '劳动节 · 法定节假日',
    title: '劳动节',
    slogan: '致敬每一份认真的建造',
    desc: '劳动节放假 2 天（5 月 1 日、2 日）。每一座建筑，都是一砖一瓦的认真。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: 'dragonboat', tone: 'party',
    table: { 2026: ['06-19'], 2027: ['06-09'] },
    dateLabel: '五月 · 初五', watermark: '端午', auto: '农历五月初五',
    kicker: '端午节 · 法定节假日',
    title: '端午',
    slogan: '粽叶飘香 · 安康顺遂',
    desc: '农历五月初五。愿粽香与夏风，陪你度过一个安稳的节日。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: 'midautumn', tone: 'party',
    table: { 2026: ['09-25'], 2027: ['09-15'] },
    dateLabel: '八月 · 十五', watermark: '中秋', auto: '农历八月十五',
    kicker: '中秋节 · 法定节假日',
    title: '中秋',
    slogan: '月满人圆 · 共赏一轮',
    desc: '农历八月十五。游戏里的月亮也会圆满，愿你与想见的人同看一轮。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: '10.01', tone: 'party', dates: ['10-01', '10-02', '10-03'],
    dateLabel: '10 · 01', watermark: '国庆', auto: '10 月 1 日至 3 日',
    kicker: '国庆节 · 法定节假日',
    title: '国庆',
    slogan: '山河锦绣 · 岁月长安',
    desc: '国庆节放假 3 天（10 月 1 日至 3 日）。祝旅途顺利，也祝世界长久和平。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: '03.08', tone: 'party', dates: ['03-08'],
    dateLabel: '03 · 08', watermark: '三八', auto: '3 月 8 日',
    kicker: '国际妇女节 · 部分公民放假',
    title: '妇女节',
    slogan: '致敬每一种力量',
    desc: '《全国年节及纪念日放假办法》规定，妇女节妇女放假半天。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: '05.04', tone: 'party', dates: ['05-04'],
    dateLabel: '05 · 04', watermark: '五四', auto: '5 月 4 日',
    kicker: '青年节 · 部分公民放假',
    title: '青年节',
    slogan: '热气腾腾地向前',
    desc: '《全国年节及纪念日放假办法》规定，14 周岁以上青年放假半天。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: '06.01', tone: 'party', dates: ['06-01'],
    dateLabel: '06 · 01', watermark: '六一', auto: '6 月 1 日',
    kicker: '国际儿童节 · 部分公民放假',
    title: '儿童节',
    slogan: '保持好奇，保持快乐',
    desc: '《全国年节及纪念日放假办法》规定，不满 14 周岁的少年儿童放假半天。',
  },
  {
    key: '07.01', tone: 'party', dates: ['07-01'],
    dateLabel: '07 · 01', watermark: '1921', auto: '7 月 1 日',
    kicker: '七一 · 建党节',
    title: '七一建党节',
    slogan: '不忘初心 · 牢记使命',
    desc: '纪念中国共产党成立，铭记来路，继续前行。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: '08.01', tone: 'army', dates: ['08-01'],
    dateLabel: '08 · 01', watermark: '1927', auto: '8 月 1 日',
    kicker: '八一 · 建军节',
    title: '八一建军节',
    slogan: '致敬人民子弟兵',
    desc: '纪念中国人民解放军建军，致敬守护与担当。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
  },
  {
    key: '08.26', tone: 'anniversary', dates: ['08-26'],
    dateLabel: '08 · 26', watermark: '2026', auto: '8 月 26 日',
    kicker: '66qn 服务器纪念日',
    title: '服务器纪念日',
    slogan: '创新探索 · 长期稳定存档',
    desc: '感谢每一位玩家同行，愿这片世界长久生长。',
    photo: '/assets/monument.webp',
    photoKind: 'monument',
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
  const raw = String(key ?? '').trim();
  const k = normalizeKey(raw) || raw.toLowerCase();
  return SPECIAL_DAYS.find((d) => d.key === k) || null;
}

export function specialFor(now = new Date()) {
  const key = cnDateKey(now);
  const year = Number(key.slice(0, 4));
  const md = key.slice(5);
  return SPECIAL_DAYS.find((d) =>
    (d.dates && d.dates.includes(md)) ||
    (d.table && d.table[year] && d.table[year].includes(md)),
  ) || null;
}

export function canonicalPath(key) {
  const raw = String(key ?? '').trim();
  return `/special/${normalizeKey(raw) || raw.toLowerCase()}`;
}

/* 服务器周年庆：2026-08-26 成立，此后每年 8 月 26 日为 N 周年庆 */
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
      ? (count === 0 ? '服务器纪念日' : `${count} 周年庆`)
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
