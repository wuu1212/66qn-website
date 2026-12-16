/* 引导：路由、导航、横幅、主题、首访协议 */

import { h, toast } from './src/core/util.js?v=20261216h';
import { defineRoutes, boot, navigate, render, currentPath, openDrawer, closeDrawer } from './src/core/router.js?v=20261216h';
import {
  state, initSession, onAuthChange, loadSite, siteSnapshot, renderNavUser, siteText, agree,
} from './src/core/store.js?v=20261216h';
import { ensureAgreed } from './src/core/agreement.js?v=20261216h';
import { SPECIAL_DAYS, shouldAutoEnter, markSpecialSeen, canonicalPath } from './src/core/calendar.js?v=20261216h';

import home from './src/views/home.js?v=20261216h';
import download from './src/views/download.js?v=20261216h';
import members from './src/views/members.js?v=20261216h';
import commands from './src/views/commands.js?v=20261216h';
import power from './src/views/power.js?v=20261216h';
import * as events from './src/views/events.js?v=20261216h';
import records from './src/views/records.js?v=20261216h';
import * as announce from './src/views/announce.js?v=20261216h';
import agreementPage from './src/views/agreement.js?v=20261216h';
import openapi from './src/views/openapi.js?v=20261216h';
import notfound from './src/views/notfound.js?v=20261216h';
import * as auth from './src/views/auth.js?v=20261216h';
import profile from './src/views/profile.js?v=20261216h';
import bindings from './src/views/bindings.js?v=20261216h';
import { sixtySeven, welcome } from './src/views/easter.js?v=20261216h';
import special from './src/views/special.js?v=20261216h';
import siteNav from './src/views/nav.js?v=20261216h';
import antiFraud from './src/views/antifraud.js?v=20261216h';
import admin from './src/views/admin.js?v=20261216h';

defineRoutes([
  { path: '/', view: home },
  { path: '/download', view: download },
  { path: '/members', view: members },
  { path: '/commands', view: commands },
  { path: '/power', view: power },
  { path: '/events', view: events.list },
  { path: '/events/:id', view: events.detail },
  { path: '/records', view: records },
  { path: '/announce', view: announce.list },
  { path: '/announce/:id', view: announce.detail },
  { path: '/agreement', view: agreementPage },
  { path: '/open-api', view: openapi },
  { path: '/login', view: auth.login },
  { path: '/register', view: auth.register },
  { path: '/apply', view: auth.apply },
  { path: '/verify', view: auth.verify },
  { path: '/reset', view: auth.reset },
  { path: '/setpwd', view: auth.setpwd },
  { path: '/profile', view: profile },
  { path: '/profile/:id', view: profile },
  { path: '/bind', view: bindings },
  { path: '/67', view: sixtySeven },
  { path: '/66', view: welcome },
  { path: '/nav', view: siteNav },
  { path: '/anti-fraud', view: antiFraud },
  { path: '/special/:key', view: special },
  ...SPECIAL_DAYS.map((d) => ({ path: `/${d.key}`, view: special })),
  { path: '/admin', view: admin },
  { path: '/admin/:section', view: admin },
]);

/* ---------- 导航 ---------- */
function paintNav() {
  renderNavUser(navigate);
  paintDrawer();
}

function paintDrawer() {
  const box = document.getElementById('drawer-links');
  if (!box) return;
  box.replaceChildren();

  const base = [
    ['/', '首页'], ['/download', '下载'], ['/members', '成员'], ['/power', '电力'],
    ['/commands', '指令'], ['/events', '活动'], ['/records', '实录'], ['/announce', '公告'],
    ['/anti-fraud', '反诈专区'],
  ];
  const extra = [];
  if (state.user) {
    extra.push(['/bind', '账号绑定'], ['/profile', '个人中心']);
    if (state.isAdmin) extra.push(['/admin', '管理后台']);
  }

  const add = (list) => list.forEach(([href, label]) => {
    const a = h('a', { href, 'data-link': '' }, label);
    a.addEventListener('click', () => closeDrawer());
    box.appendChild(a);
  });

  add(base);
  if (extra.length) {
    box.appendChild(h('div.drawer-sep'));
    box.appendChild(h('div.drawer-sep-label', '我的'));
    add(extra);
  }
  box.appendChild(h('div.drawer-sep'));
  box.appendChild(h('div.drawer-sep-label', '其他'));
  add([['/agreement', '服务协议'], ['/open-api', '开放平台'], ['/nav', '网址导航']]);
}

/* ---------- 横幅 ---------- */
function paintBanner(cfg) {
  const bar = document.getElementById('banner');
  const textEl = document.getElementById('banner-text');
  const moreEl = document.getElementById('banner-more');
  if (!bar || !textEl || !moreEl) return;

  if (sessionStorage.getItem('qn_banner_closed') === '1') { bar.hidden = true; return; }

  const on = cfg.announcement_enabled !== false;
  const text = String(cfg.announcement || '').trim();

  if (!on || !text) { bar.hidden = true; return; }

  textEl.textContent = text;
  const url = String(cfg.announcement_url || '').trim();
  if (/^(https?:\/\/|\/)/i.test(url)) {
    moreEl.hidden = false;
    moreEl.setAttribute('href', url);
    if (url.startsWith('http')) {
      moreEl.setAttribute('target', '_blank');
      moreEl.setAttribute('rel', 'noopener noreferrer');
    } else {
      moreEl.setAttribute('data-link', '');
      moreEl.removeAttribute('target');
    }
  } else {
    moreEl.hidden = true;
  }
  bar.hidden = false;
}

/* ---------- 主题菜单 ---------- */
function wireTheme() {
  const btn = document.getElementById('theme-btn');
  const menu = document.getElementById('theme-menu');
  if (!btn || !menu) return;

  const sync = () => {
    const pref = window.qnTheme.get();
    menu.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-current', String(b.dataset.themeSet === pref));
    });
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    btn.setAttribute('aria-expanded', String(!menu.hidden));
    sync();
  });

  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-theme-set]');
    if (!b) return;
    window.qnTheme.set(b.dataset.themeSet);
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    sync();
  });

  document.addEventListener('click', (e) => {
    if (menu.hidden) return;
    if (!menu.contains(e.target) && e.target !== btn) {
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
    }
  });

  sync();
}

/* ---------- 启动 ---------- */
function start() {
  const year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  // 首屏先用 Cookie 快照：不等待网络
  const snap = siteSnapshot();
  if (snap) {
    paintBanner(snap);
    const fd = document.getElementById('foot-desc');
    if (fd && snap.slogan) fd.textContent = snap.slogan;
    if (snap.title) document.title = `${snap.title} · 服务器官网`;
  }

  wireTheme();

  const burger = document.getElementById('burger');
  if (burger) burger.addEventListener('click', openDrawer);
  const drawerX = document.getElementById('drawer-x');
  if (drawerX) drawerX.addEventListener('click', closeDrawer);
  const mask = document.getElementById('drawer-mask');
  if (mask) mask.addEventListener('click', closeDrawer);

  const bannerX = document.getElementById('banner-x');
  if (bannerX) {
    bannerX.addEventListener('click', () => {
      const bar = document.getElementById('banner');
      if (bar) bar.hidden = true;
      sessionStorage.setItem('qn_banner_closed', '1');
    });
  }

  window.addEventListener('scroll', () => {
    const nav = document.getElementById('nav');
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 8);
  }, { passive: true });

  // 特殊日期：当天首次进入首页时自动进入对应页面；返回首页不会再次跳转
  const autoDay = shouldAutoEnter();
  let initialPath = null;
  if (autoDay) {
    markSpecialSeen();
    initialPath = canonicalPath(autoDay.key);
    history.replaceState({}, '', initialPath + location.search);
  }

  // 路由先跑，页面不等待会话
  boot((path) => {
    paintNav();
    document.querySelectorAll('.drawer-links a').forEach((a) => {
      a.classList.toggle('active', a.getAttribute('href') === path);
    });
  }, initialPath);

  // 会话与站点配置并行
  const sessionReady = initSession().then(() => {
    paintNav();
    // 认证相关页面在会话就绪后重绘一次，避免误显示“需要登录”
    const p = currentPath();
    if (state.user && (p === '/power' || p === '/bind' || p === '/admin' || p === '/open-api' || p.startsWith('/profile'))) {
      render(p, location.search);
    }
  }).catch(() => {});

  loadSite().then(() => {
    paintBanner(state.site || {});
    const t = siteText();
    const fd = document.getElementById('foot-desc');
    if (fd) fd.textContent = t.slogan;
  }).catch(() => {});

  onAuthChange((event) => {
    paintNav();
    if (event === 'PASSWORD_RECOVERY') { navigate('/setpwd'); return; }
    if (event === 'SIGNED_IN') {
      const p = currentPath();
      if (p === '/login' || p === '/register') { navigate('/'); return; }
      render(p, location.search);
    }
  });

  // 首次访问协议：延迟约 700ms，仅弹一次
  sessionReady.then(() => {
    const seen = localStorage.getItem('qn_agreement_seen') === '1';
    if (seen) return;
    setTimeout(async () => {
      localStorage.setItem('qn_agreement_seen', '1');
      await ensureAgreed();
    }, 700);
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
