/* 反诈专区：内容由后台 Markdown 配置，前台安全渲染 */

import { h, copyText, toast, renderMarkdown } from '../core/util.js?v=20261216r';
import { sb, withTimeout } from '../core/http.js?v=20261216r';

export const DEFAULT_ANTIFRAUD_MD = `> **本服务器为公益服务器，目前没有任何赞赏、赞助或支付入口。** 任何以 66qn 或本站管理员名义向你收款、诱导充值、要求转账的行为，都与官方无关。

## 官方永远不会做的事

- 索要账号密码、邮箱验证码、QQ 绑定码或游戏内验证口令。
- 以「账号异常」「资金冻结」「补缴保证金」为由要求转账或先付款。
- 在私聊里发送「登录验证」「补领福利」短链、二维码或安装包。
- 要求屏幕共享、远程控制设备，或下载所谓「安全控件」。
- 用个人收款码收取电力、会员、活动报名或捐赠款项。

只要出现上述任一情形，即可判定为诈骗，请直接停止对话并核验。

## 常见骗局

1. **仿冒官网钓鱼页**：使用与 66qnmc.top 相似的域名或子域名，仿制登录框诱导输入密码。核验方式：只从收藏的官网或官方公告入口进入，登录前核对地址栏完整域名。
2. **冒充管理员 / 客服**：私聊称账号异常、需要「二次验证」或「身份复核」。核验方式：官方不会通过私聊索要凭据，先到官网公告或官方 QQ 群核实。
3. **免费福利与皮肤**：以「免费皮肤」「限量电力」「输入账号即领」收集账号信息。核验方式：任何要求填密码、扫码、转发验证码的福利都按诈骗处理。
4. **代充与低价电力**：以折扣、代充名义要求先转账或提供账号密码。核验方式：只使用站内正式入口，不走私人收款。
5. **账号买卖 / 租号**：以押金、保证金、找回账号为由反复要钱。核验方式：不参与账号交易，交易纠纷也无官方保障。
6. **刷单返利与虚假中奖**：先给小额返利，再以「任务未完成」「手续费」诱导大额转账。核验方式：不垫付、不转账、不点击对方提供的付款链接。

## 三步核验

1. **看域名**：本站只使用 66qnmc.top 及其官方页面路径。多一个字符、多一级子域、短链跳转都要警惕。
2. **走官方入口**：从官网导航、公告或已收藏的地址进入，不点私聊、群内陌生人发的链接。
3. **找官方渠道核验**：遇到「管理员通知」，通过官网公告或官方 QQ 群反向核实，不用对方给的联系方式。

## 如果已经被骗

1. **立即止损**：修改本站账号密码与绑定邮箱密码，退出其他登录设备；关闭已泄露的授权。
2. **固定证据**：保存聊天记录、转账凭证、对方账号、网址与页面截图，不要删除对话。
3. **联系资金通道**：尽快联系支付平台或发卡银行，说明疑似被骗并请求止付、冻结或申诉。
4. **咨询与举报**：拨打 96110 全国反诈预警劝阻咨询专线；也可通过国家反诈中心 App 举报。
5. **报警**：涉及实际资金损失时拨打 110 或前往就近公安机关报案，并提交已固定的证据。

## 关于 96110

96110 是公安机关推出的全国统一反诈预警劝阻咨询专线，提供预警劝阻、疑似诈骗咨询与线索举报，属免费公益服务，不会要求转账或远程操作设备。

本页为防范提示，不构成法律意见；具体案件请以公安机关与支付机构的正式答复为准。
`;

function copyDomain() {
  const btn = h('button.btn.btn-ghost.btn-sm', { type: 'button' }, '复制官网域名');
  btn.addEventListener('click', async () => {
    const ok = await copyText('https://66qnmc.top');
    if (ok) {
      btn.textContent = '已复制';
      toast('官网域名已复制');
      setTimeout(() => { btn.textContent = '复制官网域名'; }, 1400);
    } else toast('复制失败，请手动选择', 'error');
  });
  return btn;
}

export default {
  title: () => '反诈专区',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      ...Array.from({ length: 4 }, () => h('div.sk', { style: { height: '96px', borderRadius: '16px' } })),
    );
  },

  async load() {
    let markdown = DEFAULT_ANTIFRAUD_MD;
    let updatedAt = '';
    try {
      const { data, error } = await withTimeout(
        sb().from('antifraud_content').select('markdown,updated_at').eq('id', 'main').maybeSingle(), 12000,
      );
      if (error) throw error;
      if (data && String(data.markdown || '').trim()) {
        markdown = data.markdown;
        updatedAt = data.updated_at || '';
      }
    } catch (e) {
      // 表未创建或网络异常时使用内置默认内容，不阻断页面
      markdown = DEFAULT_ANTIFRAUD_MD;
    }
    return { markdown, updatedAt };
  },

  render(el, data) {
    const markdown = (data && data.markdown) || DEFAULT_ANTIFRAUD_MD;
    const body = h('div.md-body.af-md');
    body.innerHTML = renderMarkdown(markdown); // 先转义再变换，禁止直接拼原始输入

    return h('div',
      h('div.wrap',
        h('div.page-head',
          h('h1', '反诈专区'),
          h('p', '账号安全与常见诈骗识别指南。记住一条底线：任何索要密码、验证码或要求转账的人，都不是官方。'),
        ),
        h('div.af-domain',
          h('div',
            h('span.small', '唯一官方站点'),
            h('code', 'https://66qnmc.top'),
          ),
          copyDomain(),
        ),
        h('p.small', { style: { marginTop: '12px' } },
          '本页内容支持标准 Markdown，可在后台「顶部横幅与开关 → 反诈专区内容」中修改。',
          data && data.updatedAt ? ` 最近更新：${data.updatedAt}` : '',
        ),
      ),
      h('div.wrap', h('div.card.af-md-card', body)),
      h('div', { style: { height: '40px' } }),
    );
  },
};
