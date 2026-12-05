// 结局：成绩单、称号、顾问点评（本地版）。不是只有规模最大才算赢。
import { SEG_IDS, CATEGORIES, START_CASH, TIERS, DAYS_TOTAL } from './data.js';
import { netWorth, totalDebt, avgRep, inventoryValue, assetResale } from './game.js';
import { CHARACTERS } from './customers.js';

const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);

export function buildEnding(state) {
  const H = state.history;
  const nw = netWorth(state);
  const totalRevenue = Math.round(sum(H, (h) => h.revenue));
  const totalProfit = Math.round(sum(H, (h) => h.profit));
  const totalRent = Math.round(sum(H, (h) => h.rent));
  const totalCogs = Math.round(sum(H, (h) => h.cogs));
  const totalUnits = Math.round(sum(H, (h) => h.units));
  const days = H.length;
  const regulars = Math.round(SEG_IDS.reduce((a, g) => a + state.regulars[g], 0));
  const rep = Math.round(avgRep(state));
  const tierDays = { cheap: 0, std: 0, good: 0 };
  for (const h of H) tierDays[h.tier] = (tierDays[h.tier] || 0) + 1;
  const mainTier = Object.keys(tierDays).sort((a, b) => tierDays[b] - tierDays[a])[0];
  const avgPriceF = days ? sum(H, (h) => h.price / CATEGORIES[h.cat].refPrice) / days : 1;
  const reason = state.ended ? state.ended.reason : 'finish';
  const fans = Object.values(state.customers).filter((c) => c.fan).map((c) => CHARACTERS[c.id].name);
  const haters = Object.values(state.customers).filter((c) => c.hater).map((c) => CHARACTERS[c.id].name);
  const exits = state.world.rivals.filter((r) => !r.alive);
  const fines = state.offLedger.concat(...state.reports.map((r) => r.off || [])).filter((e) => e.k === 'fine').length + (state.stats.fines || 0);
  const f = {
    reason, days, nw, cash: Math.round(state.cash), debt: totalDebt(state), inventory: inventoryValue(state), assets: assetResale(state),
    totalRevenue, totalProfit, totalRent, totalCogs, totalUnits, regulars, rep, mainTier, avgPriceF,
    kind: state.kind, flagship: !!state.flags.flagship, franchise: state.franchise, waste: Math.round(state.stats.wasteTotal),
    hb: state.stats.hbTotal, kept: state.stats.promisesKept, broken: state.stats.promisesBroken, pivots: state.stats.pivots, moved: state.stats.moved,
    festivalWin: !!(state.flags.festival && state.flags.festival.win), fans, haters, exits: exits.map((r) => r.name),
    best: state.stats.bestDay, worst: state.stats.worstDay, spot: state.world.spots[state.spotId].name, cat: CATEGORIES[state.products[0].cat].name,
    district: state.world.districtName, seed: state.seed, ideas: state.ideas.used, capex: state.stats.capex, loans: state.stats.loans,
    quit: reason === 'quit',
  };

  // ---- 称号：按"最有故事"的优先级挑一个，再附带若干标签 ----
  const T = [];
  const add = (cond, pr, title, desc) => { if (cond) T.push({ pr, title, desc }); };
  add(reason === 'bankrupt' && f.flagship, 100, '装修行业杰出贡献者', '你为本市装修业、租赁业和表哥的利息收入做出了不可磨灭的贡献。');
  add(reason === 'bankrupt' && f.franchise && f.franchise.ranaway, 99, '加盟商的提款机', '8888 买来的不是品牌，是一堂课。学费含税。');
  add(reason === 'bankrupt', 90, '创业体验卡（已到期）', '账本的最后一页是红色的。但你现在至少知道保本线怎么算了。');
  add(reason !== 'bankrupt' && nw < 0, 92, '负资产经营学博士', `摊子还开着，但账上的每一块钱都姓“借”。撑满 ${days} 天的不是现金流，是胆量。`);
  add(f.flagship && nw < START_CASH, 95, '装修行业杰出贡献者', '格局是打开了，现金流没跟上。');
  add(f.franchise && f.franchise.ranaway && nw < START_CASH * 1.3, 85, '八千八百八十八元结业证', '总部跑得比你的外卖骑手还快。');
  add(f.quit && days <= 3, 89, '光速考编选手', `摊还没捂热，人先凉了。老妈在电话那头说：我就知道。回来吧，资料都给你买好了。`);
  add(f.quit && nw >= START_CASH * 0.7 && totalProfit < 500, 88, '及时止损大师', '承认这个盘不行，比硬撑需要更多勇气。沉没成本不是成本。');
  add(f.festivalWin && f.mainTier === 'good', 84, '良心商业鬼才', '用好料、赚到钱、还拿了金锅铲。短剧都不敢这么拍。');
  add(f.mainTier === 'good' && totalProfit >= 12000, 80, '良心商业鬼才', '事实证明"吃了不烧心"可以是一门生意——前提是你会算账。');
  add(f.mainTier === 'good' && totalProfit < 0, 78, '感动了街坊，饿瘦了自己', '用料是真良心，定价是真不会。良心也要过保本线。');
  add(f.mainTier === 'cheap' && fines >= 2, 82, '市场监管所年度 VIP', '小周说他闭着眼都能找到你的摊。');
  add(f.mainTier === 'cheap' && totalProfit >= 11000, 76, '科技与狠活代言人', '你证明了便宜料也能赚钱。你的客人证明了胃药也是刚需。');
  add(f.kind === 'stall' && totalProfit >= 17000, 79, '小摊现金流之王', '不租铺、不装修、不欠债。三轮车就是你的总部大楼。');
  add(f.kind === 'shop' && !f.flagship && totalProfit >= 11000, 77, '从三轮车到玻璃门', '有了门脸，也守住了利润。这一步，很多人走不稳。');
  add(f.exits.length >= 1 && avgPriceF < 0.9 && totalProfit > 5500, 75, '卷王终结者', `你比卷王更卷，而且活下来了。${f.exits[0]}表示不想说话。`);
  add(avgPriceF < 0.88 && totalUnits / Math.max(1, days) >= 150, 72, '薄利多销永动机', '一份只赚一点点，架不住一天卖这么多。');
  add(f.regulars >= 120, 74, '街坊食堂荣誉校长', `${f.regulars} 位熟客。你不在的那天，会有人问"老板怎么没来"。`);
  add(f.fans.includes('王姨') && f.regulars >= 50, 73, '广场舞队御用食堂', '王姨的业主群，就是你的营销部。');
  add(f.fans.includes('老张') && f.regulars >= 50, 73, '钢筋班指定食堂', '老张说了：这家管饱。');
  add(totalRent > Math.max(1, totalProfit) * 1.5 && totalProfit > 0, 70, '房东的优秀员工', `你给房东交了 ${totalRent}，自己落了 ${totalProfit}。刘姐想给你发个锦旗。`);
  add(f.waste > totalCogs * 0.18 && days >= 10, 69, '垃圾桶的衣食父母', `一共倒掉了价值 ${f.waste} 元的货。垃圾桶表示这个月吃得很好。`);
  add(f.broken >= 3, 71, '画饼艺术家', '说过的话像剩包子，隔夜就不认了。');
  add(f.kept >= 5 && f.broken === 0, 68, '一口唾沫一个钉', '答应的事全做到了。街上的人提起你，先说"靠谱"。');
  add(f.pivots >= 2, 66, '品类漂流瓶', '包子、奶茶、烧烤……你不是在创业，你是在逛美食城。');
  add(f.ideas >= 5 && totalProfit > 4000, 67, '点子王', '脑洞开得比摊位大，而且居然都算过账。');
  add(f.festivalWin, 65, '金锅铲得主', '锦旗挂在三轮车上，比任何招牌都亮。');
  add(totalProfit >= 8000, 50, '靠谱小老板', '没有奇迹，没有翻车。每天多赚一点，就是普通人最好的剧本。');
  add(totalProfit >= 0, 40, '勉强糊口艺术家', '没亏，就是赢。比上班自由，比上班累。');
  add(true, 10, '交了学费的人', '钱没赚到，但你现在看每家小店的眼神都不一样了。');
  T.sort((a, b) => b.pr - a.pr);
  const title = T[0];
  const tags = T.slice(1, 4).filter((t) => t.pr >= 60).map((t) => t.title);

  // ---- 评分（多维，不只看钱）----
  const sWealth = Math.max(0, Math.min(40, (nw - START_CASH * 0.5) / (START_CASH * 3.0) * 40));
  const sRep = Math.max(0, Math.min(20, (rep - 35) / 45 * 20));
  const sReg = Math.max(0, Math.min(20, f.regulars / 100 * 20));
  const sTrust = Math.max(0, Math.min(10, 5 + f.kept * 1.2 - f.broken * 2.5 - fines * 1.5));
  const sSurvive = reason === 'bankrupt' ? 0 : nw < 0 ? 3 : f.quit ? 6 : 10;
  const score = Math.round(sWealth + sRep + sReg + sTrust + sSurvive);
  const grade = score >= 85 ? 'S' : score >= 68 ? 'A' : score >= 50 ? 'B' : score >= 35 ? 'C' : 'D';

  const quote = advisorQuote(f, title);
  const highlights = pickHighlights(state.story);
  return { ...f, title: title.title, titleDesc: title.desc, tags, score, grade, parts: { 财富: Math.round(sWealth), 口碑: Math.round(sRep), 熟客: Math.round(sReg), 信誉: Math.round(sTrust), 生存: sSurvive }, quote, highlights, story: state.story.slice() };
}

function advisorQuote(f, title) {
  if (f.reason === 'bankrupt') return `${f.days} 天，从一万到负数。不丢人，丢人的是下次还不算保本线。`;
  if (f.quit && f.days <= 3) return `${f.days} 天？我直播间里泡面都比你坚持得久。不过也行——至少你亏的是试吃价。`;
  if (f.quit) return `能在第 ${f.days} 天喊停，比撑到第 28 天强。止损也是经营。`;
  if (f.nw < 0) return `撑是撑下来了，身家是负的 ${-f.nw}。你这不叫经营，叫给债主打工——先还钱，再谈梦想。`;
  if (f.flagship && f.nw < START_CASH) return '我说过：先把单摊做到保本线的 1.3 倍。你表哥说格局。现在你听谁的？';
  if (f.totalProfit >= 12000 && f.kind === 'stall') return `一辆三轮车，28 天净赚 ${f.totalProfit}。别急着开店——你现在的模型，比九成的店都健康。`;
  if (f.mainTier === 'good' && f.totalProfit >= 6000) return `用好料还能赚 ${f.totalProfit}，说明你不是靠感动自己在做生意。这才叫良心经营。`;
  if (f.mainTier === 'cheap' && f.hb > 30) return `${f.hb} 个烧心的客人。钱你是赚到了，这条街你也待到头了。`;
  if (f.totalProfit >= 6000) return `净赚 ${f.totalProfit}，熟客 ${f.regulars} 个。普通人创业，能做到这样就该给自己鼓掌。`;
  if (f.totalProfit >= 0) return `没亏。在这个行当，没亏就已经跑赢了一半的人。`;
  return `亏了 ${-f.totalProfit}。把账本留着，那是你花钱买的教材。`;
}

// 分享图上放得下的"名场面"：先挑最有戏的（翻车、爆单、拒绝诱惑、拿奖），连麦作业这类流水账靠后
const HL_ICONS = ['🌊', '📹', '🏆', '🤡', '🪦', '💥', '🔥', '🫠', '🎗️', '🙅', '⚔️', '🌟', '🤝', '🏅', '🧾', '❤️', '💔', '📉', '📦', '🧮', '🚚', '🪪'];
export function pickHighlights(story, n = 3) {
  const pool = story.filter((t) => t.day > 1 && t.icon !== '🎙️' && t.icon !== '📝');
  const rank = (t) => { const i = HL_ICONS.indexOf(t.icon); return i < 0 ? HL_ICONS.length : i; };
  const picked = pool.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).slice(0, n).sort((a, b) => a.i - b.i).map((x) => x.t);
  return picked;
}
