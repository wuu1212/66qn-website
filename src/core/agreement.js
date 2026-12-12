/* 协议：内容读取与统一校验 */

import { h, modal } from './util.js?v=20261212d';
import { state, loadSite, agreed, agree } from './store.js?v=20261212d';

const DEFAULT_TITLE = '服务协议与免责声明';

const DEFAULT_TEXT = [
  '## 一、服务说明',
  '本站为 Minecraft 服务器 66qn 的官方网站，提供服务器信息、客户端下载、活动报名与账号服务。本站按现状提供服务，不对可用性作出承诺。',
  '## 二、账号与行为',
  '你应妥善保管账号信息，并对账号下的一切行为负责。禁止利用本站发布违法、侵权、攻击性内容，禁止尝试破坏服务或越权访问。',
  '## 三、内容与知识产权',
  '你发布的内容由你自行负责。本站提供的启动器、模组等资源均为第三方作品，版权归其作者所有，本站仅作推荐与说明。',
  '## 四、免责',
  '因网络、设备、第三方服务等原因造成的服务中断或数据损失，本站不承担赔偿责任。你继续使用本网站即代表你同意本协议。',
].join('\n\n');

export function agreementContent() {
  const s = state.site || {};
  return {
    title: s.agreement_title || DEFAULT_TITLE,
    text: s.agreement_text || DEFAULT_TEXT,
    required: s.agreement_required !== false,
  };
}

/* 统一校验：未同意则弹协议并阻断，绝不静默失败 */
export async function ensureAgreed() {
  if (agreed()) return true;
  if (state.site === null) { try { await loadSite(); } catch (e) { /* 用默认文案 */ } }

  const { title, text } = agreementContent();

  return new Promise((resolve) => {
    let settled = false;
    const body = h('div',
      h('p.small', '继续操作前，请先阅读并同意以下条款。'),
      h('div', {
        style: {
          maxHeight: '42vh', overflow: 'auto', padding: '14px', marginTop: '12px',
          background: 'var(--surface-2)', borderRadius: '12px', fontSize: '13px',
          lineHeight: '1.8', whiteSpace: 'pre-wrap', color: 'var(--text)',
        },
      }, text),
    );

    modal({
      title,
      body,
      wide: true,
      actions: [
        { label: '暂不同意', kind: 'btn-ghost', onClick: (close) => { settled = true; close(); resolve(false); } },
        {
          label: '同意并继续',
          kind: 'btn-primary',
          onClick: async (close) => {
            settled = true;
            await agree();
            close();
            resolve(true);
          },
        },
      ],
      onClose: () => { if (!settled) resolve(false); },
    });
  });
}
