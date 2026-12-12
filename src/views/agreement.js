/* 协议页 */

import { h } from '../core/util.js?v=20261212e';
import { loadSite } from '../core/store.js?v=20261212e';
import { agreementContent } from '../core/agreement.js?v=20261212e';

export default {
  title: () => '服务协议',

  skeleton() {
    return h('div.wrap.wrap-narrow.sec',
      h('div.sk.sk-title', { style: { width: '58%' } }),
      ...Array.from({ length: 8 }, (_, i) => h('div.sk.sk-line', { style: { width: i % 4 === 3 ? '66%' : '100%' } })),
    );
  },

  async load() {
    await loadSite();
    return { content: agreementContent() };
  },

  render(el, data) {
    const { title, text } = data.content;
    return h('div.wrap.wrap-narrow',
      h('div.page-head', h('h1', title)),
      h('div.card',
        h('div', { style: { whiteSpace: 'pre-wrap', color: 'var(--text)', fontSize: '14px', lineHeight: '1.9' } }, text),
      ),
      h('p.small', { style: { margin: '20px 0 48px' } },
        '你继续使用本网站即代表你同意免责协议。'),
    );
  },
};
