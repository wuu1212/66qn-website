/* 开放平台接口文档 */

import { h, copyText } from '../core/util.js?v=20261212g';
import { SUPABASE_URL, OPEN_API_BASE } from '../core/http.js?v=20261212g';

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

export default {
  title: () => '开放平台',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      ...Array.from({ length: 8 }, (_, i) => h('div.sk.sk-line', { style: { width: i % 3 === 2 ? '70%' : '100%' } })),
    );
  },

  load() {
    return { url: endpoint() };
  },

  render(el, data) {
    const url = data.url;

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
        codeBlock(`curl -X POST '${url || '<接口地址>'}' \\\n  -H 'Content-Type: application/json' \\\n  -H 'apikey: <anon key>' \\\n  -d '{"p_uid":"QN-XXXX-XXXX","p_action":"ping"}'`),
      ),

      section('auth', '鉴权说明',
        h('p', '每个开放账号拥有一个 p_uid（即开放账号 UID），由管理员在后台创建。调用时必须在请求体中携带 p_uid，服务端据此校验账号状态与权限位。'),
        h('ul',
          h('li', 'p_uid 即开放账号 UID，不是网站用户名，也不是游戏内 ID。'),
          h('li', 'p_uid 泄露等同于密钥泄露，请勿写入前端代码或公开仓库。'),
          h('li', '权限位逐项独立：未开启的动作会直接返回权限错误。'),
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
        codeBlock(`{\n  "p_uid": "QN-XXXX-XXXX",\n  "p_action": "deduct_power",\n  "p_username": "Steve",\n  "p_amount": 100\n}`),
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
      ),
      h('div.wrap.doc-layout', toc, body),
      h('div', { style: { height: '64px' } }),
    );
  },
};
