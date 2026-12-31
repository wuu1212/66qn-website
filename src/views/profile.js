/* 个人中心 */

import { h, avatar, absTime, toast, modal, confirmDialog, initial, debounce } from '../core/util.js?v=20261231a';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261231a';
import { state, loadProfile, requireLogin } from '../core/store.js?v=20261231a';
import { formField, setFieldError, clearErrors, loadingButton, emptyBlock } from './common.js?v=20261231a';
import { playtimeCard } from './playtime.js?v=20261231a';

async function fetchProfile(id) {
  const { data, error } = await withTimeout(
    sb().from('profiles')
      .select('id,username,avatar_url,bio,game_id,role,status,is_developer,developer_since,created_at')
      .eq('id', id).maybeSingle(),
    12000,
  );
  if (error && error.code !== 'PGRST116') throw new Error(normalizeError(error));
  return data || null;
}

export default {
  title: (data) => (data && data.profile ? data.profile.username : '个人中心'),

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title', { style: { width: '34%' } }),
      h('div.sk', { style: { height: '140px', borderRadius: '16px' } }),
    );
  },

  async load(ctx) {
    if (!state.user) return { needLogin: true };
    const id = ctx.params.id || state.user.id;
    const isSelf = id === state.user.id;
    const profile = await fetchProfile(id);
    if (!profile) return { notFound: true };

    let summary = null;
    if (isSelf) {
      // 仅本人访问时才加载绑定摘要，减少无谓请求
      try {
        const { data } = await sb().rpc('qnid_my_bindings');
        summary = Array.isArray(data) ? data : (data && data.bindings) || [];
      } catch (e) { summary = []; }
    }
    let playtime = null;
    try {
      const { data: pt, error: ptErr } = await withTimeout(
        sb().rpc('profile_playtime', { p_user: id, p_days: 371 }), 12000,
      );
      if (!ptErr && pt && pt.ok !== false) playtime = pt;
    } catch (e) { playtime = null; }
    return { profile, isSelf, summary, playtime };
  },

  render(el, data, ctx) {
    if (data.needLogin) {
      return h('div.wrap.sec', h('div.card', emptyBlock('需要登录', '登录后查看个人中心。',
        h('a.btn.btn-primary', { href: '/login?next=/profile', 'data-link': '' }, '去登录'))));
    }
    if (data.notFound) {
      return h('div.wrap.sec', h('div.card', emptyBlock('用户不存在', '这个账号可能已被删除。')));
    }

    const { profile, isSelf, summary, playtime } = data;
    let headAv = avatar(profile, 84);
    const roleBadge = profile.role === 'admin' ? h('span.badge.badge-brand', '管理员') : h('span.badge', '成员');
    const devBadge = profile.is_developer
      ? h('span.dev-badge', { title: profile.developer_since ? `升级于 ${absTime(profile.developer_since, false)}` : '开发者账号' },
        h('span.dev-badge-icon', '</>'), '开发者')
      : null;

    const head = h('div.profile-head',
      headAv,
      h('div.pi',
        h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
          h('h1', profile.username),
          roleBadge,
          devBadge,
          profile.status === 'banned' ? h('span.badge.badge-danger', '已封禁') : null,
        ),
        h('p', { style: { marginTop: '8px', color: 'var(--text)' } }, profile.bio || '这个人很懒，什么都没写。'),
        h('div.pm',
          h('span', '游戏 ID：', profile.game_id || '未填写'),
          h('span', '注册于 ', absTime(profile.created_at, false)),
        ),
      ),
    );

    const children = [h('div.wrap', h('div.page-head', head))];

    if (playtime) {
      children.push(h('div.wrap', { style: { paddingBottom: '20px' } }, playtimeCard(playtime)));
    }

    if (isSelf) {
      /* ---- 编辑资料 ---- */
      const bio = h('textarea.textarea', { maxlength: '200' }, profile.bio || '');
      const gid = h('input.input', { maxlength: '32', value: profile.game_id || '' });

      /* 头像：仅支持网页图片链接（http/https），不提供本地上传 */
      const avUrl = h('input.input', {
        type: 'url', maxlength: '500', inputmode: 'url', autocomplete: 'off',
        placeholder: 'https://example.com/avatar.png',
        value: profile.avatar_url || '',
      });
      const avPreview = h('div.avatar', { style: { width: '48px', height: '48px', fontSize: '18px', flex: 'none' } });
      const avHint = h('span.hint', '仅支持 http/https 图片直链（建议正方形，256px 以上）；留空则显示用户名首字母。');
      const avRow = h('div.avatar-set',
        avPreview,
        h('div', { style: { minWidth: 0, flex: '1' } },
          formField('头像链接', avUrl),
          avHint,
        ),
      );

      function renderAvPreview() {
        const v = avUrl.value.trim();
        avPreview.replaceChildren();
        if (!v) { avPreview.textContent = initial(profile.username); return; }
        const img = h('img', { src: v, alt: '头像预览', referrerpolicy: 'no-referrer' });
        img.addEventListener('error', () => {
          avPreview.replaceChildren(document.createTextNode(initial(profile.username)));
          avHint.textContent = '该链接无法加载为图片，请确认是可直接访问的图片地址。';
        }, { once: true });
        avPreview.appendChild(img);
      }
      renderAvPreview();
      avUrl.addEventListener('input', debounce(renderAvPreview, 400));

      const save = h('button.btn.btn-primary', { type: 'button' }, '保存资料');

      save.addEventListener('click', async () => {
        clearErrors(avRow);
        const url = avUrl.value.trim();
        if (url) {
          if (!/^https?:\/\/[^\s]+$/i.test(url)) {
            setFieldError(avUrl, '请填写以 http:// 或 https:// 开头的图片链接');
            return;
          }
          if (url.length > 500) { setFieldError(avUrl, '链接过长，请控制在 500 字符以内'); return; }
        }

        loadingButton(save, true);
        try {
          const { error } = await sb().from('profiles')
            .update({ bio: bio.value.trim(), game_id: gid.value.trim(), avatar_url: url || null })
            .eq('id', state.user.id);
          if (error) throw error;
          profile.bio = bio.value.trim();
          profile.game_id = gid.value.trim();
          profile.avatar_url = url || null;
          // 顶部大头像即时刷新，导航栏头像随 profile 事件重绘
          const fresh = avatar(profile, 84);
          if (headAv.isConnected) headAv.replaceWith(fresh);
          headAv = fresh;
          await loadProfile(state.user.id);
          toast('资料已更新');
        } catch (e) { toast(normalizeError(e), 'error'); } finally { loadingButton(save, false); }
      });

      children.push(h('div.wrap', { style: { paddingBottom: '20px' } },
        h('div.grid-2', { style: { alignItems: 'start' } },
          h('div.card',
            h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '14px' } }, '编辑资料'),
            avRow,
            h('div', { style: { height: '14px' } }),
            formField('简介', bio, '最多 200 字'),
            h('div', { style: { height: '12px' } }),
            formField('游戏 ID', gid),
            h('div', { style: { marginTop: '14px' } }, save),
          ),
          h('div.stack',
            h('div.card',
              h('div.row-between', { style: { marginBottom: '10px' } },
                h('h3', { style: { fontSize: '15px', fontWeight: 600 } }, '我的绑定'),
                h('a.btn.btn-ghost.btn-sm', { href: '/bind', 'data-link': '' }, '管理'),
              ),
              summary && summary.length
                ? h('div.signup-list', ...summary.slice(0, 4).map((b) => h('div.signup',
                  h('span', b.game_username),
                  b.premium ? h('span.badge.badge-brand', '正版') : h('span.badge', '离线'),
                )))
                : h('p.small', '还没有绑定游戏账号。'),
            ),
            h('div.card',
              h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '12px' } }, '账号安全'),
              h('div.stack', { style: { gap: '10px' } },
                h('button.btn.btn-ghost.btn-sm', { type: 'button', onClick: () => changeEmail() }, '修改邮箱'),
                h('button.btn.btn-ghost.btn-sm', { type: 'button', onClick: () => changePassword() }, '修改密码'),
              ),
            ),
            h('div.card',
              h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '12px' } }, '第三方身份'),
              identitiesBox(),
            ),
          ),
        ),
      ));
    } else {
      children.push(h('div.wrap', { style: { paddingBottom: '40px' } },
        h('p.small', '仅展示公开资料。')));
    }

    /* ---- 修改邮箱：需当前密码二次确认 ---- */
    function changeEmail() {
      const pwd = h('input.input', { type: 'password', placeholder: '当前密码' });
      const mail = h('input.input', { type: 'email', placeholder: '新邮箱' });
      const btn = h('button.btn.btn-primary', { type: 'button' }, '确认修改');
      const box = h('div', formField('当前密码', pwd), h('div', { style: { height: '10px' } }), formField('新邮箱', mail));

      const m = modal({
        title: '修改邮箱',
        body: box,
        actions: [{ label: '取消', kind: 'btn-ghost' }],
      });
      btn.addEventListener('click', async () => {
        clearErrors(box);
        if (!pwd.value) { setFieldError(pwd, '请输入当前密码'); return; }
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail.value.trim())) { setFieldError(mail, '请输入有效邮箱'); return; }
        loadingButton(btn, true);
        try {
          const email = state.profile && state.profile.email;
          if (!email) throw new Error('当前账号没有邮箱，请联系管理员');
          const { error: authErr } = await sb().auth.signInWithPassword({ email, password: pwd.value });
          if (authErr) throw new Error('当前密码不正确');
          const { error } = await sb().auth.updateUser({ email: mail.value.trim() });
          if (error) throw error;
          m.close();
          toast('修改请求已提交，请按邮箱提示完成验证');
        } catch (e) {
          toast(normalizeError(e), 'error');
        } finally { loadingButton(btn, false); }
      });
      m.box.querySelector('.modal-actions')?.appendChild(btn);
    }

    /* ---- 修改密码：需当前密码二次确认 ---- */
    function changePassword() {
      const pwd = h('input.input', { type: 'password', placeholder: '当前密码' });
      const np = h('input.input', { type: 'password', placeholder: '新密码（不少于 6 位）' });
      const np2 = h('input.input', { type: 'password', placeholder: '再次输入新密码' });
      const btn = h('button.btn.btn-primary', { type: 'button' }, '确认修改');
      const box = h('div',
        formField('当前密码', pwd),
        h('div', { style: { height: '10px' } }),
        formField('新密码', np),
        h('div', { style: { height: '10px' } }),
        formField('确认新密码', np2),
      );

      const m = modal({
        title: '修改密码',
        body: box,
        actions: [{ label: '取消', kind: 'btn-ghost' }],
      });
      btn.addEventListener('click', async () => {
        clearErrors(box);
        if (!pwd.value) { setFieldError(pwd, '请输入当前密码'); return; }
        if (np.value.length < 6) { setFieldError(np, '密码不少于 6 位'); return; }
        if (np.value !== np2.value) { setFieldError(np2, '两次输入不一致'); return; }

        loadingButton(btn, true);
        try {
          const email = state.profile && state.profile.email;
          if (!email) throw new Error('当前账号没有邮箱，请联系管理员');
          const { error: authErr } = await sb().auth.signInWithPassword({ email, password: pwd.value });
          if (authErr) throw new Error('当前密码不正确');
          const { error } = await sb().auth.updateUser({ password: np.value });
          if (error) throw error;
          m.close();
          toast('密码已更新');
        } catch (e) {
          toast(normalizeError(e), 'error');
        } finally { loadingButton(btn, false); }
      });
      m.box.querySelector('.modal-actions')?.appendChild(btn);
    }

    /* ---- 第三方身份 ---- */
    function identitiesBox() {
      const wrap = h('div.stack', { style: { gap: '10px' } });
      const identities = (state.user && state.user.identities) || [];
      const hasGithub = identities.some((i) => i.provider === 'github');

      wrap.appendChild(h('div.row',
        h('span', 'GitHub'),
        hasGithub ? h('span.badge.badge-ok', '已关联') : h('span.badge', '未关联'),
      ));

      if (hasGithub) {
        const unbind = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '解绑 GitHub');
        unbind.addEventListener('click', async () => {
          if (identities.length <= 1) {
            toast('至少保留一种登录方式，无法解绑', 'error');
            return;
          }
          const ok = await confirmDialog({ title: '解绑 GitHub', message: '解绑后将无法用 GitHub 登录，确定继续？', okText: '解绑', danger: true });
          if (!ok) return;
          try {
            const { error } = await sb().auth.unlinkIdentity(identities.find((i) => i.provider === 'github'));
            if (error) throw error;
            toast('已解绑');
            ctx.navigate(`/profile/${state.user.id}`);
          } catch (e) { toast(normalizeError(e), 'error'); }
        });
        wrap.appendChild(unbind);
      } else {
        const bind = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '绑定 GitHub');
        bind.addEventListener('click', async () => {
          try {
            const { error } = await sb().auth.linkIdentity({ provider: 'github', options: { redirectTo: location.origin + '/profile' } });
            if (error) throw error;
          } catch (e) { toast(normalizeError(e), 'error'); }
        });
        wrap.appendChild(bind);
      }
      return wrap;
    }

    return h('div', ...children, h('div', { style: { height: '48px' } }));
  },
};
