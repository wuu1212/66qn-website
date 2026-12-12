/* 游戏实录 */

import { h, relTime, toast, modal } from '../core/util.js?v=20261212f';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261212f';
import { state, requireLogin } from '../core/store.js?v=20261212f';
import { compressImage, ImageError, cachedImageUrl } from '../core/image.js?v=20261212f';
import { cacheGet, cacheSet, cacheDrop, TTL } from '../core/cache.js?v=20261212f';
import { emptyBlock } from './common.js?v=20261212f';

const CACHE_KEY = 'records:list';

async function loadRecords() {
  const { data, error } = await withTimeout(
    sb().from('game_records')
      .select('id,player_name,coordinates,image_url,status,created_at')
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .limit(120),
    12000,
  );
  if (error) throw new Error(normalizeError(error));
  return data || [];
}

function lightbox(url) {
  const box = h('div.lightbox', { onClick: (e) => { if (e.target === box) box.remove(); } },
    h('button.lb-x', { type: 'button', 'aria-label': '关闭', onClick: () => box.remove() }, '×'),
    h('img', { src: url, alt: '实录截图' }),
  );
  document.body.appendChild(box);
  const onKey = (e) => { if (e.key === 'Escape') { box.remove(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);
}

export default {
  title: () => '实录',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      h('div.rec-grid', ...Array.from({ length: 6 }, () => h('div.sk', { style: { aspectRatio: '16/9', borderRadius: '16px' } }))),
    );
  },

  async load() {
    const hit = cacheGet(CACHE_KEY);
    if (hit) return { records: hit, fromCache: true };

    const rows = await loadRecords();
    cacheSet(CACHE_KEY, rows, TTL);
    return { records: rows, fromCache: false };
  },

  render(el, data) {
    let records = data.records.slice();
    const grid = h('div.rec-grid');

    function paint() {
      grid.replaceChildren();
      if (!records.length) {
        grid.appendChild(h('div.card', { style: { gridColumn: '1/-1' } },
          emptyBlock('暂无实录', '还没有通过审核的实录。')));
        return;
      }
      for (const r of records) {
        const card = h('div.rec',
          h('img', {
            src: r.image_url, alt: `${r.player_name} 的截图`, loading: 'lazy',
            width: 480, height: 270,
          }),
          h('div.rec-meta',
            h('div.rec-name', r.player_name),
            h('div.rec-co', r.coordinates),
            h('div.small', { style: { marginTop: '4px' } }, relTime(r.created_at)),
          ),
        );
        const img = card.querySelector('img');
        img.addEventListener('click', () => lightbox(r.image_url));
        img.addEventListener('error', () => { img.style.opacity = '.35'; }, { once: true });
        // 本地缓存优先，减少重复流量
        cachedImageUrl(r.image_url).then((u) => { if (u && u !== r.image_url) img.src = u; }).catch(() => {});
        grid.appendChild(card);
      }
    }

    paint();

    /* ---- 提交表单 ---- */
    const nameInput = h('input.input', { placeholder: '游戏内玩家名', maxlength: '32' });
    const coordInput = h('input.input', { placeholder: '如 128, 64, -256', maxlength: '64' });
    const file = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    const pickBtn = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '选择截图');
    const preview = h('div');
    const sizeSel = h('select.select', { style: { width: '150px' } },
      h('option', { value: '100' }, '100 KB'),
      h('option', { value: '60' }, '60 KB'),
      h('option', { value: '30' }, '30 KB'),
      h('option', { value: '10' }, '10 KB'),
    );

    let blob = null;

    pickBtn.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      pickBtn.disabled = true;
      pickBtn.textContent = '压缩中…';
      try {
        const out = await compressImage(f, Number(sizeSel.value));
        blob = out.blob;
        preview.replaceChildren(
          h('img.preview-img', { src: out.dataUrl, alt: '预览' }),
          h('div.small', { style: { marginTop: '6px' } }, `约 ${Math.round(out.size / 1024)} KB`),
        );
      } catch (e) {
        toast(e instanceof ImageError ? e.message : '读取图片失败', 'error');
        file.value = '';
      } finally {
        pickBtn.disabled = false;
        pickBtn.textContent = '选择截图';
      }
    });

    const submit = h('button.btn.btn-primary', { type: 'button' }, '提交实录');
    submit.addEventListener('click', async () => {
      if (!requireLogin(null, '/records')) return;

      // 参数校验不通过时不得发起上传
      const player = nameInput.value.trim();
      const coords = coordInput.value.trim();
      if (!player) { toast('请填写玩家名', 'error'); nameInput.focus(); return; }
      if (!coords) { toast('请填写坐标', 'error'); coordInput.focus(); return; }
      if (!blob) { toast('请选择截图', 'error'); return; }

      submit.disabled = true;
      submit.textContent = '提交中…';
      try {
        const path = `record/${state.user.id}-${Date.now()}.jpg`;
        const { error: upErr } = await sb().storage.from('uploads')
          .upload(path, blob, { upsert: false, contentType: blob.type || 'image/jpeg' });
        if (upErr) throw new Error(normalizeError(upErr));
        const url = sb().storage.from('uploads').getPublicUrl(path).data.publicUrl;

        const { error } = await sb().from('game_records').insert({
          user_id: state.user.id,
          player_name: player,
          coordinates: coords,
          image_url: url,
          status: 'pending',
        });
        if (error) throw new Error(normalizeError(error));

        cacheDrop(CACHE_KEY);   // 提交后必须失效，避免刚通过的记录看不到
        modal({
          title: '已提交，等待管理员审核',
          body: h('p', '审核通过后会在实录列表展示。'),
          actions: [{ label: '知道了', kind: 'btn-primary' }],
        });
        nameInput.value = '';
        coordInput.value = '';
        file.value = '';
        blob = null;
        preview.replaceChildren();
      } catch (e) {
        toast(normalizeError(e), 'error');
      } finally {
        submit.disabled = false;
        submit.textContent = '提交实录';
      }
    });

    return h('div',
      h('div.wrap', h('div.page-head', h('h1', '实录'), h('p', '审核通过的玩家截图。'))),
      h('div.wrap',
        h('div.card', { style: { marginBottom: '24px' } },
          h('h3', { style: { fontSize: '15px', fontWeight: 600, marginBottom: '14px' } }, '提交实录'),
          h('div.form-grid',
            h('div.field', h('label', '玩家名'), nameInput),
            h('div.field', h('label', '坐标'), coordInput),
            h('div.field.full',
              h('label', '截图'),
              h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
                pickBtn, sizeSel, file,
              ),
              preview,
              h('span.hint', '截图必填，提交后进入待审核状态。'),
            ),
          ),
          h('div', { style: { marginTop: '16px' } }, submit),
        ),
      ),
      h('div.wrap', { style: { paddingBottom: '48px' } }, grid),
    );
  },
};
