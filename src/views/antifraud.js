/* 反诈专区：官方边界、常见骗局、核验步骤与遇骗处置 */

import { h, copyText, toast } from '../core/util.js?v=20261213d';

const NEVERS = [
  '索要账号密码、邮箱验证码、QQ 绑定码或游戏内验证口令。',
  '以「账号异常」「资金冻结」「补缴保证金」为由要求转账或先付款。',
  '在私聊里发送「登录验证」「补领福利」短链、二维码或安装包。',
  '要求屏幕共享、远程控制设备，或下载所谓「安全控件」。',
  '用个人收款码收取电力、会员、活动报名或捐赠款项。',
];

const SCAMS = [
  ['仿冒官网钓鱼页', '使用与 66qnmc.top 相似的域名或子域名，仿制登录框诱导输入密码。', '只从收藏的官网或官方公告入口进入，登录前核对地址栏完整域名。'],
  ['冒充管理员 / 客服', '私聊称账号异常、需要「二次验证」或「身份复核」。', '官方不会通过私聊索要凭据；先到官网公告或官方群核实。'],
  ['免费福利与皮肤', '以「免费皮肤」「限量电力」「输入账号即领」收集账号信息。', '任何要求填密码、扫码、转发验证码的福利都按诈骗处理。'],
  ['代充与低价电力', '以折扣、代充名义要求先转账或提供账号密码。', '只使用站内正式入口，不走私人收款。'],
  ['账号买卖 / 租号', '以押金、保证金、找回账号为由反复要钱。', '不参与账号交易，交易纠纷也无官方保障。'],
  ['刷单返利与虚假中奖', '先给小额返利，再以「任务未完成」「手续费」诱导大额转账。', '不垫付、不转账、不点击对方提供的付款链接。'],
];

const CHECKS = [
  ['看域名', '本站只使用 66qnmc.top 及其官方页面路径。多一个字符、多一级子域、短链跳转都要警惕。'],
  ['走官方入口', '从官网导航、公告或已收藏的地址进入，不点私聊、群内陌生人发的链接。'],
  ['找官方渠道核验', '遇到「管理员通知」，通过官网公告或官方 QQ 群反向核实，不用对方给的联系方式。'],
];

const ACTIONS = [
  ['01', '立即止损', '修改本站账号密码与绑定邮箱密码，退出其他登录设备；关闭已泄露的授权。'],
  ['02', '固定证据', '保存聊天记录、转账凭证、对方账号、网址与页面截图，不要删除对话。'],
  ['03', '联系资金通道', '尽快联系支付平台或发卡银行，说明疑似被骗并请求止付、冻结或申诉。'],
  ['04', '咨询与举报', '拨打 96110 全国反诈预警劝阻咨询专线；也可通过国家反诈中心 App 举报。'],
  ['05', '报警', '涉及实际资金损失时拨打 110 或前往就近公安机关报案，并提交已固定的证据。'],
];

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

function block(title, desc, ...body) {
  return h('section.sec.af-sec',
    h('div.wrap',
      h('div.sec-head', h('h2', title), h('p', desc)),
      ...body,
    ),
  );
}

export default {
  title: () => '反诈专区',

  skeleton() {
    return h('div.wrap.sec',
      h('div.sk.sk-title'),
      ...Array.from({ length: 4 }, () => h('div.sk', { style: { height: '96px', borderRadius: '16px' } })),
    );
  },

  load() { return {}; },

  render() {
    const never = h('div.af-alert',
      h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } },
        h('span.badge.badge-danger', '重要'),
        h('h3', '官方永远不会做的事'),
      ),
      h('ul.af-list', ...NEVERS.map((t) => h('li', t))),
      h('p.small', '只要出现上述任一情形，即可判定为诈骗，请直接停止对话并核验。'),
    );

    const scamGrid = h('div.grid-3.af-grid',
      ...SCAMS.map(([title, desc, tip], i) => h('div.card.card-hover.af-card',
        h('div.af-num', String(i + 1).padStart(2, '0')),
        h('h3', title),
        h('p', desc),
        h('p.af-tip', '怎么防：', tip),
      )),
    );

    const checkGrid = h('div.grid-3.af-grid',
      ...CHECKS.map(([title, desc], i) => h('div.card.af-card.af-step',
        h('div.af-num', String(i + 1).padStart(2, '0')),
        h('h3', title),
        h('p', desc),
      )),
    );

    const actions = h('div.af-actions',
      ...ACTIONS.map(([n, title, desc]) => h('div.af-action',
        h('span.af-action-num', n),
        h('div', h('h3', title), h('p', desc)),
      )),
    );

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
      ),
      h('div.wrap', never),
      block('常见骗局', '围绕游戏账号、电力与福利最常见的六类手法。', scamGrid),
      block('三步核验', '遇到任何「官方通知」，先按这三步走完再决定。', checkGrid),
      block('如果已经被骗', '按时间顺序处理，越早止损越有利。', actions),
      h('div.wrap',
        h('div.card.af-foot',
          h('h3', '关于 96110'),
          h('p', '96110 是公安机关推出的全国统一反诈预警劝阻咨询专线，提供预警劝阻、疑似诈骗咨询与线索举报，属免费公益服务，不会要求转账或远程操作设备。'),
          h('p.small', '本页为防范提示，不构成法律意见；具体案件请以公安机关与支付机构的正式答复为准。'),
        ),
      ),
      h('div', { style: { height: '40px' } }),
    );
  },
};
