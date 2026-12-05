// 里程碑：给 28 天的中段一点"下一个小目标"的盼头。全部由当天的真实数字触发，每个只发一次。
// 返回当天新达成的 [{id, icon, title, text}]，并记进故事线。
import { START_CASH, SEG_IDS } from './data.js';
import { netWorth, story } from './game.js';

const M = [
  { id: 'first', icon: '🧾', title: '开张了', test: (s, r) => r.units >= 1, text: (s, r) => `第一份卖出去了。你盯着"收款 ${r.products[0].price} 元"看了三秒。` },
  { id: 'breakeven', icon: '⚖️', title: '过了保本线', test: (s, r, x) => r.profit > 0 && s.history.length >= 1, text: () => '今天第一次没给房东和煤气公司白干。' },
  { id: 'units100', icon: '💯', title: '百份俱乐部', test: (s, r) => r.units >= 100, text: (s, r) => `一天卖了 ${r.units} 份。你的手腕说它想请假。` },
  { id: 'profit500', icon: '💰', title: '日入五百', test: (s, r) => r.profit >= 500, text: () => '按这个数算月薪，你已经不敢算了，怕飘。' },
  { id: 'profit1000', icon: '🤑', title: '日入过千', test: (s, r) => r.profit >= 1000, text: () => '老妈开始在亲戚群里"不经意"地提起你。' },
  { id: 'profit2000', icon: '🚀', title: '日入两千', test: (s, r) => r.profit >= 2000, text: () => '表哥发来微信："弟，哥有个项目……"' },
  { id: 'reg10', icon: '🙋', title: '有人认得你了', test: (s, r, x) => x.regs >= 10, text: () => '十位熟客。有人隔着马路就开始喊"老样子"。' },
  { id: 'reg50', icon: '🫂', title: '半条街的食堂', test: (s, r, x) => x.regs >= 50, text: () => '五十位熟客。你请一天假，会有人在群里问你是不是出事了。' },
  { id: 'reg120', icon: '🏘️', title: '这条街离不开你', test: (s, r, x) => x.regs >= 120, text: () => '一百二十位熟客。刘姐涨租的时候都要先掂量掂量。' },
  { id: 'payback', icon: '🔁', title: '本钱回来了', test: (s, r, x) => x.cum >= x.capex && x.capex > 0 && s.history.length >= 3, text: (s, r, x) => `累计净利 ${Math.round(x.cum)}，已经盖过买设备花的 ${Math.round(x.capex)}。从今天起赚的才叫赚。` },
  { id: 'nw15', icon: '📈', title: '身家一万五', test: (s, r, x) => x.nw >= START_CASH * 1.5, text: () => '比出发时多了一半。那张考编资料的快递，你还没拆。' },
  { id: 'nw20', icon: '🏆', title: '一万变两万', test: (s, r, x) => x.nw >= START_CASH * 2, text: () => '身家翻倍。盘哥说这不叫运气，这叫你终于会算账了。' },
  { id: 'nw30', icon: '👑', title: '三万身家', test: (s, r, x) => x.nw >= START_CASH * 3, text: () => '三轮车还是那辆三轮车，但推车的人不一样了。' },
  { id: 'clean7', icon: '🫀', title: '一周零烧心', test: (s, r, x) => x.cleanDays >= 7 && x.unitsWeek >= 200, text: () => '连续七天没有一个客人烧心。这四个字，你现在敢写在招牌上了。' },
  { id: 'soldout3', icon: '🈳', title: '饥饿营销大师', test: (s, r, x) => x.soldoutDays >= 3, text: () => '第三次卖断货。有人说你是故意的，你倒希望自己有那个脑子。' },
  { id: 'rain', icon: '🌧️', title: '风雨无阻', test: (s, r) => (r.weather === 'rain' || r.weather === 'storm') && r.profit > 0, text: () => '下着雨还赚到了钱。躲雨的人顺手买的那一份，最香。' },
];

export function checkMilestones(state, report) {
  if (!state.milestones) state.milestones = {};
  const H = state.history;
  const last7 = H.slice(-7);
  const x = {
    regs: SEG_IDS.reduce((a, g) => a + state.regulars[g], 0),
    cum: H.reduce((a, h) => a + h.profit, 0),
    capex: state.stats.capex || 0,
    nw: netWorth(state),
    cleanDays: (() => { let n = 0; for (let i = H.length - 1; i >= 0 && H[i].hb === 0 && H[i].units > 0; i--) n++; return n; })(),
    unitsWeek: last7.reduce((a, h) => a + h.units, 0),
    soldoutDays: state.stats.soldoutDays || 0,
  };
  const out = [];
  for (const m of M) {
    if (state.milestones[m.id]) continue;
    let ok = false;
    try { ok = !!m.test(state, report, x); } catch (e) { ok = false; }
    if (!ok) continue;
    state.milestones[m.id] = report.day;
    const item = { id: m.id, icon: m.icon, title: m.title, text: m.text(state, report, x) };
    out.push(item);
    if (m.id !== 'first') story(state, m.icon, `${m.title}：${item.text}`);
  }
  // 一天最多亮两个，剩下的留到以后（撤销记录，改天再触发）
  for (const extra of out.slice(2)) { delete state.milestones[extra.id]; const k = state.story.findIndex((t) => t.day === report.day && t.icon === extra.icon && t.text.startsWith(extra.title)); if (k >= 0) state.story.splice(k, 1); }
  return out.slice(0, 2);
}
