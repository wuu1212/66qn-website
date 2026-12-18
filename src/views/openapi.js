/* 开放平台接口文档 + 开发者中心（OAuth 登录 / 升级申请） */

import { h, copyText, toast, absTime } from '../core/util.js?v=20261218b';
import { SUPABASE_URL, OPEN_API_BASE, sb, withTimeout, normalizeError } from '../core/http.js?v=20261218b';
import { state } from '../core/store.js?v=20261218b';
import { statusBadge } from './common.js?v=20261218b';

const REASON_MIN = 2;
const REASON_MAX = 500;

const ACTIONS = [
  ['ping', '无', '—', '连通性探测，返回 pong 与服务器时间。'],
  ['get_info', 'get_info', 'p_username', '查询玩家公开资料：用户名、游戏 ID、注册时间、状态。'],
  ['get_power', 'get_power', 'p_username', '查询玩家电力余额。'],
  ['checkin', 'checkin', 'p_username', '为玩家执行每日签到（每自然日一次，重复调用不会重复发放）。'],
  ['add_power', 'add_power', 'p_username + p_amount', '为玩家增加电力，数量为 1–100000 的整数。'],
  ['deduct_power', 'deduct_power', 'p_username + p_amount', '扣减玩家电力，余额不足时原子拒绝。'],
];

const PERMS = [
  ['can_get_info', 'get_info'],
  ['can_get_power', 'get_power'],
  ['can_checkin', 'checkin'],
  ['can_add_power', 'add_power'],
  ['can_deduct_power', 'deduct_power'],
];

function endpoint() {
  if (OPEN_API_BASE) return OPEN_API_BASE.replace(/\/+$/, '') + '/rpc/open_api';
  if (SUPABASE_URL) return SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/rpc/open_api';
  return '';
}

function codeBlock(code, lang = 'bash') {
  const pre = h('pre');
  pre.textContent = code;                 // 文本节点：保留换行且天然转义
  const wrap = h('div.code-block', { 'data-lang': lang },
    h('button.cb-copy', {
      type: 'button',
      onClick: async () => {
        const ok = await copyText(code);
        if (ok) {
          const t = wrap.querySelector('.cb-copy');
          t.textContent = '已复制';
          setTimeout(() => { t.textContent = '复制'; }, 1400);
        }
      },
    }, '复制'),
    pre,
  );
  return wrap;
}

function section(id, title, ...body) {
  return h('section', { id },
    h('h2', title),
    ...body,
  );
}

const ghIcon = () => h('svg', {
  width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': 'true',
}, h('path', {
  d: 'M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38v-1.34c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.23 1.88.87 2.34.67.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.01.08-2.11 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.91.08 2.11.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8z',
}));

function oauthButton() {
  const btn = h('button.btn.btn-primary', { type: 'button' }, ghIcon(), ' 使用 GitHub 登录');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const { error } = await sb().auth.signInWithOAuth({
        provider: 'github',
        options: { redirectTo: location.origin + '/open-api' },
      });
      if (error) throw error;
    } catch (e) {
      btn.disabled = false;
      toast(normalizeError(e), 'error');
    }
  });
  return btn;
}

function statusNode(status) {
  if (status === 'approved') return statusBadge('ok', '已通过');
  if (status === 'pending') return statusBadge('warn', '审核中');
  if (status === 'rejected') return statusBadge('danger', '未通过');
  return h('span.badge', status);
}

function historyBlock(apps) {
  if (!apps || !apps.length) return null;
  return h('div.dev-history',
    h('h3', '历史申请'),
    h('div.dev-history-list', ...apps.map((a) => h('div.dev-history-item',
      h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
        statusNode(a.status),
        h('span.small', absTime(a.created_at)),
      ),
      h('p', a.reason),
      a.note ? h('p.small', '管理员备注：', a.note) : null,
    ))),
  );
}

function myUidBlock(self, ctx) {
  const wrap = h('div.dev-self');
  if (!self) return wrap;

  function show(uid, isNew) {
    const copy = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '复制 UID');
    copy.addEventListener('click', async () => {
      const ok = await copyText(uid);
      if (ok) { copy.textContent = '已复制'; setTimeout(() => { copy.textContent = '复制 UID'; }, 1400); }
    });
    wrap.replaceChildren(
      h('h3', '我的开放账号 UID'),
      h('p.small', isNew
        ? '已为你创建开放账号。下面这段 UID 就是调用 open_api 时使用的 p_uid。'
        : '下面这段 UID 就是调用 open_api 时使用的 p_uid。'),
      h('div', {
        style: {
          display: 'flex', alignItems: 'center', gap: '8px',
          flexWrap: 'wrap', marginTop: '8px',
        },
      },
      h('code', {
        style: {
          flex: '1 1 300px', wordBreak: 'break-all',
          padding: '8px 10px', borderRadius: '8px',
          background: 'var(--surface-2, rgba(255,255,255,.04))',
          fontSize: '12px', lineHeight: '1.6',
        },
      }, uid),
      copy),
      h('p.small', { style: { marginTop: '10px', color: 'var(--text-3)' } },
        '泄露 UID 等同于泄露凭证，请勿写入前端代码或公开仓库。需要重置请联系管理员。'),
    );
  }

  if (self.uid) { show(self.uid, false); return wrap; }

  const btn = h('button.btn.btn-primary.btn-sm', { type: 'button' }, '领取我的 UID');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const { data, error } = await withTimeout(sb().rpc('claim_open_account'), 12000);
      if (error) throw error;
      if (data && data.uid) {
        show(String(data.uid), true);
        return;
      }
      // 已领取过：claim 不回明文，改由 view_my_open_uid 取回
      const r = await withTimeout(sb().rpc('view_my_open_uid'), 12000);
      if (!r.error && r.data) { show(String(r.data), false); return; }
      toast('你已领取过开放账号，但暂时无法取回 UID 明文，请联系管理员', 'error');
    } catch (e) {
      toast(normalizeError(e), 'error');
      if (window.console) console.error('[claim_open_account]', e);
    } finally {
      btn.disabled = false;
    }
  });

  wrap.append(
    h('h3', '我的开放账号 UID'),
    h('p.small', '已绑定 QNID 且设置了昵称的用户，可以自助领取一个开放账号，用于让模组或第三方程序调用开放平台接口（查询电力、扣减电力、签到等）。'),
    h('div', { style: { marginTop: '10px' } }, btn),
  );
  return wrap;
}

function oauthAccountBlock(oauth, ctx) {
  const wrap = h('div.dev-oauth');
  if (!oauth) return wrap;

  if (oauth.pending) {
    wrap.append(h('div.dev-notice',
      h('h3', 'OAuth 登录账号功能尚未启用'),
      h('p', '数据库结构还未就绪，暂时不能提交 OAuth 登录账号申请。'),
      h('p.small', '请管理员在 Supabase SQL Editor 执行 backend/supabase/patches/2026-12-16-oauth-account.sql，然后刷新本页。'),
    ));
    return wrap;
  }
  if (oauth.error) {
    wrap.append(h('div.dev-notice',
      h('h3', 'OAuth 登录账号暂不可用'),
      h('p', oauth.error),
    ));
    return wrap;
  }

  const apps = oauth.applications || [];
  const latest = apps[0];
  wrap.append(
    h('h3', 'OAuth 登录账号'),
    h('p.small', '个人可申请创建 OAuth 登录账号，需管理员审核。通过后会生成开放账号 UID（p_uid），用于开放平台接口调用。'),
  );

  if (latest && latest.status === 'approved') {
    /* open_account_id 是 open_accounts 的主键（uuid），不是调用用的 p_uid。
     * p_uid 明文以密文形式存储，只能由管理员在后台解密后线下发放。 */
    const accId = latest.open_account_id || '';
    const copy = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '复制账号 ID');
    copy.addEventListener('click', async () => {
      if (!accId) return;
      const ok = await copyText(accId);
      if (ok) { copy.textContent = '已复制'; setTimeout(() => { copy.textContent = '复制账号 ID'; }, 1400); }
    });
    wrap.append(h('div.dev-approved',
      h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
        statusBadge('ok', '已通过'),
        h('span', `OAuth 登录账号已创建：${latest.app_name}`),
      ),
      h('p.small', '开放账号 ID（内部标识，供管理员核对）：'),
      h('div.dev-uid', h('code', accId || '—'), copy),
      h('p.small', '调用 open_api 需要的是 UID（以 ok_ 开头），出于安全考虑不在页面展示。请联系管理员在后台「开放平台账号 → 查看 UID」获取，并像密码一样保管，不要写进前端代码或公开仓库。'),
      h('p.small', '新账号默认不开启任何权限位；如需调用具体 action，请联系管理员开通。'),
    ));
  } else if (latest && latest.status === 'pending') {
    wrap.append(h('div.dev-notice',
      h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
        statusBadge('warn', '审核中'),
        h('span', `OAuth 登录账号申请已提交：${latest.app_name}`),
      ),
      h('p', latest.reason),
      latest.redirect_uri ? h('p.small', `回调地址：${latest.redirect_uri}`) : null,
      h('p.small', `提交于 ${absTime(latest.created_at)}`),
    ));
  } else {
    if (latest && latest.status === 'rejected') {
      wrap.append(h('div.dev-reject',
        h('p', `上次 OAuth 登录账号申请未通过：${latest.app_name}`),
        latest.note ? h('p.small', '管理员备注：', latest.note) : null,
      ));
    }
    const nameInput = h('input.input', { maxlength: '60', placeholder: '账号 / 应用名称（2–60 字）' });
    const uriInput = h('input.input', { maxlength: '300', placeholder: '回调地址，可选，需 http(s):// 开头' });
    const reasonInput = h('textarea.textarea', { rows: '3', maxlength: String(REASON_MAX), placeholder: '请说明申请 OAuth 登录账号的用途（2–500 字）' });
    const submit = h('button.btn.btn-primary', { type: 'button' }, '提交 OAuth 账号申请');
    submit.addEventListener('click', async () => {
      const appName = nameInput.value.trim();
      const reason = reasonInput.value.trim();
      const uri = uriInput.value.trim();
      if (appName.length < 2 || appName.length > 60) { toast('账号名称需为 2–60 字', 'error'); return; }
      if (reason.length < REASON_MIN || reason.length > REASON_MAX) { toast(`用途说明需为 ${REASON_MIN}–${REASON_MAX} 字`, 'error'); return; }
      if (uri && !/^https?:\/\//i.test(uri)) { toast('回调地址需以 http:// 或 https:// 开头', 'error'); return; }
      submit.disabled = true;
      submit.textContent = '提交中…';
      try {
        const { data, error } = await withTimeout(
          sb().rpc('submit_oauth_account_application', {
            p_app_name: appName, p_reason: reason, p_redirect_uri: uri,
          }), 12000,
        );
        if (error) throw error;
        if (data && data.ok === false) throw new Error(data.error || '提交失败');
        toast('OAuth 登录账号申请已提交，等待管理员审核');
        ctx.navigate('/open-api');
      } catch (e) {
        submit.disabled = false;
        submit.textContent = '提交 OAuth 账号申请';
        toast(normalizeError(e), 'error');
      }
    });
    wrap.append(h('div.dev-form',
      h('h4', '申请创建 OAuth 登录账号'),
      nameInput,
      h('div', { style: { height: '10px' } }),
      uriInput,
      h('div', { style: { height: '10px' } }),
      reasonInput,
      h('div.dev-form-foot', h('span.small', '提交后由管理员审批'), submit),
    ));
  }

  if (apps.length > 1) {
    wrap.append(h('div.dev-history',
      h('h3', '申请记录'),
      h('div.dev-history-list', ...apps.slice(1).map((a) => h('div.dev-history-item',
        h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
          statusNode(a.status),
          h('span.small', absTime(a.created_at)),
        ),
        h('p', `${a.app_name}：${a.reason}`),
        a.note ? h('p.small', '管理员备注：', a.note) : null,
      ))),
    ));
  }
  return wrap;
}

function applyForm(ctx) {
  const area = h('textarea.textarea', {
    maxlength: String(REASON_MAX),
    rows: '4',
    placeholder: '请说明你注册开发者账号的原因（2–500 字）',
  });
  const counter = h('span.small', `0 / ${REASON_MAX}`);
  area.addEventListener('input', () => { counter.textContent = `${area.value.length} / ${REASON_MAX}`; });

  const btn = h('button.btn.btn-primary', { type: 'button' }, '提交申请');
  btn.addEventListener('click', async () => {
    const reason = area.value.trim();
    if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
      toast(`申请原因需为 ${REASON_MIN}–${REASON_MAX} 字`, 'error');
      return;
    }
    btn.disabled = true;
    btn.textContent = '提交中…';
    try {
      const { data, error } = await withTimeout(
        sb().rpc('submit_developer_application', { p_reason: reason }), 12000,
      );
      if (error) throw error;
      if (data && data.ok === false) throw new Error(data.error || '提交失败');
      toast('申请已提交，等待管理员审批');
      ctx.navigate('/open-api');
    } catch (e) {
      btn.disabled = false;
      btn.textContent = '提交申请';
      toast(normalizeError(e), 'error');
    }
  });

  return h('div.dev-form',
    h('h3', '升级为开发者账号'),
    h('p.small', '任何登录用户均可提交。管理员审批通过后，个人主页将显示「开发者」铭牌。'),
    area,
    h('div.dev-form-foot', counter, btn),
  );
}

function devPanel(dev, self, ctx) {
  const body = h('div.dev-panel-body');

  if (!state.user) {
    body.append(h('div.dev-login',
      h('p', '登录后即可提交「升级为开发者账号」申请。开放平台支持 GitHub OAuth 登录，授权完成后自动返回本页。'),
      h('div.dev-login-actions',
        oauthButton(),
        h('a.btn.btn-ghost', { href: '/login?next=/open-api', 'data-link': '' }, '站内账号登录'),
      ),
      h('p.small', '也可先到 /register 注册站内账号，或使用已有的 GitHub 绑定直接登录。'),
    ));
  } else if (dev.pending) {
    body.append(h('div.dev-notice',
      h('h3', '开发者功能尚未启用'),
      h('p', '数据库结构还未就绪，暂时不能提交开发者申请。开放平台接口文档与网站其他功能不受影响。'),
      h('p.small', '请管理员在 Supabase SQL Editor 执行 backend/supabase/patches/2026-12-13-developer.sql，然后刷新本页。'),
    ));
  } else if (dev.error) {
    body.append(h('div.dev-notice',
      h('h3', '开发者功能暂不可用'),
      h('p', dev.error),
      h('p.small', '请管理员在 Supabase SQL Editor 执行 backend/supabase/patches/2026-12-13-developer.sql 后刷新。'),
    ));
  } else if (dev.isDeveloper) {
    body.append(h('div.dev-approved',
      h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
        statusBadge('brand', '开发者'),
        h('span', '已升级为开发者账号'),
      ),
      h('p.small', dev.developerSince ? `升级时间：${absTime(dev.developerSince)}` : '开发者权限已生效。'),
    ));
  } else {
    const latest = (dev.applications || [])[0];
    if (latest && latest.status === 'pending') {
      body.append(h('div.dev-notice',
        h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
          statusBadge('warn', '审核中'),
          h('span', '申请已提交，等待管理员审批'),
        ),
        h('p', latest.reason),
        h('p.small', `提交于 ${absTime(latest.created_at)}`),
      ));
    } else {
      if (latest && latest.status === 'rejected') {
        body.append(h('div.dev-reject',
          h('p', '上次申请未通过，可修改原因后重新提交。'),
          latest.note ? h('p.small', '管理员备注：', latest.note) : null,
        ));
      }
      body.append(applyForm(ctx));
    }
    body.append(historyBlock(dev.applications));
  }

  if (state.user && self) body.append(myUidBlock(self, ctx));

  if (state.user && dev.oauth) body.append(oauthAccountBlock(dev.oauth, ctx));

  return h('section.dev-panel',
    h('div.dev-panel-head',
      h('div',
        h('h2', '开发者中心'),
        h('p', 'OAuth 登录 · 开发者申请 · OAuth 登录账号申请'),
      ),
      state.user ? h('a.btn.btn-ghost.btn-sm', { href: '/profile', 'data-link': '' }, '我的主页') : null,
    ),
    body,
  );
}

export default {
  title: () => '开放平台',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      ...Array.from({ length: 8 }, (_, i) => h('div.sk.sk-line', { style: { width: i % 3 === 2 ? '70%' : '100%' } })),
    );
  },

  async load() {
    const url = endpoint();
    const oauth = { pending: false, error: '', applications: [] };
    const dev = { isDeveloper: false, developerSince: null, applications: [], error: '', pending: false, oauth };
    const self = { uid: null };
    if (!state.user) return { url, dev, self };

    const notReady = (e) => ['PGRST205', '42P01', '42703', '42883']
      .includes(String((e && (e.code || e.status)) || ''));

    try {
      const [prof, apps] = await Promise.all([
        withTimeout(sb().from('profiles')
          .select('is_developer,developer_since').eq('id', state.user.id).maybeSingle(), 12000),
        withTimeout(sb().from('developer_applications')
          .select('id,reason,status,note,created_at,reviewed_at')
          .eq('user_id', state.user.id).order('created_at', { ascending: false }).limit(10), 12000),
      ]);
      if (prof.error) throw prof.error;
      if (apps.error) throw apps.error;
      dev.isDeveloper = Boolean(prof.data && prof.data.is_developer);
      dev.developerSince = prof.data && prof.data.developer_since;
      dev.applications = apps.data || [];
    } catch (e) {
      if (notReady(e)) dev.pending = true;
      else dev.error = normalizeError(e);
    }

    try {
      const { data, error } = await withTimeout(
        sb().from('oauth_account_applications')
          .select('id,app_name,reason,redirect_uri,status,note,open_account_id,created_at,reviewed_at')
          .eq('user_id', state.user.id).order('created_at', { ascending: false }).limit(10), 12000,
      );
      if (error) throw error;
      oauth.applications = data || [];
    } catch (e) {
      if (notReady(e)) oauth.pending = true;
      else oauth.error = normalizeError(e);
    }

    // 自助开放账号：有值说明已领取（source='self' 且绑定了本人昵称）
    try {
      const r = await withTimeout(sb().rpc('view_my_open_uid'), 12000);
      if (!r.error && r.data) self.uid = String(r.data);
    } catch (e) { /* 函数未部署时静默跳过，页面仍可正常浏览文档 */ }

    return { url, dev, self };
  },

  render(el, data, ctx) {
    const url = data.url;
    const self = data.self || null;
    const dev = data.dev || {
      isDeveloper: false, developerSince: null, applications: [], error: '', pending: false,
      oauth: { pending: false, error: '', applications: [] },
    };

    const toc = h('nav.doc-nav', { 'aria-label': '文档目录' },
      ['overview', 'auth', 'rate', 'actions', 'response', 'deduct', 'errors'].map((id, i) => h('a', {
        href: `#${id}`,
        onClick: (e) => {
          e.preventDefault();
          const t = document.getElementById(id);
          if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      }, ['接口总览', '鉴权说明', '限频规则', 'action 一览', '返回体结构', '电力扣减详解', '错误说明'][i])),
    );

    const body = h('div.doc',
      section('overview', '接口总览',
        h('p', '开放平台以单个 RPC 端点提供能力，所有动作通过 p_action 区分。请求体为 JSON，响应体为 JSON。'),
        url
          ? h('div',
            h('p', '当前部署的接口地址：'),
            codeBlock(`POST ${url}\nContent-Type: application/json\napikey: <你的 anon key>`),
          )
          : h('div', h('p', '接口地址未配置。请在 config.js 中填写 OPEN_API_BASE（或 SUPABASE_URL）后重新部署。'),
            codeBlock('POST <未配置>')),
        h('h3', '请求示例'),
        codeBlock(`curl -X POST '${url || '<接口地址>'}' \\\n  -H 'Content-Type: application/json' \\\n  -H 'apikey: <anon key>' \\\n  -d '{"p_uid":"ok_1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f","p_action":"ping"}'`),
      ),

      section('auth', '鉴权说明',
        h('p', '每个开放账号拥有一个 p_uid（即开放账号 UID）。个人可在上方开发者中心提交「OAuth 登录账号」申请，经管理员审核通过后自动创建开放账号。调用时必须在请求体中携带 p_uid，服务端据此校验账号状态与权限位。'),
        h('ul',
          h('li', 'p_uid 即开放账号 UID，不是网站用户名，也不是游戏内 ID。'),
          h('li', 'p_uid 泄露等同于密钥泄露，请勿写入前端代码或公开仓库。'),
          h('li', '权限位逐项独立：未开启的动作会直接返回权限错误；新创建的账号默认不开启任何权限位。'),
          h('li', '站点账号的 OAuth 登录只用于身份识别与提交申请，不等同于开放账号 UID。'),
        ),
        h('table.doc-table',
          h('thead', h('tr', h('th', '权限位'), h('th', '对应 action'))),
          h('tbody', ...PERMS.map(([p, a]) => h('tr', h('td', h('code', p)), h('td', h('code', a))))),
        ),
      ),

      section('rate', '限频规则',
        h('p', '服务端按账号维度记录调用。高频轮询会被拒绝，请遵循以下约定：'),
        h('ul',
          h('li', 'ping 建议间隔不低于 30 秒，仅用于探活。'),
          h('li', 'get_power / get_info 建议本地缓存 30 秒以上。'),
          h('li', 'checkin 每自然日只需调用一次，重复调用返回未发放。'),
          h('li', '写操作（add_power / deduct_power）不要并发重试，重试前必须先查询余额。'),
        ),
      ),

      section('actions', 'action 一览',
        h('table.doc-table',
          h('thead', h('tr', h('th', 'p_action'), h('th', '需要权限位'), h('th', '必填参数'), h('th', '语义'))),
          h('tbody', ...ACTIONS.map(([a, p, args, desc]) => h('tr',
            h('td', h('code', a)),
            h('td', p === '无' ? '—' : h('code', p)),
            h('td', args),
            h('td', desc),
          ))),
        ),
        h('p', '对应的权限位命名统一为 can_ 前缀，例如 can_get_power、can_deduct_power。'),
      ),

      section('response', '返回体结构',
        h('p', '成功与失败共用同一外层结构，通过 ok 字段区分：'),
        codeBlock(`{\n  "ok": true,\n  "action": "get_power",\n  "data": { "username": "Steve", "power": 1200 }\n}`),
        h('p', '失败时 ok 为 false，error 为可直接展示的中文说明：'),
        codeBlock(`{\n  "ok": false,\n  "action": "deduct_power",\n  "error": "余额不足"\n}`),
      ),

      section('deduct', '电力扣减（deduct_power）详解',
        h('p', '扣减是最容易出错的动作，接入前请完整阅读本节。'),
        h('ul',
          h('li', '电力数量必须是 1–100000 之间的整数，超出范围直接拒绝。'),
          h('li', '余额不足时服务端原子拒绝，且不写入任何流水记录。'),
          h('li', '扣减非幂等：同一请求重复提交会重复扣减。接入方应先调用 get_power 查询余额对账，再决定是否扣减。'),
          h('li', '扣减成功会写入一条流水，可用于事后核对。'),
        ),
        h('h3', '推荐调用顺序'),
        codeBlock(`1. get_power  -> 读取当前余额\n2. 本地校验：余额 >= 本次扣减数量\n3. deduct_power -> 提交扣减\n4. 失败则停止，不要自动重试\n5. 定期 get_power 对账`),
        h('h3', '请求示例'),
        codeBlock(`{\n  "p_uid": "ok_1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f",\n  "p_action": "deduct_power",\n  "p_username": "Steve",\n  "p_amount": 100\n}`),
      ),

      section('errors', '错误说明',
        h('table.doc-table',
          h('thead', h('tr', h('th', '错误说明'), h('th', '原因'), h('th', '处理方式'))),
          h('tbody',
            h('tr', h('td', '未知操作：xxx'), h('td', 'p_action 拼写错误'), h('td', '对照 action 一览修正')),
            h('tr', h('td', '没有权限执行此操作'), h('td', '对应权限位未开启'), h('td', '联系管理员开通')),
            h('tr', h('td', '账号已停用'), h('td', '开放账号被禁用'), h('td', '联系管理员')),
            h('tr', h('td', '余额不足'), h('td', '扣减超过当前余额'), h('td', '先查询余额，降低扣减量')),
            h('tr', h('td', '数量必须是 1-100000 的整数'), h('td', 'p_amount 越界或非整数'), h('td', '修正参数后重试')),
            h('tr', h('td', '玩家不存在'), h('td', 'p_username 无匹配档案'), h('td', '核对游戏内用户名')),
          ),
        ),
        h('p.small', '以上为业务层错误；网络层错误（超时、5xx）请自行重试，但写操作重试前务必先对账。'),
      ),
    );

    return h('div',
      h('div.wrap',
        h('div.page-head',
          h('h1', '开放平台接口'),
          h('p', '面向开发者的电力与资料接口。所有写操作请在服务端发起，不要暴露 p_uid。'),
        ),
        devPanel(dev, self, ctx),
      ),
      h('div.wrap.doc-layout', toc, body),
      h('div', { style: { height: '64px' } }),
    );
  },
};
