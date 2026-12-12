/* 404 */

import { h } from '../core/util.js?v=20261212f';

export default {
  title: () => '页面不存在',
  skeleton: () => h('div'),
  load: () => ({}),
  render() {
    return h('div.wrap.sec',
      h('div.empty', { style: { paddingTop: '80px' } },
        h('div.ei', { style: { fontSize: '20px', fontWeight: 700 } }, '404'),
        h('h3', '页面不存在'),
        h('p', '地址可能已变更，或者这个页面已经被下线。'),
        h('a.btn.btn-primary', { href: '/', 'data-link': '' }, '返回首页'),
      ),
    );
  },
};
