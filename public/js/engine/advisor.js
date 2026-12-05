// 经营诊断直播间：原创顾问"盘哥"。所有数字都从真实账本算出，台词只引用这里给出的 facts。
// 流程：报数 → 转一圈（考你认不认识自己的客人）→ 指问题 → 保本表 → 结论（关/改/稳）→ 留作业（下次验收）。
import { rngFor, clamp } from './rng.js';
import { SEGMENTS, SEG_IDS, CATEGORIES, TIERS, START_CASH } from './data.js';
import { netWorth, totalDebt, avgRep, story, shopQuote } from './game.js';
import { unitCostOf, collectFx, fixedCostsToday } from './sim.js';
import { rivalsAt } from './rivals.js';

export const ADVISOR = { id: 'pan', name: '盘哥', title: '《盘哥盘店》主播', emoji: '🧮', color: '#e8590c', voice: '语速快、爱打比方、算账狂魔。先要数字再讲道理，损人但不伤人，结论必须落到能执行的动作。口头禅："先别讲故事，报数。""来，镜头转一圈。"' };

const avg = (arr, f) => (arr.length ? arr.reduce((a, x) => a + f(x), 0) / arr.length : 0);
const pct = (x) => Math.round(x * 100);
const r1 = (x) => Math.round(x * 10) / 10;

export function computeFacts(state) {
  const N = Math.min(5, state.history.length);
  const hs = state.history.slice(-N);
  const rs = state.reports.slice(-N);
  const spot = state.world.spots[state.spotId];
  const p = state.products[0];
  const fx = collectFx(state);
  const uc = unitCostOf(state, p, fx);
  const fc = fixedCostsToday(state, spot, fx);
  const revenue = avg(hs, (h) => h.revenue);
  const profit = avg(hs, (h) => h.profit);
  const units = avg(hs, (h) => h.units);
  const margin = p.price - uc;
  const rent = avg(hs, (h) => h.rent);
  const wage = avg(hs, (h) => h.wage);
  const purchases = avg(rs, (r) => r.cogs + r.wasteCost);
  const waste = avg(hs, (h) => h.waste);
  const be = margin > 0 ? Math.ceil(fc.total / margin) : 9999;
  // 客群构成
  const mix = {}; let served = 0, regServed = 0;
  for (const g of SEG_IDS) { mix[g] = avg(rs, (r) => r.segs[g].served); served += mix[g]; regServed += avg(rs, (r) => r.segs[g].regServed); }
  const mainSeg = SEG_IDS.slice().sort((a, b) => mix[b] - mix[a])[0];
  const passSeg = {}; for (const g of SEG_IDS) passSeg[g] = avg(rs, (r) => r.segs[g].pass);
  const crowdSeg = SEG_IDS.slice().sort((a, b) => passSeg[b] - passSeg[a])[0];
  const pass = avg(hs, (h) => h.pass);
  const C = CATEGORIES[p.cat];
  const first3 = state.history.slice(0, 3); const
    trend = state.history.length >= 6 ? profit - avg(first3, (h) => h.profit) : 0;
  const est = state.observe.estimate;
  return {
    day: state.day, district: state.world.districtName, spot: spot.name, kind: state.kind === 'shop' ? '店面' : '小摊', cat: C.name,
    price: p.price, refPrice: C.refPrice, unitCost: r1(uc), margin: r1(margin), marginPct: pct(margin / Math.max(0.1, p.price)), foodCostPct: pct(uc / Math.max(0.1, p.price)),
    tier: TIERS[p.tier].name, tierId: p.tier,
    revenue: Math.round(revenue), profit: Math.round(profit), units: Math.round(units), fixed: fc.total, rent: Math.round(rent), wage: Math.round(wage),
    rentPct: revenue > 0 ? pct(rent / revenue) : 0, wagePct: revenue > 0 ? pct(wage / revenue) : 0,
    breakeven: be, target: Math.ceil(be * 1.3), safety: be > 0 ? r1(units / be) : 0,
    pass: Math.round(pass), conversion: pass > 0 ? r1(units / pass * 100) : 0,
    wasteRate: purchases > 0 ? pct(waste / purchases) : 0, waste: Math.round(waste),
    soldout: Math.round(avg(hs, (h) => h.soldout)), balk: Math.round(avg(hs, (h) => h.balk)), priceLost: Math.round(avg(hs, (h) => h.priceLost)), toRival: Math.round(avg(hs, (h) => h.toRival)),
    unaware: Math.round(avg(rs, (r) => r.unaware)),
    regulars: Math.round(SEG_IDS.reduce((a, g) => a + state.regulars[g], 0)), regShare: served > 0 ? pct(regServed / served) : 0,
    rep: Math.round(avgRep(state)), mainSeg, mainSegName: SEGMENTS[mainSeg].name, mainSegShare: served > 0 ? pct(mix[mainSeg] / served) : 0,
    crowdSeg, crowdSegName: SEGMENTS[crowdSeg].name, crowdSegPass: Math.round(passSeg[crowdSeg]),
    hb: r1(avg(hs, (h) => h.hb)), hbRate: units > 0 ? r1(avg(hs, (h) => h.hb) / units * 100) : 0, cash: Math.round(state.cash), debt: totalDebt(state), netWorth: netWorth(state),
    runway: fc.total > 0 ? Math.floor(Math.max(0, state.cash) / fc.total) : 99,
    capex: state.stats.capex, totalProfit: Math.round(state.history.reduce((a, h) => a + h.profit, 0)),
    payback: profit > 0 ? Math.ceil(state.stats.capex / profit) : null, trend: Math.round(trend),
    helpers: state.helpers, slots: state.slots.length,
    rivals: rivalsAt(state).map((r) => ({ name: r.name, price: r.price, cat: CATEGORIES[r.cat].name })),
    estimate: est ? { guess: est.guess, actual: Math.round(avg(state.history.slice(0, 3), (h) => h.units)) } : null,
    flagship: !!state.flags.flagship, franchise: state.franchise ? { brand: state.franchise.brand, active: state.franchise.active, ranaway: !!state.franchise.ranaway } : null,
    shopQuote: state.kind === 'stall' ? shopQuote(state).upfront : null,
    promisesBroken: state.stats.promisesBroken, promisesKept: state.stats.promisesKept,
    daysLeft: 28 - state.day,
  };
}

// 问题清单：按严重度排序。每条：id, score, say(事实陈述), fix(可执行建议), hw(作业)
export function rankIssues(f) {
  const L = [];
  const add = (id, score, say, fix, hw) => { if (score > 0) L.push({ id, score, say, fix, hw }); };
  add('below_be', f.units < f.breakeven ? 60 + (f.breakeven - f.units) : 0,
    `你一天卖 ${f.units} 份，保本要 ${f.breakeven} 份。每卖一天，倒贴一天。`,
    f.rentPct > 25 ? `先砍时段：只留最赚钱的那个时段，把摊位费砍下来。` : `要么把销量做到 ${f.target} 份，要么换个地方/换个品类。别硬扛。`,
    { id: 'profit', label: `三天内日均利润转正`, check: 'profit>0' });
  add('rent_high', f.rentPct > 20 ? 40 + (f.rentPct - 20) * 1.5 : 0,
    `摊位费/房租 ${f.rent} 块，占营业额 ${f.rentPct}%。行规是别超 15%，超 20% 就是给房东打工。`,
    `少开一个不赚钱的时段，或者把营业额做上去。房租不会自己变小。`,
    { id: 'rent', label: '把租金占比压到 20% 以下', check: 'rentPct<=20' });
  add('waste', f.wasteRate > 12 ? 30 + f.wasteRate : 0,
    `你进的货有 ${f.wasteRate}% 是倒掉的，一天扔 ${f.waste} 块。这不叫备货，这叫喂垃圾桶。`,
    `按天气预报和星期几备货，宁可下午卖断，别晚上倒掉。${f.cat === '包子' || f.cat === '盒饭' ? '这品类隔夜就废，更要算着来。' : '或者买个保温箱。'}`,
    { id: 'waste', label: '报废率压到 10% 以下', check: 'wasteRate<=10' });
  add('soldout', f.soldout > f.units * 0.15 ? 28 + f.soldout * 0.4 : 0,
    `你每天有 ${f.soldout} 个人想买没买到——卖断货了。按你 ${f.margin} 块的毛利，一天少赚 ${Math.round(f.soldout * f.margin)} 块。`,
    `多备 ${Math.round(f.soldout * 0.8)} 份。客人白跑两趟就不来了。`,
    { id: 'soldout', label: '每天断货流失少于 5 人', check: 'soldout<=5' });
  add('queue', f.balk > f.units * 0.18 ? 30 + f.balk * 0.4 : 0,
    `每天有 ${f.balk} 个人看了一眼队伍就走了。不是你东西不好，是你做得太慢。`,
    f.helpers === 0 ? `要么上双灶，要么雇个人。或者——涨价，把队伍涨短。` : `人手有了还排队？涨价，或者把出餐流程理一理。`,
    { id: 'queue', label: '每天排队流失少于 8 人', check: 'balk<=8' });
  add('price_high', f.priceLost > f.units * 0.25 && f.balk < f.units * 0.1 ? 26 + f.priceLost * 0.3 : 0,
    `你卖 ${f.price} 块，一天有 ${f.priceLost} 个人问完价掉头走了。这条街的行情是 ${f.refPrice} 块上下。`,
    `产能有富余的时候别端着。降一块钱试三天，看销量。`,
    { id: 'pricelost', label: '每天嫌贵流失少于 10 人', check: 'priceLost<=10' });
  add('price_low', f.balk + f.soldout > f.units * 0.25 && f.price <= f.refPrice ? 27 : 0,
    `你天天排长队、天天卖断货，然后你卖 ${f.price} 块？行情价 ${f.refPrice}。你这是在做慈善。`,
    `供不应求就该涨价。涨五毛到一块，队伍短了，利润厚了。`,
    { id: 'margin', label: '日均利润再涨 15%', check: 'profitUp' });
  add('low_conv', f.conversion < 2.5 && f.pass > 800 ? 34 + (2.5 - f.conversion) * 6 : 0,
    `你门口一天过 ${f.pass} 个人，你卖了 ${f.units} 份，转化率 ${f.conversion}%。人流是人流，客流是客流。${f.crowdSeg !== f.mainSeg ? `过得最多的是${f.crowdSegName}，可买你东西最多的是${f.mainSegName}。` : ''}`,
    f.crowdSeg === 'commuter' ? `赶路的人不排队、不回头。要么卖拿了就走的东西，要么换个有人肯停脚的地方。` : `你的${f.cat}对不上这群人的时间和口味。换品类、换时段，或者换地方。`,
    { id: 'units', label: '日销量提升 20%', check: 'unitsUp' });
  add('unaware', f.unaware > f.units * 0.6 && f.day <= 16 ? 22 + f.unaware * 0.1 : 0,
    `你这摊子，还有一大半路过的人根本没注意到。一天少说 ${f.unaware} 单。`,
    `做个灯箱招牌，几百块的事。酒香也怕巷子深。`,
    { id: 'units', label: '日销量提升 20%', check: 'unitsUp' });
  add('rival', f.toRival > f.units * 0.35 ? 24 + f.toRival * 0.2 : 0,
    `一天有 ${f.toRival} 个人，知道你，但去了${f.rivals[0] ? f.rivals[0].name : '对面'}那儿。${f.rivals[0] ? `他卖 ${f.rivals[0].price}，你卖 ${f.price}。` : ''}`,
    `别光盯着他的价。想清楚：你凭什么让人多走两步、多花一块？想不出来，就只能拼价。`,
    { id: 'rival', label: '每天被对手截走的少于 ' + Math.round(f.toRival * 0.6) + ' 人', check: 'toRival<=' + Math.round(f.toRival * 0.6) });
  add('heartburn', f.hb >= 2 && f.hbRate >= 3 ? 45 + f.hb * 3 : 0,
    `你最近一天有 ${f.hb} 个客人吃完烧心。你用的是${f.tier}。省下来的那点成本，够不够赔口碑？`,
    `换料。做吃的，砸招牌就一回的事。`,
    { id: 'hb', label: '把烧心率压到 2% 以下', check: 'hbRate<=2' });
  add('overkill', f.tierId === 'good' && f.marginPct < 38 ? 25 + (38 - f.marginPct) : 0,
    `你用的是良心料，一份成本 ${f.unitCost}，卖 ${f.price}，毛利率才 ${f.marginPct}%。良心是好事，但良心也得能活下去。`,
    `要么涨价让客人为好料买单，要么承认这群客人不为好料买单。`,
    { id: 'margin', label: '日均利润再涨 15%', check: 'profitUp' });
  add('labor', f.wagePct > 28 ? 22 + (f.wagePct - 28) : 0,
    `人工 ${f.wage} 块一天，占营业额 ${f.wagePct}%。你这点流水，养不起这么多人。`,
    `人手按日销配。先把销量做到再加人。`,
    { id: 'wage', label: '人工占比降到 25% 以下', check: 'wagePct<=25' });
  add('debt', f.debt > 15000 ? 30 + f.debt / 2000 : 0,
    `你身上背着 ${f.debt} 块的债。你一天净赚 ${f.profit}。自己算算要还多久。`,
    `先还利息高的。借钱开店不丢人，借钱撑面子才丢人。`,
    { id: 'profit', label: '三天内日均利润为正', check: 'profit>0' });
  add('runway', f.runway < 5 && f.profit < 0 ? 50 : 0,
    `你手里 ${f.cash} 块，一天固定开销 ${f.fixed}。照现在这么亏，撑不过 ${f.runway} 天。`,
    `现在不是谈理想的时候。砍开销，或者认赔离场。`,
    { id: 'profit', label: '三天内日均利润转正', check: 'profit>0' });
  L.sort((a, b) => b.score - a.score);
  return L;
}

export function verdictOf(f, issues) {
  if ((f.units < f.breakeven * 0.7 && f.trend <= 20 && f.day >= 6) || (f.runway < 4 && f.profit < 0)) return { id: 'close', label: '建议止损', text: '这个盘，我的建议是：关，或者彻底换打法。沉没成本不是成本，再亏下去才是成本。' };
  if (f.units < f.target || (issues[0] && issues[0].score >= 40)) return { id: 'fix', label: '限期整改', text: '还有救，但要改。我给你留个作业，下次连麦我要验收。' };
  return { id: 'ok', label: '稳住别浪', text: '你这个盘是健康的。接下来最大的风险不是别人，是你自己飘。' };
}

// 生成一次连麦的"骨架"
export function makeSession(state) {
  const facts = computeFacts(state);
  const issues = rankIssues(facts);
  const verdict = verdictOf(facts, issues);
  const rng = rngFor(state.seed, 'advisor', state.day);
  // "你觉得问题在哪"三选一：真问题 + 两个干扰项
  const distract = [
    { id: 'd_loc', text: '位置不行，风水不好' },
    { id: 'd_luck', text: '最近运气差，过阵子就好了' },
    { id: 'd_decor', text: '摊子不够气派，得装修' },
    { id: 'd_cust', text: '这边的客人不识货' },
  ];
  const guessLabel = {
    below_be: '销量没过保本线', rent_high: '房租/摊位费太重', waste: '备货太多，倒掉的太多', soldout: '备货太少，老卖断', queue: '出餐太慢，队伍吓跑人', price_high: '定价偏高',
    price_low: '定价太低', low_conv: '人流多但不是我的客人', unaware: '没人注意到我', rival: '被对手抢了客', heartburn: '用料出了问题', overkill: '料太好、价太低，毛利撑不住',
    labor: '人工太重', debt: '负债压力', runway: '现金快断了',
  };
  const top = issues[0] || null;
  const quiz = top ? rng.shuffle([{ id: top.id, text: guessLabel[top.id], right: true }, ...rng.shuffle(distract).slice(0, 2)]) : null;
  const homework = verdict.id !== 'close' && top ? { ...top.hw, base: { profit: facts.profit, units: facts.units }, day: state.day, due: Math.min(28, state.day + 4), status: 'open' } : null;
  const prev = state.advisor.sessions[state.advisor.sessions.length - 1];
  return { day: state.day, facts, issues: issues.slice(0, 3).map(({ id, say, fix }) => ({ id, say, fix })), verdict, quiz, homework, prevHomework: prev ? prev.homework : null, danmaku: makeDanmaku(facts, issues, state) };
}

export function checkHomework(state) {
  const s = state.advisor.sessions[state.advisor.sessions.length - 1];
  if (!s || !s.homework || s.homework.status !== 'open') return null;
  if (state.day < s.homework.due) return null;
  const f = computeFacts(state);
  const hw = s.homework;
  let ok = false;
  const c = hw.check;
  if (c === 'profit>0') ok = f.profit > 0;
  else if (c === 'profitUp') ok = f.profit >= hw.base.profit * 1.15 + 5;
  else if (c === 'unitsUp') ok = f.units >= hw.base.units * 1.2;
  else {
    const m = c.match(/^(\w+)(<=|==)(-?[\d.]+)$/);
    if (m) ok = m[2] === '<=' ? f[m[1]] <= Number(m[3]) : f[m[1]] === Number(m[3]);
  }
  hw.status = ok ? 'done' : 'failed';
  if (ok) {
    const a = state.aware[state.spotId];
    for (const g of SEG_IDS) { a[g] = clamp((a[g] ?? 0.3) + 0.08, 0, 1); state.regulars[g] += 1.5; }
    story(state, '📝', `完成了盘哥的作业："${hw.label}"。直播间有人专门来打卡。`);
  } else story(state, '📝', `盘哥的作业"${hw.label}"没完成。`);
  return { ok, label: hw.label };
}

// 弹幕：只吐槽真实发生的反差
function makeDanmaku(f, issues, state) {
  const d = [];
  const P = (cond, ...lines) => { if (cond) d.push(...lines); };
  const rv = f.rivals[0] || { name: '对面', price: 0 };
  const est = f.estimate || { guess: 0, actual: 1 };
  P(true, '来了来了', '电子榨菜开饭', '主播今天盘谁');
  P(f.profit < 0, `日亏${-f.profit}还在坚持，这就是梦想吗`, '老板别干了，去送外卖吧', '这不是创业，这是慈善');
  P(f.profit >= 0 && f.profit < 150, `日赚${f.profit}，比我实习工资高一点`, '时薪不到十块，纯纯用爱发电');
  P(f.profit >= 500, `日赚${f.profit}？？老板还收徒吗`, '闷声发大财', '我在写字楼吹空调月薪四千，他在楼下日入五百');
  P(f.rentPct > 20, `租金占${f.rentPct}%，房东才是最大赢家`, '为房东打工人');
  P(f.wasteRate > 12, `${f.wasteRate}%都倒了，垃圾桶吃得比客人好`, '建议垃圾桶办张会员卡');
  P(f.conversion < 2.5 && f.pass > 800, `过${f.pass}人卖${f.units}份，人家只是路过`, '人流≠客流，记笔记');
  P(f.soldout > 15, '天天卖断货还不加量，饥饿营销大师', '我上次去就没买到！！');
  P(f.balk > 15, '队伍排到马路对面了都', '排队劝退+1');
  P(f.hb >= 2 && f.hbRate >= 3, '烧心警告⚠️', '上回吃完半夜起来喝了三杯水', '老板，不烧心是底线啊');
  P(f.tierId === 'good' && f.rep >= 62, '这家我吃过，真不烧心', '良心老板，建议别涨价（狗头）');
  P(f.flagship, `日赚${f.profit}开旗舰店，格局确实打开了`, '装修公司：感谢老板');
  P(f.franchise && f.franchise.ranaway, '8888买了块招牌，绝了', '快招公司yyds（指跑得快）');
  P(f.franchise && f.franchise.active, '加盟的那个牌子我怎么没听过');
  P(f.debt > 15000, `欠${f.debt}，利息比利润跑得快`);
  P(f.regulars >= 40, `${f.regulars}个熟客，这才是护城河`, '熟客经济yyds');
  P(f.rivals.length > 0, `对面${rv.name}卖${rv.price}，老板慌不慌`);
  P(f.estimate && est.guess > est.actual * 1.8, `开业前估${est.guess}份，实际${est.actual}份，数的是人头不是钱包`);
  P(f.estimate && est.guess < est.actual * 0.6, `开业前估${est.guess}份实际${est.actual}份，谦虚了`);
  P(f.promisesBroken > 0, '听说这老板说话不算话？', '承诺是这么用的吗');
  P(f.kind === '小摊' && f.profit > 300, '小摊现金流之王', '别开店，千万别开店');
  P(true, '转一圈转一圈', '盘哥又要吸氧了', '报数！报数！');
  const rng = rngFor(state.seed, 'dm', state.day);
  return rng.shuffle(d).slice(0, 16);
}

// ---------- 脚本化台词（本地模拟 / AI 超时降级时使用）----------
// stage: 0 开场要数 → 1 评数字+转一圈提问 → 2 评回答+点问题+让你猜 → 3 保本表+结论+作业 → 4 回应反驳并收尾
export function scriptLines(session, stage, input = {}) {
  const f = session.facts; const out = [];
  const say = (t) => out.push(['pan', t]);
  if (stage === 0) {
    if (session.prevHomework && session.prevHomework.status === 'done') say(`哟，老熟人。上回留的作业"${session.prevHomework.label}"——完成了。行，是个听劝的。`);
    else if (session.prevHomework && session.prevHomework.status === 'failed') say(`又是你。上回的作业"${session.prevHomework.label}"——没做到。我说话你是当弹幕听了？`);
    else say(`来，下一位。${f.district}${f.spot}，卖${f.cat}的老板，对吧？`);
    say('先别讲故事，报数：一天流水多少？租金多少？几个人干？');
    return { lines: out, ask: { type: 'report', options: [{ id: 'honest', label: `如实报：流水 ${f.revenue}，租金 ${f.rent}，${f.helpers + 1} 个人` }, { id: 'brag', label: `往好了报：流水 ${Math.round(f.revenue * 1.8 / 100) * 100}，"挺好的"` }, { id: 'story', label: '"盘哥，我先讲讲我的初心……"' }] } };
  }
  if (stage === 1) {
    if (input.choice === 'brag' || (input.claimed && input.claimed > f.revenue * 1.3)) {
      say(`${input.claimed || Math.round(f.revenue * 1.8 / 100) * 100}？你后台账本上写的是日均 ${f.revenue}。`);
      say('在我直播间吹牛是要按字收费的。');
    } else if (input.choice === 'story') {
      say('停。初心我这儿每天听八十遍。初心不交房租。');
      say(`我替你报：日均流水 ${f.revenue}，租金 ${f.rent}，净利 ${f.profit}。`);
    } else {
      say(`流水 ${f.revenue}，租金 ${f.rent}，一天净落 ${f.profit}。${f.profit < 0 ? '行，敢报亏损，比那些打肿脸的强。' : f.profit < 150 ? '嗯，比上班少点，比上班累点。' : '可以，是个正经数。'}`);
    }
    say('来，镜头举高，原地转一圈。');
    say(`……看到了。我问你：你的东西，主要是哪群人在买？`);
    const segs = SEG_IDS.filter((g) => f.crowdSeg === g || f.mainSeg === g || ['office', 'worker', 'neighbor', 'student'].includes(g)).slice(0, 4);
    return { lines: out, ask: { type: 'seg', options: segs.map((g) => ({ id: g, label: `${SEGMENTS[g].emoji} ${SEGMENTS[g].name}` })) } };
  }
  if (stage === 2) {
    const g = input.choice;
    if (g === f.mainSeg) say(`对。${f.mainSegName}占了你 ${f.mainSegShare}% 的单。知道谁在养活你，这生意就明白了一半。`);
    else say(`错。账本说：买你东西最多的是${f.mainSegName}，占 ${f.mainSegShare}%。${g && SEGMENTS[g] ? `${SEGMENTS[g].name}？他们只是从你门口路过。` : ''}连自己的客人是谁都没数过，你这是蒙着眼做生意。`);
    if (f.estimate) {
      const e = f.estimate;
      if (e.guess > e.actual * 1.6) say(`还有，你开业前估一天能卖 ${e.guess} 份，头三天实际 ${e.actual} 份。你数的是人头，不是钱包。`);
      else if (e.guess < e.actual * 0.65) say(`你开业前估 ${e.guess} 份，实际 ${e.actual} 份。保守是美德。`);
      else say(`你开业前估 ${e.guess} 份，实际 ${e.actual} 份——估得挺准，转那一圈没白转。`);
    }
    if (session.quiz) { say('那你自己说，你现在最大的问题在哪？'); return { lines: out, ask: { type: 'quiz', options: session.quiz.map((q) => ({ id: q.id, label: q.text })) } }; }
    say('我翻了你的账，说实话，没挑出大毛病。');
    return { lines: out, ask: null, skipTo: 3 };
  }
  if (stage === 3) {
    const top = session.issues[0];
    if (session.quiz) {
      const right = session.quiz.find((q) => q.right);
      if (input.choice === right.id) say('嗯，心里有数。那就好办。');
      else if (input.choice && input.choice.startsWith('d_')) say({ d_loc: '风水？我只信水电表。', d_luck: '运气？亏三天叫运气，亏三十天叫模型有问题。', d_decor: '装修？你先让我看看你拿什么装。', d_cust: '客人不识货？客人只识钱包。' }[input.choice] || '不对。');
      else if (input.free) say('你说的我听见了。我们看数。');
    }
    if (top) { say(top.say); say(top.fix); }
    const second = session.issues[1];
    if (second) say(`还有一条：${second.say}`);
    say(`给你填保本表：每份毛利 ${f.margin} 块，一天固定开销 ${f.fixed} 块，保本 ${f.breakeven} 份。要想睡得着，得卖到 ${f.target} 份。你现在 ${f.units} 份。`);
    if (f.flagship) say(`另外——日赚 ${f.profit} 你开旗舰店？谁给你的勇气，你表哥吗？`);
    else if (f.shopQuote && f.profit > 0 && f.profit < 250) say(`我知道你惦记开店。盘个小店要 ${f.shopQuote}，按你一天净落 ${f.profit}，${Math.ceil(f.shopQuote / f.profit)} 天回本。你自己掂量。`);
    say(`结论：【${session.verdict.label}】。${session.verdict.text}`);
    if (session.homework) say(`作业：${session.homework.label}。第 ${session.homework.due} 天我验收。做到了，我直播间的人去给你捧场。`);
    return { lines: out, ask: { type: 'rebut', options: [{ id: 'accept', label: '听盘哥的' }, { id: 'quality', label: '"可我想靠品质取胜"' }, { id: 'expand', label: '"我想扩大规模摊薄成本"' }, { id: 'excuse', label: '"主要是大环境不好"' }] } };
  }
  // stage 4
  const c = input.choice;
  if (c === 'quality') say(f.tierId === 'good' ? `品质我不反对。但品质要让客人看得见、记得住、愿意多掏钱。你现在毛利率 ${f.marginPct}%，自己看够不够。` : `靠品质？你现在用的是${f.tier}。先把话和料对上。`);
  else if (c === 'expand') say(`规模摊薄的是固定成本，不是亏损。你一份赚 ${f.margin} 块、一天 ${f.units} 份的模型，放大十倍，问题也放大十倍。先把单店做到 ${f.target} 份再说。`);
  else if (c === 'excuse') say(`大环境不好，${f.rivals[0] ? `那${f.rivals[0].name}怎么还开着？` : '那隔壁怎么还开着？'}环境是所有人的环境，账本是你自己的账本。`);
  else if (input.free) say(`行，你的想法我记下了。还是那句话：想法要过账。${session.homework ? `先把作业做了——${session.homework.label}。` : ''}`);
  else say('听劝就好。下一位。');
  say('好，这位老板下去吧。记住：先活着，再活好。');
  return { lines: out, ask: null, end: true };
}
