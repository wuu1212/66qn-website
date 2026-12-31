/* 游玩时长：GitHub 贡献图风格热力图
 *
 * 数据来自 RPC profile_playtime(p_user, p_days)：
 *   { ok, total_seconds, sessions, active_days, last_played, days: [{ day, seconds, sessions }] }
 * 日期口径为 Asia/Shanghai，与数据库 playtime_daily.day 保持一致。
 */

import { h } from '../core/util.js?v=20261231a';

const DAY = 86400000;
const WEEKS = 53;

export function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  if (hh >= 24) {
    const d = Math.floor(hh / 24);
    const rh = hh % 24;
    return rh ? `${d} 天 ${rh} 小时` : `${d} 天`;
  }
  if (hh > 0) return mm ? `${hh} 小时 ${mm} 分` : `${hh} 小时`;
  if (mm > 0) return `${mm} 分钟`;
  return s > 0 ? `${s} 秒` : '0 分钟';
}

function levelOf(sec) {
  if (!sec || sec <= 0) return 0;
  if (sec < 1800) return 1;      // < 30 分钟
  if (sec < 3600) return 2;      // < 1 小时
  if (sec < 7200) return 3;      // < 2 小时
  return 4;                      // ≥ 2 小时
}

function shanghaiToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

function toUtcDate(str) {
  return new Date(`${str}T00:00:00Z`);
}

function fmtDate(d) {
  return d.toISOString().slice(0, 10);
}

function calcStreaks(days) {
  const set = new Set(days.map((d) => String(d.day).slice(0, 10)));
  const sorted = [...set].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const s of sorted) {
    const t = toUtcDate(s).getTime();
    if (prev !== null && t - prev === DAY) run += 1;
    else run = 1;
    if (run > longest) longest = run;
    prev = t;
  }
  const today = toUtcDate(shanghaiToday()).getTime();
  const todayStr = fmtDate(new Date(today));
  const ydayStr = fmtDate(new Date(today - DAY));
  let cursor = 0;
  if (set.has(todayStr)) cursor = today;
  else if (set.has(ydayStr)) cursor = today - DAY;
  let current = 0;
  while (cursor && set.has(fmtDate(new Date(cursor)))) {
    current += 1;
    cursor -= DAY;
  }
  return { longest, current };
}

function stat(label, value) {
  return h('div.pt-stat', h('b', value), h('span', label));
}

/* 渲染整张卡片；data 为 profile_playtime 的返回值 */
export function playtimeCard(data) {
  const days = data && Array.isArray(data.days) ? data.days : [];
  const total = Number(data && data.total_seconds) || 0;
  const activeDays = Number(data && data.active_days) || 0;
  const sessions = Number(data && data.sessions) || 0;

  const head = h('div.pt-head',
    h('div',
      h('h3', { style: { fontSize: '15px', fontWeight: 600 } }, '游玩时长'),
      h('p.pt-sub', total > 0
        ? `累计 ${fmtDuration(total)} · 活跃 ${activeDays} 天 · ${sessions} 次上线`
        : '还没有游玩记录。进服后服务端模组会自动开始统计。'),
    ),
  );

  if (!total) return h('div.card.pt-card', head);

  const { longest, current } = calcStreaks(days);
  head.appendChild(h('div.pt-stats',
    stat('总时长', fmtDuration(total)),
    stat('活跃天数', `${activeDays} 天`),
    stat('最长连续', `${longest} 天`),
    stat('当前连续', `${current} 天`),
  ));

  const map = new Map();
  days.forEach((d) => {
    if (d && d.day) map.set(String(d.day).slice(0, 10), Number(d.seconds) || 0);
  });

  const todayStr = shanghaiToday();
  const today = toUtcDate(todayStr);
  const dow = today.getUTCDay();                        // 0 = 周日
  const start = new Date(today.getTime() - (52 * 7 + dow) * DAY);

  const cells = [];
  const months = [];
  for (let c = 0; c < WEEKS; c += 1) {
    for (let r = 0; r < 7; r += 1) {
      const d = new Date(start.getTime() + (c * 7 + r) * DAY);
      if (d > today) {
        cells.push(h('div.pt-cell.pt-future'));
        continue;
      }
      const ds = fmtDate(d);
      const sec = map.get(ds) || 0;
      const tip = sec > 0 ? `${ds} · ${fmtDuration(sec)}` : `${ds} · 无记录`;
      cells.push(h('div.pt-cell', {
        'data-l': String(levelOf(sec)),
        title: tip,
        'aria-label': tip,
      }));
      if (d.getUTCDate() === 1) {
        months.push(h('span.pt-month', {
          style: { gridColumn: `${c + 1} / span 1` },
        }, `${d.getUTCMonth() + 1}月`));
      }
    }
  }

  const weekdayLabels = ['', '一', '', '三', '', '五', ''];
  const heat = h('div.pt-heat',
    h('div.pt-inner',
      h('div.pt-months', ...months),
      h('div.pt-body',
        h('div.pt-days', ...weekdayLabels.map((t) => h('span', t))),
        h('div.pt-grid', ...cells),
      ),
    ),
  );

  const legend = h('div.pt-legend',
    h('span', '少'),
    ...[0, 1, 2, 3, 4].map((l) => h('div.pt-cell', { 'data-l': String(l) })),
    h('span', '多'),
  );

  return h('div.card.pt-card', head, heat, legend);
}
