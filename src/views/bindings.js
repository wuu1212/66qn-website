/* 账号绑定：QNID 校验码 + QQ 绑定 */

import { h, relTime, absTime, countdown, toast, confirmDialog } from '../core/util.js?v=20261216i';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261216i';
import { state, loadSite, flag } from '../core/store.js?v=20261216i';
import { startPoll, stopPoll } from '../core/polls.js?v=20261216i';
import { emptyBlock } from './common.js?v=20261216i';

const POLL_KEY = 'bind-poll';
const POLL_MS = 3000;
let tickTimer = null;

function stopTimers() {
  stopPoll(POLL_KEY);
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
}

export default {
  title: () => '账号绑定',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      h('div.sk', { style: { height: '160px', borderRadius: '16px', marginBottom: '16px' } }),
      h('div.sk', { style: { height: '120px', borderRadius: '16px' } }),
    );
  },

  async load() {
    // 进入前先清掉遗留的倒计时与轮询，避免双倒计时
    stopTimers();

    if (!state.user) return { needLogin: true };

    // 并行加载，任一失败不整页崩溃
    const [siteRes, bindRes, qqRes] = await Promise.allSettled([
      loadSite(),
      withTimeout(sb().rpc('qnid_my_bindings'), 12000),
      withTimeout(sb().rpc('qq_my_state'), 12000),
    ]);

    const pick = (r) => (r.status === 'fulfilled' ? r.value : null);

    const bindRaw = pick(bindRes);
    const bindings = bindRaw && bindRaw.data
      ? (Array.isArray(bindRaw.data) ? bindRaw.data : bindRaw.data.bindings || [])
      : [];

    const qqRaw = pick(qqRes);
    const qq = qqRaw && qqRaw.data ? qqRaw.data : { bound: false, pending: false };

    return {
      bindings,
      qq,
      qnidOn: flag('qnid_bind_enabled', true),
      qqOn: flag('qq_bind_enabled', false),
      degraded: bindRes.status === 'rejected',
    };
  },

  render(el, data, ctx) {
    if (data.needLogin) {
      return h('div.wrap.sec', h('div.card', emptyBlock('需要登录', '登录后即可绑定游戏账号。',
        h('a.btn.btn-primary', { href: '/login?next=/bind', 'data-link': '' }, '去登录'))));
    }

    let bindings = data.bindings.slice();
    let codeState = null;      // { code, game_username, expires_at }
    let deadline = 0;

    /* ---------- 已绑定列表 ---------- */
    const listBox = h('div.signup-list');

    function paintList() {
      listBox.replaceChildren();
      if (!bindings.length) {
        listBox.appendChild(h('p.small', '还没有绑定游戏账号。'));
        return;
      }
      for (const b of bindings) {
        listBox.appendChild(h('div.signup',
          h('span', b.game_username),
          b.premium ? h('span.badge.badge-brand', '正版') : h('span.badge', '离线'),
          h('span.small', { style: { marginLeft: 'auto' } }, b.bound_at ? relTime(b.bound_at) : ''),
          h('button.btn.btn-ghost.btn-sm', {
            type: 'button',
            onClick: async () => {
              const ok = await confirmDialog({
                title: '解绑游戏账号',
                message: `确定解绑 ${b.game_username}？解绑后将无法用该账号进入服务器。`,
                okText: '解绑',
                danger: true,
              });
              if (!ok) return;
              try {
                const { data: r, error } = await withTimeout(sb().rpc('qnid_unbind', { p_binding: b.id }), 12000);
                if (error) throw error;
                if (r && r.unbound === false) throw new Error('解绑失败，请稍后重试');
                bindings = bindings.filter((x) => x.id !== b.id);
                paintList();
                toast('已解绑');
              } catch (e) { toast(normalizeError(e), 'error'); }
            },
          }, '解绑'),
        ));
      }
    }

    /* ---------- QNID 校验码 ---------- */
    const qnidPanel = h('div.card');
    const codeBox = h('div');

    function paintQnid() {
      qnidPanel.replaceChildren();
      qnidPanel.appendChild(h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '6px' } }, '绑定游戏账号'));
      qnidPanel.appendChild(h('p.small', { style: { marginBottom: '14px' } },
        '在游戏内输入校验码完成绑定。校验码有效期 10 分钟。'));

      if (!data.qnidOn) {
        qnidPanel.appendChild(h('div.draft-tip', '管理员已关闭校验码绑定，暂时无法新建绑定。如需绑定请联系管理员。'));
        return;
      }

      if (codeState) {
        const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
        qnidPanel.appendChild(h('div.invite-box', { style: { fontSize: '22px', letterSpacing: '.3em', justifyContent: 'center' } },
          h('span.code', codeState.code || '----')));
        qnidPanel.appendChild(h('p.small', { style: { marginTop: '10px' } },
          `游戏账号：${codeState.game_username || '—'}`));
        qnidPanel.appendChild(h('p.small', { id: 'bind-left' },
          left > 0 ? `剩余有效期 ${countdown(left)}` : '校验码已过期，可重新申请。'));

        const cancel = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '取消校验码');
        cancel.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '取消校验码',
            message: '取消后当前校验码会立即失效，需要重新申请，确定继续？',
            okText: '取消校验码',
            danger: true,
          });
          if (!ok) return;
          try {
            await withTimeout(sb().rpc('qnid_cancel_code'), 10000);
          } catch (e) { /* 取消失败也让本地复位 */ }
          codeState = null;
          stopPoll(POLL_KEY);
          paintQnid();
          toast('已取消');
        });
        qnidPanel.appendChild(h('div', { style: { marginTop: '12px' } }, cancel));
        return;
      }

      const input = h('input.input', { placeholder: '你的游戏内 ID', maxlength: '32' });
      const btn = h('button.btn.btn-primary', { type: 'button' }, '申请校验码');

      btn.addEventListener('click', async () => {
        const name = input.value.trim();
        if (!name) { toast('请填写游戏内 ID', 'error'); input.focus(); return; }
        btn.disabled = true;
        btn.textContent = '申请中…';
        try {
          const { data: r, error } = await withTimeout(sb().rpc('qnid_request_code', { p_game_username: name }), 12000);
          if (error) throw error;
          if (!r || r.ok === false) throw new Error((r && r.error) || '申请失败');
          codeState = { code: r.code, game_username: r.game_username || name, expires_at: r.expires_at };
          deadline = r.expires_at ? new Date(r.expires_at).getTime() : Date.now() + 10 * 60 * 1000;
          paintQnid();
          startPoll(POLL_KEY, pollStatus, POLL_MS);
          startTick();
        } catch (e) {
          toast(normalizeError(e), 'error');
          btn.disabled = false;
          btn.textContent = '申请校验码';
        }
      });

      qnidPanel.appendChild(h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } }, input, btn));
      qnidPanel.appendChild(h('p.small', { style: { marginTop: '10px' } }, '申请后在游戏内执行绑定指令并输入上面的校验码。'));
    }

    function startTick() {
      if (tickTimer) clearInterval(tickTimer);
      tickTimer = setInterval(() => {
        const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
        const elLeft = qnidPanel.querySelector('#bind-left');
        if (elLeft) {
          elLeft.textContent = left > 0 ? `剩余有效期 ${countdown(left)}` : '校验码已过期，可重新申请。';
        }
        if (left <= 0) {
          // 倒计时归零：按钮复位可重发
          clearInterval(tickTimer); tickTimer = null;
          stopPoll(POLL_KEY);
          codeState = null;
          paintQnid();
        }
      }, 1000);
    }

    async function pollStatus() {
      try {
        const { data: r, error } = await withTimeout(sb().rpc('qnid_code_status'), 8000);
        if (error) return;
        if (!r) return;
        if (r.status === 'used') {
          stopPoll(POLL_KEY);
          if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
          codeState = null;
          await refreshBindings();
          paintQnid();
          toast('绑定成功');
        } else if (r.status === 'expired' || r.status === 'cancelled' || r.status === 'rejected') {
          stopPoll(POLL_KEY);
          if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
          codeState = null;
          paintQnid();
        }
      } catch (e) { /* 轮询失败静默 */ }
    }

    async function refreshBindings() {
      try {
        const { data: r } = await withTimeout(sb().rpc('qnid_my_bindings'), 10000);
        bindings = Array.isArray(r) ? r : (r && r.bindings) || [];
        paintList();
      } catch (e) { /* ignore */ }
    }

    /* ---------- QQ 绑定 ---------- */
    const qqPanel = h('div.card');

    function paintQq() {
      qqPanel.replaceChildren();
      qqPanel.appendChild(h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '6px' } }, 'QQ 绑定'));

      if (!data.qqOn) {
        qqPanel.appendChild(h('p.small', { style: { marginBottom: '10px' } },
          'QQ 绑定当前未开放。该功能依赖邮件服务，管理员开启后即可使用。'));
        qqPanel.appendChild(h('div.draft-tip', '开关关闭时不会发送任何邮件，也不会显示可用按钮。'));
        return;
      }

      const qq = data.qq || {};
      if (qq.bound) {
        qqPanel.appendChild(h('div.signup',
          h('span', `QQ ${qq.qq || ''}`),
          h('span.badge.badge-ok', '已绑定'),
          h('span.small', { style: { marginLeft: 'auto' } }, qq.bound_at ? absTime(qq.bound_at, false) : ''),
        ));
        const unbind = h('button.btn.btn-ghost.btn-sm', { type: 'button', style: { marginTop: '12px' } }, '解绑 QQ');
        unbind.addEventListener('click', async () => {
          const ok = await confirmDialog({ title: '解绑 QQ', message: '解绑后需要重新验证才能再次绑定。', okText: '解绑', danger: true });
          if (!ok) return;
          try {
            const { error } = await withTimeout(sb().rpc('qq_unbind_self'), 10000);
            if (error) throw error;
            data.qq = { bound: false, pending: false };
            paintQq();
            toast('已解绑 QQ');
          } catch (e) { toast(normalizeError(e), 'error'); }
        });
        qqPanel.appendChild(unbind);
        return;
      }

      qqPanel.appendChild(h('p.small', { style: { marginBottom: '12px' } },
        '填写 QQ 号后，验证码会发送到你的游戏邮箱；收到后填入下方确认。'));

      const qqInput = h('input.input', { placeholder: 'QQ 号', maxlength: '20', inputmode: 'numeric' });
      const send = h('button.btn.btn-primary.btn-sm', { type: 'button' }, '发送验证码');
      const codeInput = h('input.input', { placeholder: '邮箱收到的验证码', maxlength: '12' });
      const confirm = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '确认绑定');

      send.addEventListener('click', async () => {
        const v = qqInput.value.trim();
        if (!/^\d{5,12}$/.test(v)) { toast('请填写正确的 QQ 号', 'error'); return; }
        send.disabled = true;
        send.textContent = '发送中…';
        try {
          const { data: r, error } = await withTimeout(
            sb().rpc('qq_create_bind_code', { p_user: state.user.id, p_qq: v }), 12000,
          );
          if (error) throw error;
          if (!r || r.ok === false) throw new Error((r && r.error) || '发送失败');
          toast(`验证码已发送至 ${r.mail_to || '你的邮箱'}`);
          send.textContent = '已发送';
        } catch (e) {
          toast(normalizeError(e), 'error');
          send.disabled = false;
          send.textContent = '发送验证码';
        }
      });

      confirm.addEventListener('click', async () => {
        const v = codeInput.value.trim();
        if (!v) { toast('请输入验证码', 'error'); return; }
        confirm.disabled = true;
        try {
          const { data: r, error } = await withTimeout(sb().rpc('qq_confirm_bind', { p_code: v }), 12000);
          if (error) throw error;
          if (!r || r.ok === false) throw new Error((r && r.error) || '绑定失败');
          data.qq = { bound: true, qq: r.qq, mail_to: r.mail_to, bound_at: new Date().toISOString() };
          paintQq();
          toast('QQ 绑定成功');
        } catch (e) {
          toast(normalizeError(e), 'error');
          confirm.disabled = false;
        }
      });

      qqPanel.appendChild(h('div.stack', { style: { gap: '10px' } },
        h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } }, qqInput, send),
        h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } }, codeInput, confirm),
      ));
    }

    paintList();
    paintQnid();
    paintQq();

    // 进入时若已有 pending 校验码，恢复展示与轮询
    setTimeout(async () => {
      if (!data.qnidOn) return;
      try {
        const { data: r } = await withTimeout(sb().rpc('qnid_code_status'), 8000);
        if (r && r.status === 'pending' && r.code) {
          codeState = { code: r.code, game_username: r.game_username, expires_at: r.expires_at };
          deadline = r.expires_at ? new Date(r.expires_at).getTime() : Date.now() + 10 * 60 * 1000;
          paintQnid();
          startPoll(POLL_KEY, pollStatus, POLL_MS);
          startTick();
        }
      } catch (e) { /* ignore */ }
    }, 0);

    return h('div',
      h('div.wrap', { style: { paddingTop: '40px' } },
        h('div.row-between', { style: { marginBottom: '20px' } },
          h('div',
            h('h1', { style: { fontSize: '26px', fontWeight: 700, letterSpacing: '-.02em' } }, '账号绑定'),
            h('p.small', { style: { marginTop: '6px' } }, '绑定游戏账号后才能进入服务器并领取相关奖励。'),
          ),
          h('a.btn.btn-ghost.btn-sm', { href: '/profile', 'data-link': '' }, '个人中心'),
        ),
        data.degraded ? h('div.draft-tip', '绑定列表加载失败，部分内容可能不完整，可稍后刷新重试。') : null,
        h('div.grid-2', { style: { alignItems: 'start' } },
          h('div.stack',
            h('div.card',
              h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '12px' } }, '已绑定的游戏账号'),
              listBox,
            ),
            qqPanel,
          ),
          h('div.stack',
            qnidPanel,
            h('div.card',
              h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '10px' } }, '说明'),
              h('p.small', '校验码有效期 10 分钟，过期后需要重新申请。'),
              h('p.small', { style: { marginTop: '8px' } }, '绑定成功后本页会自动刷新，无需手动操作。'),
              h('p.small', { style: { marginTop: '8px' } }, 'QQ 绑定依赖邮件服务，管理员关闭时不会发送任何邮件。'),
            ),
          ),
        ),
      ),
      h('div', { style: { height: '48px' } }),
    );
  },

  dispose() {
    stopTimers();
  },
};
