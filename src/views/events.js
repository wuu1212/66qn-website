/* 活动：列表 + 详情报名 */

import { h, relTime, absTime, toast, num } from '../core/util.js?v=20261212c';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261212c';
import { state, requireLogin } from '../core/store.js?v=20261212c';
import { ensureAgreed } from '../core/agreement.js?v=20261212c';
import { compressImage, ImageError } from '../core/image.js?v=20261212c';
import { cacheDropPrefix } from '../core/cache.js?v=20261212c';
import { emptyBlock } from './common.js?v=20261212c';

async function fetchAuthors(ids) {
  const uniq = [...new Set(ids)].filter(Boolean);
  if (!uniq.length) return {};
  const { data } = await withTimeout(
    sb().from('profiles').select('id,username,avatar_url').in('id', uniq), 10000,
  );
  const map = {};
  (data || []).forEach((p) => { map[p.id] = p; });
  return map;
}

/* ---------------- 列表 ---------------- */
export const list = {
  title: () => '活动',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      h('div.grid-2', ...Array.from({ length: 4 }, () => h('div.sk.sk-card'))),
    );
  },

  async load() {
    const { data, error } = await withTimeout(
      sb().from('events').select('*').eq('enabled', true)
        .order('created_at', { ascending: false }).limit(100),
      12000,
    );
    if (error) throw new Error(normalizeError(error));
    const events = data || [];

    let counts = {};
    if (events.length) {
      const { data: rows } = await withTimeout(
        sb().from('event_signups').select('event_id').in('event_id', events.map((e) => e.id)),
        10000,
      );
      (rows || []).forEach((r) => { counts[r.event_id] = (counts[r.event_id] || 0) + 1; });
    }
    return { events, counts };
  },

  render(el, data) {
    const { events, counts } = data;

    return h('div',
      h('div.wrap', h('div.page-head', h('h1', '活动'), h('p', '服务器活动与报名入口。'))),
      h('div.wrap', { style: { paddingBottom: '48px' } },
        events.length
          ? h('div.grid-2', ...events.map((e) => h('a.card.card-hover.event-card', {
            href: `/events/${e.id}`, 'data-link': '',
          },
          h('div.row-between',
            h('h3', { style: { fontSize: '17px', fontWeight: 600 } }, e.name),
            h('span.badge.badge-brand', `${counts[e.id] || 0} 人报名`),
          ),
          h('div.ec-time',
            h('span', '开始 ', absTime(e.starts_at) || '待定'),
            h('span', '·'),
            h('span', '结束 ', absTime(e.ends_at) || '待定'),
          ),
          h('p.item-desc', e.description || ''),
          h('div.row', { style: { marginTop: 'auto' } },
            e.signup_enabled
              ? h('span.badge.badge-ok', '报名中')
              : h('span.badge', '未开放报名'),
            h('span.small', { style: { marginLeft: 'auto' } }, relTime(e.created_at)),
          ),
          )))
          : h('div.card', emptyBlock('暂无活动', '管理员还没有发布活动。')),
      ),
    );
  },
};

/* ---------------- 详情 ---------------- */
export const detail = {
  title: (data) => (data && data.event ? data.event.name : '活动'),

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title', { style: { width: '48%', height: '34px' } }),
      h('div.sk', { style: { height: '180px', borderRadius: '16px', marginBottom: '20px' } }),
      ...Array.from({ length: 3 }, () => h('div.sk.sk-row')),
    );
  },

  async load(ctx) {
    const id = ctx.params.id;
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { event: null };

    const { data: event, error } = await withTimeout(
      sb().from('events').select('*').eq('id', id).maybeSingle(), 12000,
    );
    if (error && error.code !== 'PGRST116') throw new Error(normalizeError(error));
    if (!event || !event.enabled) return { event: null };

    const { data: signups } = await withTimeout(
      sb().from('event_signups').select('id,user_id,text_content,image_url,created_at')
        .eq('event_id', id).order('created_at', { ascending: true }).limit(500),
      12000,
    );

    const authors = await fetchAuthors((signups || []).map((s) => s.user_id));
    return { event, signups: signups || [], authors };
  },

  render(el, data, ctx) {
    if (!data.event) {
      return h('div.wrap.sec', h('div.card', emptyBlock('活动不存在或已下线', '这个活动可能已被删除。',
        h('a.btn.btn-primary', { href: '/events', 'data-link': '' }, '返回活动列表'))));
    }

    const { event, authors } = data;
    let signups = data.signups.slice();
    const mine = () => signups.find((s) => s.user_id === (state.user && state.user.id));

    const listBox = h('div.signup-list');
    const panel = h('div.card');

    function paintList() {
      listBox.replaceChildren();
      if (!signups.length) {
        listBox.appendChild(h('p.small', '还没有人报名，来当第一个。'));
        return;
      }
      for (const s of signups) {
        const u = authors[s.user_id] || { username: '玩家' };
        const isMe = state.user && s.user_id === state.user.id;
        listBox.appendChild(h('div.signup' + (isMe ? '.me' : ''),
          h('span.avatar', { style: { width: '26px', height: '26px', fontSize: '11px' } },
            String(u.username || '玩').slice(0, 1).toUpperCase()),
          h('span', u.username || '玩家'),
          isMe ? h('span.badge.badge-brand', '我') : null,
          h('span.small', { style: { marginLeft: 'auto' } }, relTime(s.created_at)),
        ));
      }
    }

    function paintPanel() {
      panel.replaceChildren();
      const already = mine();

      if (already) {
        panel.appendChild(h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '10px' } }, '我的报名'));
        panel.appendChild(h('div.signup.me',
          h('span.badge.badge-brand', '我'),
          h('span', already.text_content || '（无留言）'),
        ));
        if (already.image_url) {
          const img = h('img.preview-img', { src: already.image_url, alt: '报名图片', loading: 'lazy', style: { marginTop: '12px' } });
          panel.appendChild(img);
        }
        panel.appendChild(h('p.small', { style: { marginTop: '12px' } }, '已报名成功，无需重复提交。'));
        return;
      }

      if (!event.signup_enabled) {
        panel.appendChild(h('h3', { style: { fontSize: '15px', fontWeight: 600 } }, '报名未开放'));
        panel.appendChild(h('p.small', { style: { marginTop: '8px' } }, '当前活动未开启报名。'));
        return;
      }

      const ta = h('textarea.textarea', {
        placeholder: '留言（至少 2 个字）',
        maxlength: '500',
        'aria-label': '报名留言',
      });
      const counter = h('span.small', '0/500');
      ta.addEventListener('input', () => { counter.textContent = `${ta.value.length}/500`; });

      const preview = h('div');
      let blob = null;

      const file = h('input', {
        type: 'file', accept: 'image/*', style: { display: 'none' },
      });

      const pickBtn = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '选择图片（可选）');
      const clearBtn = h('button.btn.btn-ghost.btn-sm', { type: 'button', style: { display: 'none' } }, '清除图片');

      pickBtn.addEventListener('click', () => file.click());
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        pickBtn.disabled = true;
        pickBtn.textContent = '压缩中…';
        try {
          const out = await compressImage(f, 100);
          blob = out.blob;
          preview.replaceChildren(h('img.preview-img', { src: out.dataUrl, alt: '预览' }),
            h('div.small', { style: { marginTop: '6px' } }, `约 ${Math.round(out.size / 1024)} KB`));
          clearBtn.style.display = '';
        } catch (e) {
          toast(e instanceof ImageError ? e.message : '读取图片失败', 'error');
          file.value = '';
        } finally {
          pickBtn.disabled = false;
          pickBtn.textContent = '选择图片（可选）';
        }
      });

      clearBtn.addEventListener('click', () => {
        blob = null;
        file.value = '';
        preview.replaceChildren();
        clearBtn.style.display = 'none';
      });

      const submit = h('button.btn.btn-primary', { type: 'button' }, '提交报名');
      submit.addEventListener('click', async () => {
        if (!requireLogin(ctx.navigate, `/events/${event.id}`)) return;

        const text = ta.value.trim();
        if (text.length < 2) {
          toast('留言至少 2 个字', 'error');
          ta.focus();
          return;
        }

        const ok = await ensureAgreed();
        if (!ok) { toast('需先同意协议才能报名', 'error'); return; }

        submit.disabled = true;
        submit.textContent = '提交中…';
        try {
          let imageUrl = null;
          if (blob) {
            const path = `event/${state.user.id}-${Date.now()}.jpg`;
            const { error: upErr } = await sb().storage.from('uploads')
              .upload(path, blob, { upsert: false, contentType: blob.type || 'image/jpeg' });
            if (upErr) throw new Error(normalizeError(upErr));
            imageUrl = sb().storage.from('uploads').getPublicUrl(path).data.publicUrl;
          }

          const { error } = await sb().from('event_signups').insert({
            event_id: event.id,
            user_id: state.user.id,
            text_content: text,
            image_url: imageUrl,
          });
          if (error) throw new Error(normalizeError(error));

          cacheDropPrefix('events');
          const u = state.profile || { username: state.user.email || '我' };
          signups.push({
            id: 'local', user_id: state.user.id, text_content: text,
            image_url: imageUrl, created_at: new Date().toISOString(),
          });
          authors[state.user.id] = { username: u.username || '我' };
          paintList();
          paintPanel();
          toast('报名成功');
        } catch (e) {
          toast(normalizeError(e), 'error');
          submit.disabled = false;
          submit.textContent = '提交报名';
        }
      });

      panel.appendChild(h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '12px' } }, '报名'));
      panel.appendChild(h('div.field', ta, counter));
      panel.appendChild(h('div.row', { style: { marginTop: '12px', gap: '8px' } }, pickBtn, clearBtn, file));
      panel.appendChild(preview);
      panel.appendChild(h('div', { style: { marginTop: '16px' } }, submit));
      panel.appendChild(h('p.small', { style: { marginTop: '10px' } }, '需登录、同意协议，留言不少于 2 个字；图片可选，提交前会自动压缩。'));
    }

    paintList();
    paintPanel();

    return h('div',
      h('div.wrap.wrap-narrow',
        h('div.page-head',
          h('div.row', { style: { gap: '8px', marginBottom: '10px' } },
            event.signup_enabled ? h('span.badge.badge-ok', '报名中') : h('span.badge', '未开放报名'),
            h('span.badge', `${signups.length} 人报名`),
          ),
          h('h1', event.name),
          h('p', event.description || ''),
          h('div.hero-meta',
            h('span', '开始：', absTime(event.starts_at) || '待定'),
            h('span', '结束：', absTime(event.ends_at) || '待定'),
          ),
        ),
        h('div.stack',
          panel,
          h('div.card',
            h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '12px' } }, '报名者'),
            listBox,
          ),
        ),
        h('div', { style: { marginTop: '20px' } },
          h('a.btn.btn-ghost.btn-sm', { href: '/events', 'data-link': '' }, '← 返回活动列表'),
        ),
      ),
      h('div', { style: { height: '48px' } }),
    );
  },
};
