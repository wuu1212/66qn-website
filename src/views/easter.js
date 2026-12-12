/* 彩蛋：/67 满屏数字、/66 欢迎动画 */

import { h } from '../core/util.js?v=20261212e';

/* ---------- 沉浸模式：隐藏导航、页脚、横幅 ---------- */
function enterImmersive() {
  document.body.classList.add('immersive');
  const banner = document.getElementById('banner');
  if (banner) banner.hidden = true;
}

function exitImmersive() {
  document.body.classList.remove('immersive');
}

/* ============================================================
   /67
   ============================================================ */
export const sixtySeven = {
  title: () => '67',

  skeleton: () => h('div'),

  load: () => ({}),

  render(el, data, ctx) {
    enterImmersive();

    const tiles = h('div.egg67-tiles');
    for (let i = 0; i < 64; i += 1) tiles.appendChild(h('span', '67'));

    const big = h('div.egg67-big', '67');
    const hint = h('p.egg67-hint', '点击任意处返回');

    const stage = h('div.egg67', { role: 'button', tabindex: '0', 'aria-label': '返回首页' },
      tiles,
      big,
      hint,
    );

    const leave = () => {
      exitImmersive();
      ctx.navigate('/');
    };

    stage.addEventListener('click', leave);

    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        leave();
      }
    };
    window.addEventListener('keydown', onKey);

    // 鼠标位置驱动轻微视差
    const onMove = (e) => {
      const x = (e.clientX / window.innerWidth - 0.5);
      const y = (e.clientY / window.innerHeight - 0.5);
      stage.style.setProperty('--px', x.toFixed(3));
      stage.style.setProperty('--py', y.toFixed(3));
    };
    window.addEventListener('mousemove', onMove, { passive: true });

    eggCleanup = () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousemove', onMove);
    };

    return stage;
  },

  dispose() {
    if (eggCleanup) { eggCleanup(); eggCleanup = null; }
    exitImmersive();
  },
};

/* ============================================================
   /66 欢迎动画
   ============================================================ */
const TOTAL = 5600;      // 时间轴总长（毫秒）
const SUB_TEXT = '创新探索 · 自由建造 · 长期稳定存档';

let eggCleanup = null;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ease = (t) => 1 - (1 - t) ** 3;

function stage01(t, start, dur) {
  return ease(clamp01((t - start) / dur));
}

export const welcome = {
  title: () => '欢迎',

  skeleton: () => h('div'),

  load: () => ({}),

  render(el, data, ctx) {
    enterImmersive();

    /* ---- 星空 ---- */
    const stars = h('div.egg66-stars');
    for (let i = 0; i < 70; i += 1) {
      stars.appendChild(h('i', {
        style: {
          left: `${(Math.random() * 100).toFixed(2)}%`,
          top: `${(Math.random() * 100).toFixed(2)}%`,
          opacity: (0.25 + Math.random() * 0.6).toFixed(2),
          animationDelay: `${(Math.random() * 3).toFixed(2)}s`,
          animationDuration: `${(2.4 + Math.random() * 2.6).toFixed(2)}s`,
        },
      }));
    }

    /* ---- 主体 ---- */
    const logo = h('img.egg66-logo', { src: '/assets/logo.jpg', alt: '66qn', width: 96, height: 96 });
    const title = h('h1.egg66-title', '66qn');
    const sub = h('p.egg66-sub', '');
    const chips = h('div.egg66-chips',
      h('span.egg66-chip', 'Java 版'),
      h('span.egg66-chip', '创新探索'),
      h('span.egg66-chip', '一键进服'),
    );
    const enterBtn = h('button.btn.btn-primary.btn-lg', { type: 'button' }, '进入首页');
    const replayBtn = h('button.btn.btn-ghost.btn-lg', { type: 'button' }, '重播');
    const actions = h('div.egg66-actions', enterBtn, replayBtn);

    const inner = h('div.egg66-inner',
      logo,
      title,
      sub,
      chips,
      actions,
    );

    const bar = h('div.egg66-bar');
    const hint = h('p.egg66-hint', '空格暂停 · R 重播 · Esc 退出');

    const stage = h('div.egg66',
      stars,
      h('div.egg66-glow'),
      inner,
      bar,
      hint,
    );

    /* ---- 时间轴 ---- */
    let elapsed = 0;
    let last = 0;
    let paused = false;
    let raf = 0;
    let done = false;

    const typed = SUB_TEXT.split('');

    function paint() {
      // 星空与光晕
      const starT = stage01(elapsed, 0, 700);
      stars.style.opacity = String(0.25 + starT * 0.75);

      // logo：从下方浮起 + 缩放
      const logoT = stage01(elapsed, 500, 800);
      logo.style.opacity = String(logoT);
      logo.style.transform = `translateY(${(1 - logoT) * 26}px) scale(${0.82 + logoT * 0.18})`;

      // 标题：逐字上浮
      const titleT = stage01(elapsed, 1300, 700);
      title.style.opacity = String(titleT);
      title.style.transform = `translateY(${(1 - titleT) * 18}px)`;

      // 副标题：逐字打出
      const subT = clamp01((elapsed - 2100) / 1100);
      const n = Math.floor(subT * typed.length);
      sub.textContent = typed.slice(0, n).join('');
      sub.style.opacity = subT > 0 ? '1' : '0';

      // 标签与按钮
      const chipT = stage01(elapsed, 3100, 700);
      chips.style.opacity = String(chipT);
      chips.style.transform = `translateY(${(1 - chipT) * 14}px)`;

      const actT = stage01(elapsed, 3800, 600);
      actions.style.opacity = String(actT);
      actions.style.transform = `translateY(${(1 - actT) * 12}px)`;
      actions.style.pointerEvents = actT > 0.6 ? 'auto' : 'none';

      bar.style.width = `${clamp01(elapsed / TOTAL) * 100}%`;

      if (elapsed >= TOTAL && !done) {
        done = true;
        hint.textContent = '空格暂停 · R 重播 · Esc 退出';
      }
    }

    function frame(now) {
      if (!last) last = now;
      const dt = Math.min(64, now - last);
      last = now;

      if (!paused) {
        elapsed = Math.min(TOTAL, elapsed + dt);
        paint();
      }
      raf = requestAnimationFrame(frame);
    }

    function start() {
      elapsed = 0;
      last = 0;
      done = false;
      paused = false;
      paint();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    }

    /* ---- 交互 ---- */
    function burst(e) {
      const rect = stage.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;

      for (let i = 0; i < 14; i += 1) {
        const dot = h('i.egg66-spark', {
          style: {
            left: `${cx}px`,
            top: `${cy}px`,
            background: i % 2 ? '#9CC9EB' : '#2E93D6',
          },
        });
        stage.appendChild(dot);

        const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.5;
        const dist = 60 + Math.random() * 90;

        if (dot.animate) {
          const anim = dot.animate([
            { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
            {
              transform: `translate(calc(-50% + ${Math.cos(angle) * dist}px), calc(-50% + ${Math.sin(angle) * dist}px)) scale(0.2)`,
              opacity: 0,
            },
          ], { duration: 700 + Math.random() * 400, easing: 'cubic-bezier(.16,1,.3,1)' });
          anim.onfinish = () => dot.remove();
        } else {
          setTimeout(() => dot.remove(), 800);
        }
      }
    }

    logo.addEventListener('click', burst);

    enterBtn.addEventListener('click', () => {
      exitImmersive();
      ctx.navigate('/');
    });

    replayBtn.addEventListener('click', () => {
      start();
      replayBtn.blur();
    });

    const onKey = (e) => {
      if (e.key === 'Escape') { exitImmersive(); ctx.navigate('/'); return; }
      if (e.key === ' ') {
        e.preventDefault();
        paused = !paused;
        hint.textContent = paused ? '已暂停 · 空格继续' : '空格暂停 · R 重播 · Esc 退出';
        return;
      }
      if (e.key === 'r' || e.key === 'R') { start(); }
    };
    window.addEventListener('keydown', onKey);

    const onMove = (e) => {
      const x = e.clientX / window.innerWidth - 0.5;
      const y = e.clientY / window.innerHeight - 0.5;
      stage.style.setProperty('--px', x.toFixed(3));
      stage.style.setProperty('--py', y.toFixed(3));
    };
    window.addEventListener('mousemove', onMove, { passive: true });

    /* ---- 尊重减弱动效偏好：直接给终态 ---- */
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      elapsed = TOTAL;
      paint();
    } else {
      start();
    }

    eggCleanup = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousemove', onMove);
    };

    return stage;
  },

  dispose() {
    if (eggCleanup) { eggCleanup(); eggCleanup = null; }
    exitImmersive();
  },
};
