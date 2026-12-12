/* 指令页 */

import { h } from '../core/util.js?v=20261212d';
import { sb, withTimeout, normalizeError } from '../core/http.js?v=20261212d';
import { copyButton, emptyBlock } from './common.js?v=20261212d';

export default {
  title: () => '指令',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      ...Array.from({ length: 6 }, () => h('div.sk', { style: { height: '72px', marginBottom: '10px', borderRadius: '16px' } })),
    );
  },

  async load() {
    const c = sb();
    const { data, error } = await withTimeout(
      c.from('server_commands').select('*').eq('enabled', true)
        .order('created_at', { ascending: false }).limit(200),
      12000,
    );
    if (error) throw new Error(normalizeError(error));
    return { list: data || [] };
  },

  render(el, data) {
    const list = data.list;

    return h('div',
      h('div.wrap',
        h('div.page-head',
          h('h1', '服务器指令'),
          h('p', '本站支持的扩展指令，点击右侧按钮可直接复制。'),
        ),
      ),
      h('div.wrap', { style: { paddingBottom: '48px' } },
        list.length
          ? h('div.list', ...list.map((cmd) => h('div.item',
            h('div.item-main',
              h('div.item-title',
                h('code.mono', { style: { fontSize: '14px' } }, cmd.command),
                h('span.badge', cmd.permission || '玩家'),
              ),
              cmd.description ? h('div.item-desc', cmd.description) : null,
            ),
            h('div.item-actions', copyButton(cmd.command, '复制指令')),
          )))
          : h('div.card', emptyBlock('暂无指令', '管理员还没有配置服务器指令。')),
      ),
    );
  },
};
