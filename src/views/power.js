/* 电力页：需登录，封禁用户不放行 */

import { h, relTime, num, toast, confirmDialog } from '../core/util.js?v=20261212f';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261212f';
import { state, loadProfile } from '../core/store.js?v=20261212f';
import { copyButton, emptyBlock, errorBlock } from './common.js?v=20261212f';

const KIND_TEXT = {
  newuser: '新用户赠送',
  daily: '每日签到',
  admin: '管理员调整',
  record: '实录奖励',
  post: '发布奖励',
  message: '私信奖励',
  manual: '手动调整',
};

const PAGE_SIZE = 50;

export default {
  title: () => '电力',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk', { style: { height: '160px', borderRadius: '24px', marginBottom: '20px' } }),
      h('div.sk.sk-title'),
      ...Array.from({ length: 5 }, () => h('div.sk.sk-row')),
    );
  },

  async load(ctx) {
    if (!state.user) return { needLogin: true };

    const c = sb();
    const { data: profile, error } = await withTimeout(
      c.from('profiles').select('id,username,power,invite_code,status,invite_count')
        .eq('id', state.user.id).maybeSingle(),
      12000,
    );
    if (error) throw new Error(normalizeError(error));
    if (!profile) return { needLogin: true };
    if (profile.status === 'banned') return { banned: true };

    const { data: logs, error: e2 } = await withTimeout(
      c.from('power_logs').select('id,amount,kind,note,created_at')
        .eq('user_id', state.user.id)
        .order('created_at', { ascending: false })
        .range(0, PAGE_SIZE - 1),
      12000,
    );
    if (e2) throw new Error(normalizeError(e2));

    return { profile, logs: logs || [], page: 0 };
  },

  render(el, data, ctx) {
    if (data.needLogin) {
      return h('div.wrap.sec', h('div.card', emptyBlock('需要登录', '登录后即可查看电力余额与流水。',
        h('a.btn.btn-primary', { href: '/login?next=/power', 'data-link': '' }, '去登录'))));
    }
    if (data.banned) {
      return h('div.wrap.sec', h('div.card', emptyBlock('账号已被封禁', '封禁账号无法使用电力功能，如有疑问请联系管理员。')));
    }

    const p = data.profile;
    let balance = Number(p.power) || 0;
    let logs = data.logs.slice();
    let page = 0;

    /* ---- 余额面板（局部刷新，不整页重建） ---- */
    const numEl = h('div.ph-num', num(balance));
    const inviteEl = h('span.code', p.invite_code || '—');

    const powerCard = h('div.power-hero',
      h('div.ph-row',
        h('div',
          h('div.ph-label', '我的电力'),
          numEl,
          h('div.ph-label', { style: { marginTop: '8px' } }, `已邀请 ${Number(p.invite_count) || 0} 人`),
        ),
        h('button.btn', { type: 'button', id: 'claim-btn' }, '每日签到 +100'),
      ),
    );

    const inviteCard = h('div.card',
      h('div.row-between', { style: { marginBottom: '12px' } },
        h('h3', { style: { fontSize: '14px', fontWeight: 600 } }, '我的邀请码'),
        h('button.btn.btn-ghost.btn-sm', { type: 'button', id: 'regen-btn' }, '重新生成'),
      ),
      h('div.invite-box',
        inviteEl,
        h('span', { style: { marginLeft: 'auto' } }, copyBtn(p.invite_code)),
      ),
      h('p.small', { style: { marginTop: '10px' } }, '把邀请码发给朋友，对方注册时填写即可建立邀请关系。'),
    );

    function copyBtn(code) {
      return copyButton(code || '', '复制');
    }

    /* ---- 流水表 ---- */
    const tbody = h('tbody');
    const pager = h('div.pager');

    function kindText(k) { return KIND_TEXT[k] || '其他'; }

    function paintLogs() {
      tbody.replaceChildren();
      if (!logs.length) {
        tbody.appendChild(h('tr', h('td', { colspan: '4' },
          h('div.empty', { style: { padding: '32px 0' } }, h('p', '暂无流水记录')))));
      } else {
        for (const l of logs) {
          tbody.appendChild(h('tr',
            h('td', kindText(l.kind)),
            h('td', { class: Number(l.amount) >= 0 ? 'num pos' : 'num neg' },
              `${Number(l.amount) >= 0 ? '+' : ''}${num(l.amount)}`),
            h('td.small', l.note || '—'),
            h('td.small', { style: { whiteSpace: 'nowrap' } }, relTime(l.created_at)),
          ));
        }
      }
    }

    function paintPager() {
      pager.replaceChildren();
      if (page > 0) {
        pager.appendChild(h('button', { type: 'button', onClick: () => go(page - 1) }, '上一页'));
      }
      pager.appendChild(h('span.small', { style: { padding: '0 8px' } }, `第 ${page + 1} 页`));
      pager.appendChild(h('button', {
        type: 'button',
        disabled: logs.length < PAGE_SIZE,
        onClick: () => go(page + 1),
      }, '下一页'));
    }

    async function go(next) {
      try {
        const from = next * PAGE_SIZE;
        const { data: rows, error } = await withTimeout(
          sb().from('power_logs').select('id,amount,kind,note,created_at')
            .eq('user_id', state.user.id)
            .order('created_at', { ascending: false })
            .range(from, from + PAGE_SIZE - 1),
          12000,
        );
        if (error) throw error;
        logs = rows || [];
        page = next;
        paintLogs();
        paintPager();
      } catch (e) { toast(normalizeError(e), 'error'); }
    }

    paintLogs();
    paintPager();

    /* ---- 静默签到：进入页面即执行，不弹提示、不阻塞首屏 ---- */
    setTimeout(async () => {
      const btn = powerCard.querySelector('#claim-btn');
      if (btn) btn.disabled = true;
      try {
        const { data: got, error } = await sb().rpc('claim_daily_power');
        if (error) return;                       // 静默失败，不打扰
        const amount = Number(got) || 0;
        if (amount > 0) {
          balance += amount;
          numEl.textContent = num(balance);
          logs.unshift({ id: 'local', amount, kind: 'daily', note: '每日登录赠送', created_at: new Date().toISOString() });
          logs = logs.slice(0, PAGE_SIZE);
          paintLogs();
          paintPager();
        }
        await loadProfile(state.user.id);        // 同步全局档案
      } catch (e) { /* 静默 */ } finally {
        if (btn) btn.disabled = false;
      }
    }, 0);

    /* ---- 重新生成邀请码 ---- */
    inviteCard.querySelector('#regen-btn').addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '重新生成邀请码',
        message: '旧邀请码将立即失效，已建立的邀请关系不受影响。确定继续？',
        okText: '重新生成',
      });
      if (!ok) return;

      try {
        const { data: code, error } = await withTimeout(sb().rpc('regenerate_invite_code'), 12000);
        if (error) throw error;
        inviteEl.textContent = code || '—';
        const box = inviteCard.querySelector('.invite-box');
        const old = box.querySelector('.btn');
        if (old) old.replaceWith(copyBtn(code));
        toast('邀请码已更新');
      } catch (e) { toast(normalizeError(e), 'error'); }
    });

    return h('div',
      h('div.wrap', { style: { paddingTop: '40px' } },
        h('h1', { style: { fontSize: '26px', fontWeight: 700, letterSpacing: '-.02em', marginBottom: '20px' } }, '电力'),
        h('div.grid-2', { style: { alignItems: 'start' } },
          h('div.stack', powerCard, inviteCard),
          h('div.card',
            h('h3', { style: { fontSize: '14px', fontWeight: 600, marginBottom: '8px' } }, '兑换说明'),
            h('p.small', '电力为站内积分，每日签到可获得 100 点。'),
            h('p.small', { style: { marginTop: '8px' } }, '兑换功能暂未开放，开放时间以公告为准；当前电力只进不出，请勿私下交易。'),
            h('p.small', { style: { marginTop: '8px' } }, '流水保留最近记录，按时间倒序分页展示。'),
          ),
        ),
        h('div.card', { style: { marginTop: '20px' } },
          h('h3', { style: { fontSize: '14px', fontWeight: 600, marginBottom: '14px' } }, '电力流水'),
          h('div.admin-table-wrap',
            h('table.table',
              h('thead', h('tr', h('th', '类型'), h('th', '变动'), h('th', '说明'), h('th', '时间'))),
              tbody,
            ),
          ),
          pager,
        ),
      ),
      h('div', { style: { height: '48px' } }),
    );
  },
};
