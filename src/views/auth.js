/* 认证：登录 / 注册 / 申请 / 验证 / 找回 / 设置新密码 */

import { h, toast, modal, countdown } from '../core/util.js?v=20261218b';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261218b';
import { state, loadProfile, loadSite, flag, siteText } from '../core/store.js?v=20261218b';
import { ensureAgreed } from '../core/agreement.js?v=20261218b';
import { formField, setFieldError, clearErrors, loadingButton } from './common.js?v=20261218b';

const authBox = (title, sub, ...children) => h('div.auth',
  h('aside.auth-side',
    h('div',
      h('h2', '把生存玩成一件长期的事'),
      h('p', '创新探索、稳定存档、真实社群。登录后可以签到领电力、报名活动、提交实录。'),
    ),
    h('div.as-foot', '66qn · 创新探索'),
  ),
  h('main.auth-main',
    h('div.auth-box',
      h('h1', title),
      sub ? h('p.sub', sub) : null,
      ...children,
    ),
  ),
);

const GH_ICON = () => h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': 'true' },
  h('path', { d: 'M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38v-1.34c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.23 1.88.87 2.34.67.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.01.08-2.11 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.91.08 2.11.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8z' }));

/* ---------------- 登录 ---------------- */
export const login = {
  title: () => '登录',
  skeleton: () => h('div.auth', h('div.auth-side'), h('main.auth-main', h('div.auth-box', h('div.sk.sk-title'), h('div.sk', { style: { height: '180px' } })))),
  async load() { await loadSite(); return {}; },

  render(el, data, ctx) {
    const otpOn = flag('otp_login_enabled', false);
    let mode = 'password';

    const tabs = h('div.tabs', { role: 'tablist' });
    const body = h('div');

    if (otpOn) {
      const mk = (key, label) => {
        const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(mode === key) }, label);
        b.addEventListener('click', () => {
          mode = key;
          tabs.querySelectorAll('button').forEach((x) => x.setAttribute('aria-selected', 'false'));
          b.setAttribute('aria-selected', 'true');
          paint();
        });
        return b;
      };
      tabs.append(mk('password', '密码登录'), mk('otp', '邮箱验证码'));
    }

    async function finishLogin() {
      // 协议检查放在登录成功之后
      if (!(await ensureAgreed())) return;
      const next = ctx.query.next || '/';
      ctx.navigate(next.startsWith('/') ? next : '/');
    }

    function paint() {
      body.replaceChildren();
      clearErrors(body);

      if (mode === 'password') {
        const u = h('input.input', { autocomplete: 'username', placeholder: '用户名', maxlength: '20' });
        const p = h('input.input', { type: 'password', autocomplete: 'current-password', placeholder: '密码' });
        const btn = h('button.btn.btn-primary.btn-block', { type: 'button' }, '登录');

        const submit = async () => {
          clearErrors(body);
          if (!u.value.trim()) { setFieldError(u, '请输入用户名'); u.focus(); return; }
          if (!p.value) { setFieldError(p, '请输入密码'); p.focus(); return; }

          loadingButton(btn, true);
          try {
            // 先由用户名查邮箱，再登录
            const { data: row, error } = await withTimeout(
              sb().from('profiles').select('id,email,status').eq('username', u.value.trim()).maybeSingle(),
              12000,
            );
            if (error && error.code !== 'PGRST116') throw error;
            if (!row || !row.email) throw new Error('用户名或密码错误');

            const { error: signErr } = await sb().auth.signInWithPassword({ email: row.email, password: p.value });
            if (signErr) {
              if (/banned|disabled/i.test(String(signErr.message))) throw new Error('账号已被封禁，请联系管理员');
              throw new Error('用户名或密码错误');
            }

            await loadProfile(row.id);
            if (state.profile && state.profile.status === 'banned') {
              await sb().auth.signOut();
              throw new Error('账号已被封禁，请联系管理员');
            }
            toast('登录成功');
            await finishLogin();
          } catch (e) {
            toast(e.message === '用户名或密码错误' ? e.message : normalizeError(e), 'error');
          } finally {
            loadingButton(btn, false);
          }
        };

        btn.addEventListener('click', submit);
        [u, p].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));

        body.append(
          formField('用户名', u),
          formField('密码', p),
          h('div', { style: { marginTop: '6px' } }, btn),
        );
      } else {
        const email = h('input.input', { type: 'email', autocomplete: 'email', placeholder: 'you@example.com' });
        const btn = h('button.btn.btn-primary.btn-block', { type: 'button' }, '发送登录验证码');

        btn.addEventListener('click', async () => {
          clearErrors(body);
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) { setFieldError(email, '请输入有效邮箱'); return; }
          loadingButton(btn, true);
          try {
            const { error } = await sb().auth.signInWithOtp({
              email: email.value.trim(),
              options: { shouldCreateUser: false },   // 不得自动创建新用户
            });
            if (error) throw error;
            sessionStorage.setItem('qn_pending_email', email.value.trim());
            sessionStorage.setItem('qn_otp_mode', 'login');
            toast('验证码已发送，请查收邮箱');
            ctx.navigate(`/verify?email=${encodeURIComponent(email.value.trim())}`);
          } catch (e) {
            toast(normalizeError(e), 'error');
          } finally { loadingButton(btn, false); }
        });

        body.append(
          formField('邮箱', email, '仅支持已注册邮箱，验证码登录不会创建新账号。'),
          h('div', { style: { marginTop: '6px' } }, btn),
        );
      }

      const gh = h('button.btn.btn-ghost.btn-block', { type: 'button' }, GH_ICON(), ' 使用 GitHub 登录');
      gh.addEventListener('click', async () => {
        try {
          const { error } = await sb().auth.signInWithOAuth({
            provider: 'github',
            options: { redirectTo: location.origin + '/' },
          });
          if (error) throw error;
        } catch (e) { toast(normalizeError(e), 'error'); }
      });

      body.append(h('div.divider', '或'), gh);
    }

    paint();

    return authBox('登录', '登录后可使用电力、报名与实录功能。',
      otpOn ? tabs : null,
      body,
      h('div.auth-foot',
        '还没有账号？', h('a', { href: '/register', 'data-link': '' }, '注册'),
        ' · ', h('a', { href: '/apply', 'data-link': '' }, '申请账号'),
        ' · ', h('a', { href: '/reset', 'data-link': '' }, '找回密码'),
      ),
    );
  },
};

/* ---------------- 注册 ---------------- */
export const register = {
  title: () => '注册',
  skeleton: () => h('div.auth', h('div.auth-side'), h('main.auth-main', h('div.auth-box', h('div.sk.sk-title'), h('div.sk', { style: { height: '220px' } })))),
  async load() { await loadSite(); return {}; },

  render(el, data, ctx) {
    const username = h('input.input', { placeholder: '3–20 个字符', maxlength: '20', autocomplete: 'username' });
    const email = h('input.input', { type: 'email', placeholder: 'you@example.com', autocomplete: 'email' });
    const gameId = h('input.input', { placeholder: '游戏内 ID', maxlength: '32' });
    const reason = h('input.input', { placeholder: '不少于 5 个字', maxlength: '120' });
    const invite = h('input.input', { placeholder: '6 位数字，选填', maxlength: '6', inputmode: 'numeric' });
    const pwd = h('input.input', { type: 'password', placeholder: '不少于 6 位', autocomplete: 'new-password' });
    const btn = h('button.btn.btn-primary.btn-block', { type: 'button' }, '注册');

    btn.addEventListener('click', async () => {
      clearErrors(btn.closest('.auth-box'));
      const name = username.value.trim();
      if (name.length < 3 || name.length > 20) { setFieldError(username, '用户名需 3–20 个字符'); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) { setFieldError(email, '请输入有效邮箱'); return; }
      if (!gameId.value.trim()) { setFieldError(gameId, '请填写游戏 ID'); return; }
      if (reason.value.trim().length < 5) { setFieldError(reason, '注册原因不少于 5 个字'); return; }
      if (invite.value.trim() && !/^\d{6}$/.test(invite.value.trim())) { setFieldError(invite, '邀请码为 6 位数字'); return; }
      if (pwd.value.length < 6) { setFieldError(pwd, '密码不少于 6 位'); return; }

      loadingButton(btn, true);
      try {
        const { data: signData, error } = await sb().auth.signUp({
          email: email.value.trim(),
          password: pwd.value,
          options: {
            data: { username: name, game_id: gameId.value.trim(), register_reason: reason.value.trim() },
          },
        });
        if (error) throw error;

        // 已建会话：绑定邀请码并跳转电力页
        if (signData && signData.session) {
          await loadProfile(signData.user.id);
          if (invite.value.trim()) {
            const { error: bindErr } = await sb().rpc('bind_inviter', { p_code: invite.value.trim() });
            if (bindErr) {
              // 邀请码绑定失败不得静默吞掉
              modal({
                title: '邀请码绑定失败',
                body: h('p', normalizeError(bindErr)),
                actions: [{ label: '去电力页', kind: 'btn-primary', onClick: (close) => { close(); ctx.navigate('/power'); } }],
              });
              return;
            }
          }
          toast('注册成功');
          ctx.navigate('/power');
          return;
        }

        // 需邮箱验证
        sessionStorage.setItem('qn_pending_email', email.value.trim());
        sessionStorage.setItem('qn_otp_mode', 'signup');
        if (invite.value.trim()) sessionStorage.setItem('qn_pending_invite', invite.value.trim());
        ctx.navigate(`/verify?email=${encodeURIComponent(email.value.trim())}`);
      } catch (e) {
        toast(normalizeError(e), 'error');
      } finally { loadingButton(btn, false); }
    });

    return authBox('注册', '注册后即可签到领电力、报名活动。',
      h('div.form-grid',
        h('div.field', h('label', '用户名'), username),
        h('div.field', h('label', '邮箱'), email),
        h('div.field', h('label', '游戏 ID'), gameId),
        h('div.field', h('label', '邀请码'), invite),
        h('div.field.full', h('label', '注册原因'), reason),
        h('div.field.full', h('label', '密码'), pwd),
      ),
      h('div', { style: { marginTop: '16px' } }, btn),
      h('div.auth-foot', '已有账号？', h('a', { href: '/login', 'data-link': '' }, '登录'),
        ' · ', h('a', { href: '/apply', 'data-link': '' }, '改为申请账号')),
    );
  },
};

/* ---------------- 申请账号 ---------------- */
export const apply = {
  title: () => '申请账号',
  skeleton: () => h('div.auth', h('div.auth-side'), h('main.auth-main', h('div.auth-box', h('div.sk.sk-title'), h('div.sk', { style: { height: '260px' } })))),
  load: () => ({}),

  render(el, data, ctx) {
    const nickname = h('input.input', { placeholder: '3–20 个字符', maxlength: '20' });
    const contact = h('input.input', { placeholder: 'QQ 号或群昵称', maxlength: '40' });
    const question = h('input.input', { placeholder: '如：我最喜欢的方块', maxlength: '60' });
    const answer = h('input.input', { placeholder: '保密答案', maxlength: '60' });
    const pwd = h('input.input', { type: 'password', placeholder: '不少于 6 位' });
    const pwd2 = h('input.input', { type: 'password', placeholder: '再次输入密码' });
    const btn = h('button.btn.btn-primary.btn-block', { type: 'button' }, '提交申请');

    btn.addEventListener('click', async () => {
      const box = btn.closest('.auth-box');
      clearErrors(box);
      const nick = nickname.value.trim();
      if (nick.length < 3 || nick.length > 20) { setFieldError(nickname, '昵称需 3–20 个字符'); return; }
      if (!contact.value.trim()) { setFieldError(contact, '请填写联系方式'); return; }
      if (contact.value.includes('@')) { setFieldError(contact, '联系方式不能是邮箱，请填写 QQ 号或群昵称'); return; }
      if (!question.value.trim()) { setFieldError(question, '请填写保密问题'); return; }
      if (!answer.value.trim()) { setFieldError(answer, '请填写保密答案'); return; }
      if (pwd.value.length < 6) { setFieldError(pwd, '密码不少于 6 位'); return; }
      if (pwd.value !== pwd2.value) { setFieldError(pwd2, '两次输入的密码不一致'); return; }

      loadingButton(btn, true);
      try {
        const { error } = await sb().rpc('apply_account', {
          p_nickname: nick,
          p_contact: contact.value.trim(),
          p_password: pwd.value,
          p_question: question.value.trim(),
          p_answer: answer.value.trim(),
        });
        if (error) throw error;

        modal({
          title: '申请已提交',
          body: h('p', '请等待管理员审核。审核通过后，可用昵称与密码登录。'),
          actions: [{ label: '返回首页', kind: 'btn-primary', onClick: (close) => { close(); ctx.navigate('/'); } }],
        });
        box.querySelectorAll('input').forEach((i) => { i.value = ''; });
      } catch (e) {
        toast(normalizeError(e), 'error');
      } finally { loadingButton(btn, false); }
    });

    return authBox('申请账号', '没有邮箱也能玩：填写申请，管理员审核后为你建号。',
      h('div.form-grid',
        h('div.field', h('label', '昵称'), nickname),
        h('div.field', h('label', '联系方式'), contact),
        h('div.field', h('label', '保密问题'), question),
        h('div.field', h('label', '保密答案'), answer),
        h('div.field', h('label', '密码'), pwd),
        h('div.field', h('label', '确认密码'), pwd2),
      ),
      h('p.small', { style: { marginTop: '10px' } }, '联系方式请填 QQ 号或群昵称，不能包含 @。'),
      h('div', { style: { marginTop: '16px' } }, btn),
      h('div.auth-foot', '已有账号？', h('a', { href: '/login', 'data-link': '' }, '登录')),
    );
  },
};

/* ---------------- 邮箱验证 ---------------- */
export const verify = {
  title: () => '验证邮箱',
  skeleton: () => h('div.auth', h('div.auth-side'), h('main.auth-main', h('div.auth-box', h('div.sk.sk-title'), h('div.sk', { style: { height: '160px' } })))),
  load: (ctx) => ({ email: ctx.query.email || sessionStorage.getItem('qn_pending_email') || '' }),

  render(el, data, ctx) {
    const email = data.email;
    if (!email) {
      return authBox('验证邮箱', '没有待验证的邮箱。',
        h('a.btn.btn-primary.btn-block', { href: '/login', 'data-link': '' }, '返回登录'));
    }

    /* 验证码位数由 GoTrue 的 GOTRUE_MAILER_OTP_LENGTH 决定，本站服务端为 8 位；
     * 前端按 6–8 位兼容，避免换服务器配置后又被写死成错误位数 */
    const code = h('input.input', {
      placeholder: '验证码（6–8 位数字）', maxlength: '8', inputmode: 'numeric',
      autocomplete: 'one-time-code',
      style: { letterSpacing: '.3em', textAlign: 'center', fontSize: '18px' },
    });
    code.addEventListener('input', () => {
      const digits = code.value.replace(/\D+/g, '').slice(0, 8);
      if (digits !== code.value) code.value = digits;
    });

    /* 登录验证码走 type=email，注册验证码走 type=signup，两者不可混用 */
    const mode = sessionStorage.getItem('qn_otp_mode') === 'login' ? 'login' : 'signup';
    const okBtn = h('button.btn.btn-primary.btn-block', { type: 'button' }, '验证');
    const resend = h('button.btn.btn-ghost.btn-block', { type: 'button' }, '重新发送验证码');
    const change = h('button.btn.btn-ghost.btn-block', { type: 'button' }, '修改邮箱');

    let timer = null;
    let left = 0;

    function tick() {
      if (left <= 0) {
        clearInterval(timer); timer = null;
        resend.disabled = false;
        resend.textContent = '重新发送验证码';
        return;
      }
      left -= 1;
      resend.disabled = true;
      resend.textContent = `重新发送（${countdown(left)}）`;
    }

    resend.addEventListener('click', async () => {
      left = 60; tick();
      timer = setInterval(tick, 1000);
      try {
        /* 登录验证码没有单独的 resend 通道，重新触发一次 signInWithOtp；
         * 注册验证码走 signup 重发 */
        const { error } = mode === 'login'
          ? await sb().auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
          : await sb().auth.resend({ type: 'signup', email });
        if (error) throw error;
        toast('验证码已重新发送');
      } catch (e) { toast(normalizeError(e), 'error'); }
    });

    change.addEventListener('click', () => {
      if (mode === 'login') { ctx.navigate('/login'); return; }
      sessionStorage.setItem('qn_register_draft', JSON.stringify({ email }));
      ctx.navigate('/register');
    });

    okBtn.addEventListener('click', async () => {
      const token = code.value.trim();
      if (!/^\d{6,8}$/.test(token)) { setFieldError(code, '请输入 6–8 位数字验证码'); return; }
      loadingButton(okBtn, true);
      try {
        const { data: v, error } = await sb().auth.verifyOtp({
          email, token, type: mode === 'login' ? 'email' : 'signup',
        });
        if (error) throw error;
        if (v && v.user) await loadProfile(v.user.id);

        const invite = sessionStorage.getItem('qn_pending_invite');
        if (invite) {
          const { error: bindErr } = await sb().rpc('bind_inviter', { p_code: invite });
          sessionStorage.removeItem('qn_pending_invite');
          if (bindErr) toast(`邀请码绑定失败：${normalizeError(bindErr)}`, 'error');
        }
        sessionStorage.removeItem('qn_pending_email');
        sessionStorage.removeItem('qn_otp_mode');
        toast(mode === 'login' ? '登录成功' : '邮箱验证成功');
        ctx.navigate(mode === 'login' ? '/' : '/power');
      } catch (e) {
        toast(normalizeError(e), 'error');
      } finally { loadingButton(okBtn, false); }
    });

    return authBox('验证邮箱', `验证码已发送至 ${email}`,
      formField('验证码', code),
      h('div', { style: { marginTop: '8px' } }, okBtn),
      h('div.stack', { style: { marginTop: '12px', gap: '8px' } }, resend, change),
      h('div.auth-foot', h('a', { href: '/login', 'data-link': '' }, '返回登录')),
    );
  },
};

/* ---------------- 找回密码 ---------------- */
export const reset = {
  title: () => '找回密码',
  skeleton: () => h('div.auth', h('div.auth-side'), h('main.auth-main', h('div.auth-box', h('div.sk.sk-title')))),
  async load() { await loadSite(); return {}; },

  render(el, data, ctx) {
    const on = flag('email_reset_enabled', false);
    const t = siteText();

    if (!on) {
      return authBox('找回密码', '邮件自助重置当前未开放。',
        h('div.card', { style: { background: 'var(--surface-2)', boxShadow: 'none' } },
          h('p', { style: { fontSize: '14px', color: 'var(--text)' } },
            '请加入 QQ 群联系管理员人工处理，并准备好你的用户名与注册信息以便核对。'),
        ),
        h('div.stack', { style: { marginTop: '16px', gap: '10px' } },
          h('a.btn.btn-primary.btn-block', { href: t.qq, target: '_blank', rel: 'noopener noreferrer' }, '加入 QQ 群'),
          h('a.btn.btn-ghost.btn-block', { href: '/login', 'data-link': '' }, '返回登录'),
        ),
      );
    }

    const email = h('input.input', { type: 'email', placeholder: '注册邮箱' });
    const btn = h('button.btn.btn-primary.btn-block', { type: 'button' }, '发送重置邮件');

    btn.addEventListener('click', async () => {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) { setFieldError(email, '请输入有效邮箱'); return; }
      loadingButton(btn, true);
      try {
        const { error } = await sb().auth.resetPasswordForEmail(email.value.trim(), {
          redirectTo: location.origin + '/setpwd',
        });
        if (error) throw error;
        toast('重置邮件已发送，请查收');
      } catch (e) { toast(normalizeError(e), 'error'); } finally { loadingButton(btn, false); }
    });

    return authBox('找回密码', '输入注册邮箱，我们会发送重置链接。',
      formField('邮箱', email),
      h('div', { style: { marginTop: '8px' } }, btn),
      h('div.auth-foot', h('a', { href: '/login', 'data-link': '' }, '返回登录')),
    );
  },
};

/* ---------------- 设置新密码 ---------------- */
export const setpwd = {
  title: () => '设置新密码',
  skeleton: () => h('div.auth', h('div.auth-side'), h('main.auth-main', h('div.auth-box', h('div.sk.sk-title')))),
  load: () => ({}),

  render(el, data, ctx) {
    const p1 = h('input.input', { type: 'password', placeholder: '新密码（不少于 6 位）', autocomplete: 'new-password' });
    const p2 = h('input.input', { type: 'password', placeholder: '再次输入新密码', autocomplete: 'new-password' });
    const btn = h('button.btn.btn-primary.btn-block', { type: 'button' }, '设置新密码');

    btn.addEventListener('click', async () => {
      if (p1.value.length < 6) { setFieldError(p1, '密码不少于 6 位'); return; }
      if (p1.value !== p2.value) { setFieldError(p2, '两次输入的密码不一致'); return; }

      loadingButton(btn, true);
      try {
        const { error } = await sb().auth.updateUser({ password: p1.value });
        if (error) throw error;

        const newPwd = p1.value;
        modal({
          title: '密码已更新',
          body: h('div',
            h('p', '请立即保存下面的新密码，关闭后无法再次查看。'),
            h('div.invite-box', { style: { marginTop: '10px' } }, h('span.code', newPwd)),
          ),
          actions: [{
            label: '我已保存，退出登录',
            kind: 'btn-primary',
            onClick: async (close) => {
              close();
              try { await sb().auth.signOut(); } catch (e) { /* ignore */ }
              state.user = null; state.profile = null; state.isAdmin = false;
              ctx.navigate('/login');
            },
          }],
        });
      } catch (e) {
        toast(normalizeError(e), 'error');
      } finally { loadingButton(btn, false); }
    });

    return authBox('设置新密码', '设置成功后需要使用新密码重新登录。',
      formField('新密码', p1),
      formField('确认新密码', p2),
      h('div', { style: { marginTop: '8px' } }, btn),
    );
  },
};
