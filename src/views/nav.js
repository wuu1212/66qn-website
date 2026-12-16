/* 网址导航：站内全部可直接访问的路径（含特殊日期与彩蛋） */

import { h, copyText, toast } from '../core/util.js?v=20261213i';

const GROUPS = [
  {
    title: '主要页面',
    desc: '官网的常规功能入口。',
    items: [
      ['/', '首页', '服务器状态、玩法特色与加入我们。', '核心'],
      ['/download', '下载', '启动器与服务器模组。', '资源'],
      ['/members', '成员', '成员列表与在线状态。', '社区'],
      ['/commands', '指令', '已启用的服务器指令。', '资料'],
      ['/power', '电力', '签到、邀请码与电力流水。', '账号'],
      ['/events', '活动', '活动列表与报名。', '社区'],
      ['/records', '实录', '玩家投稿与截图。', '社区'],
      ['/announce', '公告', '公告列表与详情。', '资讯'],
      ['/agreement', '服务协议', '免责协议全文。', '说明'],
      ['/open-api', '开放平台', '接口文档与开发者中心。', '开发者'],
      ['/anti-fraud', '反诈专区', '账号安全、常见骗局与遇骗处置。', '安全'],
      ['/nav', '网址导航', '当前页面：全部站内路径。', '导航'],
    ],
  },
  {
    title: '账号与后台',
    desc: '登录、注册、个人中心与管理入口。',
    items: [
      ['/login', '登录', '密码 / 验证码 / GitHub OAuth 登录。', '账号'],
      ['/register', '注册', '创建新账号。', '账号'],
      ['/apply', '申请账号', '提交注册申请。', '账号'],
      ['/reset', '找回密码', '邮件重置密码。', '账号'],
      ['/verify', '验证码', '邮箱验证码校验。', '账号'],
      ['/setpwd', '设置新密码', '重置流程的收尾页面。', '账号'],
      ['/profile', '个人中心', '资料、绑定与开发者铭牌。', '账号'],
      ['/bind', '账号绑定', 'QNID / QQ 绑定管理。', '账号'],
      ['/admin', '管理后台', '17 项固定分区，仅管理员可见内容。', '后台'],
    ],
  },
  {
    title: '特殊日期',
    desc: '全体公民放假节日、部分公民放假节日与纪念日。全年可直接访问，对应日期由首页自动进入一次。',
    items: [
      ['/01.01', '元旦', '1 月 1 日 · 法定节假日。', '短链'],
      ['/special/01.01', '元旦（规范路径）', '节日页面的规范地址。', '规范'],
      ['/spring', '春节', '农历除夕至正月初三 · 法定节假日。', '短链'],
      ['/special/spring', '春节（规范路径）', '节日页面的规范地址。', '规范'],
      ['/qingming', '清明', '清明当日 · 法定节假日。', '短链'],
      ['/special/qingming', '清明（规范路径）', '节日页面的规范地址。', '规范'],
      ['/05.01', '劳动节', '5 月 1 日、2 日 · 法定节假日。', '短链'],
      ['/special/05.01', '劳动节（规范路径）', '节日页面的规范地址。', '规范'],
      ['/dragonboat', '端午', '农历五月初五 · 法定节假日。', '短链'],
      ['/special/dragonboat', '端午（规范路径）', '节日页面的规范地址。', '规范'],
      ['/midautumn', '中秋', '农历八月十五 · 法定节假日。', '短链'],
      ['/special/midautumn', '中秋（规范路径）', '节日页面的规范地址。', '规范'],
      ['/10.01', '国庆', '10 月 1 日至 3 日 · 法定节假日。', '短链'],
      ['/special/10.01', '国庆（规范路径）', '节日页面的规范地址。', '规范'],
      ['/03.08', '妇女节', '3 月 8 日 · 部分公民放假。', '短链'],
      ['/special/03.08', '妇女节（规范路径）', '节日页面的规范地址。', '规范'],
      ['/05.04', '青年节', '5 月 4 日 · 部分公民放假。', '短链'],
      ['/special/05.04', '青年节（规范路径）', '节日页面的规范地址。', '规范'],
      ['/06.01', '儿童节', '6 月 1 日 · 部分公民放假。', '短链'],
      ['/special/06.01', '儿童节（规范路径）', '节日页面的规范地址。', '规范'],
      ['/07.01', '建党节', '7 月 1 日 · 纪念日。', '短链'],
      ['/special/07.01', '建党节（规范路径）', '节日页面的规范地址。', '规范'],
      ['/08.01', '建军节', '8 月 1 日 · 部分公民放假。', '短链'],
      ['/special/08.01', '建军节（规范路径）', '节日页面的规范地址。', '规范'],
      ['/12.13', '国家公祭日', '12 月 13 日 · 国家公祭日。', '短链'],
      ['/special/12.13', '国家公祭日（规范路径）', '节日页面的规范地址。', '规范'],
      ['/08.26', '服务器纪念日', '8 月 26 日 · 服务器成立日与周年庆。', '短链'],
      ['/special/08.26', '服务器纪念日（规范路径）', '节日页面的规范地址。', '规范'],
    ],
  },
  {
    title: '彩蛋',
    desc: '直接输入地址即可进入的隐藏页面。',
    items: [
      ['/67', '67', '满屏 67 的沉浸页。', '彩蛋'],
      ['/66', '66', '代码手写的欢迎动画。', '彩蛋'],
    ],
  },
  {
    title: '后台分区',
    desc: '管理后台的固定分区，非管理员进入会提示无权限。',
    items: [
      ['/admin/dashboard', '仪表盘', '后台概览。', '后台'],
      ['/admin/users', '用户管理', '用户与权限。', '后台'],
      ['/admin/announce', '公告发布', '公告内容管理。', '后台'],
      ['/admin/comments', '历史评论', '评论管理。', '后台'],
      ['/admin/reports', '举报管理', '举报处理。', '后台'],
      ['/admin/bindings', '账号绑定', '绑定关系管理。', '后台'],
      ['/admin/banner', '顶部横幅与开关', '横幅与站点开关。', '后台'],
      ['/admin/features', '玩法特色', '首页玩法模块。', '后台'],
      ['/admin/commands', '服务器指令', '指令条目。', '后台'],
      ['/admin/applications', '申请审核', '注册申请与开发者申请。', '后台'],
      ['/admin/members', '成员管理', '成员条目。', '后台'],
      ['/admin/mods', '模组管理', '下载页模组。', '后台'],
      ['/admin/launchers', '启动器管理', '下载页启动器。', '后台'],
      ['/admin/events', '活动管理', '活动与报名。', '后台'],
      ['/admin/records', '游戏实录', '实录审核。', '后台'],
      ['/admin/agreement', '协议设置', '协议文案。', '后台'],
      ['/admin/server', '服务器设置', '地址、端口与站点文案。', '后台'],
    ],
  },
];

const DYNAMIC = [
  ['/events/:id', '活动详情页'],
  ['/announce/:id', '公告详情页'],
  ['/profile/:id', '他人主页'],
  ['/special/:key', '特殊日期页面通配'],
  ['/admin/:section', '后台分区通配'],
];

function card([path, name, desc, tag]) {
  const copy = h('button.nav-site-copy', { type: 'button' }, '复制');
  copy.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const ok = await copyText(location.origin + path);
    if (ok) {
      copy.textContent = '已复制';
      toast('网址已复制');
      setTimeout(() => { copy.textContent = '复制'; }, 1400);
    } else toast('复制失败，请手动选择', 'error');
  });

  return h('a.nav-site-card', {
    href: path, 'data-link': '',
    'data-search': `${path} ${name} ${desc} ${tag}`.toLowerCase(),
  },
    h('div.nav-site-card-top',
      h('span.nav-site-name', name),
      h('span.nav-site-tag', tag),
    ),
    h('p.nav-site-desc', desc),
    h('div.nav-site-path', h('code', path), copy),
  );
}

export default {
  title: () => '网址导航',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title', { style: { width: '30%' } }),
      ...Array.from({ length: 6 }, () => h('div.sk', { style: { height: '96px', borderRadius: '16px' } })),
    );
  },

  load() { return {}; },

  render() {
    const groups = h('div');
    const empty = h('div.card.nav-site-empty',
      h('div.empty', h('h3', '没有匹配的网址'), h('p', '换个关键词试试。')),
    );
    empty.hidden = true;

    const cards = [];
    GROUPS.forEach((g) => {
      const grid = h('div.nav-site-grid');
      g.items.forEach((item) => {
        const c = card(item);
        cards.push(c);
        grid.appendChild(c);
      });
      groups.appendChild(h('section.nav-site-group',
        h('h2', g.title),
        h('p', g.desc),
        grid,
      ));
    });

    const filter = h('input.nav-site-filter', {
      type: 'search', placeholder: '筛选路径、名称或说明…', 'aria-label': '筛选网址',
    });
    filter.addEventListener('input', () => {
      const q = filter.value.trim().toLowerCase();
      let shown = 0;
      cards.forEach((c) => {
        const hit = !q || c.dataset.search.includes(q);
        c.hidden = !hit;
        if (hit) shown += 1;
      });
      Array.from(groups.children).forEach((g) => {
        const visible = Array.from(g.querySelectorAll('.nav-site-card')).some((c) => !c.hidden);
        g.hidden = !visible;
      });
      empty.hidden = shown !== 0;
    });

    return h('div.wrap.sec',
      h('div.page-head',
        h('h1', '网址导航'),
        h('p', '66qnmc.top 下可直接访问的全部路径，包含特殊日期、彩蛋与后台分区。点击卡片即可跳转，右侧可复制完整网址。'),
      ),
      filter,
      groups,
      empty,
      h('div.card', { style: { marginTop: '36px' } },
        h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '10px' } }, '动态路径说明'),
        h('p.small', '以下路径中的 :id / :key / :section 需要替换为真实值，不作为直接导航项：'),
        h('div', { style: { marginTop: '10px' } },
          ...DYNAMIC.map(([p, d]) => h('div.row', { style: { gap: '10px', marginBottom: '6px' } },
            h('code', p), h('span.small', d))),
        ),
        h('p.small', { style: { marginTop: '12px' } }, '静态托管下深链首访会先返回 404，再由 404.html 回退到前端路由，属预期行为。'),
      ),
      h('div', { style: { height: '24px' } }),
    );
  },
};
