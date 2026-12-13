/* 南京大屠杀死难者国家公祭日 · 首页纪念屏
 * 仅在每年 12 月 13 日（北京时间）出现在首页首屏；下滑即为正常首页。
 */

import { h } from './util.js?v=20261213a';

const MONTH = '12';
const DAY = '13';
const TZ = 'Asia/Shanghai';
const DAY_MS = 86400000;
const CN_OFFSET_MS = 8 * 3600 * 1000; // 中国标准时间 UTC+8，无夏令时

let io = null;
let midnightTimer = 0;
let activeNode = null;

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

export function isMemorialDay(now = new Date()) {
  const p = beijingParts(now);
  return p.month === MONTH && p.day === DAY;
}

export function msUntilNextBeijingMidnight(now = new Date()) {
  const local = now.getTime() + CN_OFFSET_MS;
  return Math.floor(local / DAY_MS) * DAY_MS + DAY_MS - local + 20;
}

/* 视图离开时由 home.dispose() 调用，避免 IntersectionObserver 与计时器泄漏 */
export function stopMemorial() {
  if (midnightTimer) { clearTimeout(midnightTimer); midnightTimer = 0; }
  if (io) { io.disconnect(); io = null; }
  if (document.body) document.body.classList.remove('memorial-view');
  activeNode = null;
}

function expire() {
  const node = activeNode;
  stopMemorial();
  if (node && node.parentNode) node.parentNode.removeChild(node);
}

function scheduleMidnight() {
  if (midnightTimer) clearTimeout(midnightTimer);
  midnightTimer = setTimeout(() => {
    midnightTimer = 0;
    if (!isMemorialDay()) { expire(); return; }
    scheduleMidnight();
  }, msUntilNextBeijingMidnight());
}

/* 传 now 便于测试；正常调用不传参 */
export function memorialSection(now = new Date()) {
  if (!isMemorialDay(now)) return null;
  stopMemorial();

  const year = beijingParts(now).year || String(new Date().getFullYear());
  const candles = Array.from({ length: 14 }, (_, i) => h('i', {
    style: {
      left: `${4 + ((i * 37) % 92)}%`,
      bottom: `${8 + ((i * 23) % 54)}%`,
      opacity: String(0.3 + ((i * 7) % 5) * 0.12),
      animationDelay: `${(i % 5) * 0.8}s`,
    },
  }));

  const down = h('button.memorial-down', { type: 'button' },
    '向下滚动 · 返回首页', h('span.memorial-arrow', '↓'));

  down.addEventListener('click', () => {
    const target = document.getElementById('home-start');
    if (!target || !target.scrollIntoView) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  });

  const node = h('section.memorial', { 'aria-label': '南京大屠杀死难者国家公祭日纪念' },
    h('div.memorial-bg', { 'aria-hidden': 'true' },
      h('div.memorial-glow'),
      h('div.memorial-grid'),
      h('div.memorial-watermark', '1937'),
      h('div.memorial-candles', ...candles),
    ),
    h('div.wrap.memorial-inner',
      h('div.memorial-date', '12 · 13'),
      h('p.memorial-kicker', '南京大屠杀死难者国家公祭日'),
      h('h1.memorial-title', '铭记历史'),
      h('p.memorial-slogan', '缅怀先烈 · 珍爱和平 · 开创未来'),
      h('div.memorial-rule'),
      h('p.memorial-desc', '悼念南京大屠杀 30 万以上遇难同胞，愿逝者安息，愿和平长存。'),
      h('p.memorial-years', `1937 — ${year}`),
      down,
    ),
  );

  activeNode = node;
  if (document.body) document.body.classList.add('memorial-view');

  // 纪念屏可见时导航同步为肃穆配色；离开视口自动恢复常规主题
  if (typeof IntersectionObserver === 'function' && document.body) {
    io = new IntersectionObserver((entries) => {
      const e = entries[0];
      if (!e) return;
      const ratio = e.intersectionRatio ?? (e.isIntersecting ? 1 : 0);
      document.body.classList.toggle('memorial-view', e.isIntersecting && ratio > 0.25);
    }, { threshold: [0, 0.25, 0.6] });
    io.observe(node);
  }

  // 跨过北京时间午夜后自动撤下，保证「每年只在这一天显示」
  scheduleMidnight();
  return node;
}
