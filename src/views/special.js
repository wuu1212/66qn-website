/* 特殊日期页面：全年可直接访问，仅在对应日期由首页自动进入 */

import { h } from '../core/util.js?v=20261218b';
import { navigate } from '../core/router.js?v=20261218b';
import {
  specialByKey, anniversaryInfo, beijingParts, markSpecialSeen,
} from '../core/calendar.js?v=20261218b';

function keyFrom(ctx) {
  const p = ctx && ctx.params;
  if (p && p.key) return p.key;
  const seg = String((ctx && ctx.path) || '').split('/').filter(Boolean).pop();
  return seg || '';
}

function metaFor(day, year, ann) {
  const y = Number(year) || new Date().getFullYear();
  switch (day.tone) {
    case 'party': return `1921 — ${y} · ${Math.max(0, y - 1921)} 载`;
    case 'army': return `1927 — ${y} · ${Math.max(0, y - 1927)} 载`;
    case 'memorial': return `1937 — ${y}`;
    case 'anniversary':
      return ann.isToday ? `${ann.label} · 2026 — ${y}` : ann.label;
    default: return '';
  }
}

function backButton() {
  const btn = h('button.sp-back', { type: 'button' }, h('span.sp-back-arrow', '←'), '返回首页');
  btn.addEventListener('click', () => {
    markSpecialSeen();
    navigate('/');
  });
  return btn;
}

function dots() {
  return h('div.sp-dots', { 'aria-hidden': 'true' },
    ...Array.from({ length: 16 }, (_, i) => h('i', {
      style: {
        left: `${3 + ((i * 41) % 94)}%`,
        bottom: `${6 + ((i * 29) % 58)}%`,
        opacity: String(0.22 + ((i * 7) % 5) * 0.12),
        animationDelay: `${(i % 6) * 0.7}s`,
      },
    })),
  );
}

export default {
  title: (data) => (data && data.day ? data.day.kicker : '未找到该日期'),

  skeleton: () => h('div'),

  load(ctx) {
    const day = specialByKey(keyFrom(ctx));
    if (!day) return { day: null };
    return { day, ann: anniversaryInfo(), year: beijingParts().year };
  },

  render(el, data) {
    const day = data && data.day;
    if (!day) {
      if (document.body) document.body.classList.add('special-view');
      markSpecialSeen();
      return h('section.sp', { 'data-tone': 'memorial' },
        h('div.wrap.sp-inner',
          h('p.sp-kicker', '未找到该日期'),
          h('h1.sp-title', '页面不存在'),
          h('p.sp-desc', '该日期没有对应的纪念页面。'),
          backButton(),
        ),
      );
    }

    const ann = data.ann || anniversaryInfo();
    const year = data.year || beijingParts().year;
    let title = day.title;
    let slogan = day.slogan;
    let desc = day.desc;

    if (day.tone === 'anniversary') {
      if (ann.isToday && ann.count > 0) {
        title = `${ann.count} 周年庆`;
        slogan = '感谢同行 · 继续探索';
      } else if (ann.isToday) {
        title = '服务器纪念日';
        slogan = '今天，66qn 服务器开始运行';
      } else {
        desc = '服务器于 2026 年 8 月 26 日成立。愿这片世界长久生长，也期待与你一起迎来下一个周年。';
      }
    }

    if (document.body) document.body.classList.add('special-view');
    markSpecialSeen();

    // data-photo 的取值即照片风格：'monument' 走英雄纪念碑专用压暗参数，其余照片回退到通用参数
    return h('section.sp', {
      'data-tone': day.tone,
      'data-photo': day.photo ? (day.photoKind || '1') : null,
      'aria-label': day.kicker,
    },
      h('div.sp-bg', { 'aria-hidden': 'true' },
        day.photo
          ? h('div.sp-photo', { style: { backgroundImage: `url("${day.photo}")` } })
          : null,
        h('div.sp-glow'),
        h('div.sp-grid'),
        h('div.sp-watermark', day.watermark),
        dots(),
      ),
      h('div.wrap.sp-inner',
        h('div.sp-date', day.dateLabel),
        h('p.sp-kicker', day.kicker),
        h('h1.sp-title', title),
        h('p.sp-slogan', slogan),
        h('div.sp-rule'),
        h('p.sp-desc', desc),
        day.tone === 'anniversary' && !ann.isToday
          ? h('div.sp-count',
            h('span.sp-count-num', String(ann.days)),
            h('span.sp-count-unit', '天'),
            h('span.sp-count-label', `距离 ${ann.count} 周年庆`),
          )
          : null,
        h('p.sp-meta', metaFor(day, year, ann)),
        backButton(),
        h('p.sp-hint', day.auto
          ? `全年可直接访问 · 仅在 ${day.auto} 自动进入`
          : '全年可直接访问'),
      ),
    );
  },

  dispose() {
    if (document.body) document.body.classList.remove('special-view');
  },
};
