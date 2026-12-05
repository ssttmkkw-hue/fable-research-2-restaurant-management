// 游戏状态机：开局、每日计划、营业、夜间、升级/借贷/搬迁/转型/开店。
// 状态是纯 JSON，可直接存 localStorage。
import { clamp } from './rng.js';
import {
  DAYS_TOTAL, START_CASH, SLOT_IDS, SEG_IDS, CATEGORIES, UPGRADES, HELPER_WAGE, slotIndex, SEGMENTS, TIERS, START_AWARE,
} from './data.js';
import { generateWorld, bestSlotsFor } from './world.js';
import { simulateDay, collectFx, unitCostOf, fixedCostsToday, maxSlots, estimatePotential, serveRateOf, staffFactor, demandFactor } from './sim.js';

export const SAVE_VERSION = 3;

export function newGame(seed, opts = {}) {
  const world = generateWorld(seed);
  const state = {
    v: SAVE_VERSION, seed, nonce: 0,
    day: 0, phase: 'setup', // setup | prep | night | ended
    world,
    cash: opts.cash ?? START_CASH,
    debt: { family: 0, online: 0, cousin: 0 },
    stockpile: null,
    prepaid: { balance: 0, sold: 0 },
    spotId: null, kind: 'stall', shop: null,
    products: [], slots: [], helpers: 0, helperWage: HELPER_WAGE,
    upgrades: {}, permits: {}, assets: [],
    rep: {}, aware: {}, regulars: {}, lastPrice: {},
    policies: [], mods: [], blockedSlots: {},
    history: [], reports: [], // reports 只留最近几天的完整报告
    story: [], // 关键决策与故事节点 {day, icon, text}
    flags: {}, events: { seen: {}, queue: [], arcs: {} },
    customers: {}, // 重点顾客
    franchise: null,
    observe: { notes: [], estimate: null, left: 6 },
    ideas: { used: 0 },
    advisor: { sessions: [] },
    ai: { calls: 0, fails: 0, ms: 0, localCalls: 0 },
    milestones: {}, // 里程碑 id -> 达成日
    stats: { capex: 0, loans: 0, moved: 0, pivots: 0, hbTotal: 0, soldoutDays: 0, wasteTotal: 0, bestDay: null, worstDay: null, promisesKept: 0, promisesBroken: 0 },
    ended: null,
    polSeq: 1,
    offLedger: [], // 营业模拟之外的现金变动（买设备、借还款、事件收支），并入下一份日报
  };
  for (const g of SEG_IDS) { state.rep[g] = 50; state.regulars[g] = 0; }
  return state;
}

// ---------- 开局 ----------
export function chooseStart(state, spotId, catId) {
  const C = CATEGORIES[catId];
  state.spotId = spotId;
  const spot = state.world.spots[spotId];
  buyAsset(state, 'equip_' + catId, `${C.name}设备`, C.setup, 0.5);
  buyAsset(state, 'cart', '二手三轮车', 600, 0.6);
  const prod = makeProduct(catId);
  state.products = [prod];
  state.slots = bestSlotsFor(catId, spot, Math.min(2, maxSlotsFor(state)));
  state.aware[spotId] = {};
  for (const g of SEG_IDS) state.aware[spotId][g] = START_AWARE;
  state.since = { [spotId]: 1 };
  state.day = 1; state.phase = 'prep';
  prod.stock = suggestStock(state, prod);
  story(state, '🛺', `揣着 ${START_CASH} 块，在${state.world.districtName}的${spot.name}支起了${C.name}摊。`);
  return state;
}
function maxSlotsFor(state) { return maxSlots(state); }

export function makeProduct(catId) {
  const C = CATEGORIES[catId];
  return { cat: catId, price: C.refPrice, tier: 'std', portion: 'std', stock: 60, carry: 0, carryCost: null, skillDays: 0 };
}

// 营业模拟之外的一切现金变动都走这里，保证账本可追溯
export function cashMove(state, k, label, amt) {
  amt = Math.round(amt);
  if (!amt) return;
  state.cash += amt;
  state.offLedger.push({ k, label, amt, day: state.day });
}

export function buyAsset(state, id, name, cost, resale) {
  cashMove(state, 'capex', `购置·${name}`, -cost);
  state.assets.push({ id, name, cost, resale, day: state.day });
  state.stats.capex += cost;
  state.capexToday = (state.capexToday || 0) + cost;
}
export function sellAsset(state, id) {
  const i = state.assets.findIndex((a) => a.id === id);
  if (i < 0) return 0;
  const a = state.assets[i];
  const v = Math.round(a.cost * a.resale);
  state.assets.splice(i, 1);
  cashMove(state, 'capex', `转让·${a.name}`, v);
  state.capexToday = (state.capexToday || 0) - v;
  return v;
}

export function story(state, icon, text) {
  state.story.push({ day: state.day, icon, text });
}

// ---------- 计划 ----------
export function suggestStock(state, prod) {
  return baseSuggest(state, prod) + (prod === state.products[0] ? ordersDue(state) : 0);
}
// 今天要交付的预订单（团餐）份数——开档前会先从备货里打包
export function ordersDue(state) {
  let n = 0;
  for (const od of collectFx(state).orders) if (!od.days || od.days.includes(state.day)) n += od.units || 0;
  return n;
}
function baseSuggest(state, prod) {
  // 基于昨天的实际需求（卖出 + 没买到的），再按"天气预报 + 周末"的客流系数折算；否则用保守预估
  const last = state.reports[state.reports.length - 1];
  if (last && last.spotId === state.spotId) {
    const pr = last.products.find((p) => p.cat === prod.cat);
    if (pr && last.units > 0) {
      const share = pr.sold / last.units;
      const ordY = (last.orders || []).reduce((a, o) => a + (o.delivered || 0), 0); // 昨天的团餐不算日常需求
      const dem = Math.max(0, pr.sold - (prod === state.products[0] ? ordY : 0)) + (last.soldout + last.balk * 0.2) * share;
      const f0 = last.dfactor || 0, f1 = demandFactor(state, state.day, true);
      const k = f0 > 0 ? clamp(f1 / f0, 0.25, 3) : 1;
      return Math.max(10, Math.round(dem * k * 1.06 / 5) * 5);
    }
  }
  const est = estimatePotential(state, state.spotId, prod.cat, { aware: START_AWARE, rep: 50, price: prod.price });
  let n = 0;
  for (const sid of state.slots) n += est[sid] || 0;
  return Math.max(15, Math.round(n * 1.2 / 5) * 5); // 头一天有点"新摊尝鲜"，稍微多备一点
}

export function setPlan(state, plan) {
  const spot = state.world.spots[state.spotId];
  if (plan.slots) {
    const lim = maxSlots(state);
    state.slots = SLOT_IDS.filter((s) => plan.slots.includes(s) && !spot.closedSlots.includes(s)).slice(0, lim);
  }
  if (plan.products) {
    plan.products.forEach((pp, i) => {
      const prod = state.products[i];
      if (!prod) return;
      const C = CATEGORIES[prod.cat];
      if (pp.price != null) prod.price = clamp(Math.round(pp.price * 2) / 2, Math.max(1, Math.round(C.refPrice * 0.4)), Math.round(C.refPrice * 2.5));
      if (pp.tier && TIERS[pp.tier]) prod.tier = pp.tier;
      if (pp.portion) prod.portion = pp.portion;
      if (pp.stock != null) prod.stock = clamp(Math.round(pp.stock), 0, 2000);
    });
  }
}

export function planPreview(state) {
  const spot = state.world.spots[state.spotId];
  const fx = collectFx(state);
  const fc = fixedCostsToday(state, spot, fx);
  const prods = state.products.map((prod) => {
    const uc = unitCostOf(state, prod, fx);
    const buy = Math.max(0, prod.stock - (prod.carry || 0));
    return { cat: prod.cat, unitCost: uc, margin: prod.price - uc, buy, buyCost: Math.round(buy * uc), carry: prod.carry || 0 };
  });
  const main = prods[0];
  const breakeven = main && main.margin > 0 ? Math.ceil(fc.total / main.margin) : Infinity;
  // 理论产能
  let cap = 0;
  const staff = staffFactor(state);
  for (const sid of state.slots) {
    const hours = { morning: 3, noon: 2.5, evening: 3, night: 3 }[sid];
    cap += serveRateOf(state, state.products[0], fx) * hours * staff;
  }
  return { fixed: fc, prods, breakeven, capacity: Math.round(cap), buyTotal: prods.reduce((s, p) => s + p.buyCost, 0), maxSlots: maxSlots(state) };
}

// ---------- 营业 ----------
export function runDay(state) {
  if (state.phase !== 'prep') throw new Error('not in prep phase');
  const capex = state.capexToday || 0;
  const off = state.offLedger; state.offLedger = [];
  const dfactor = demandFactor(state, state.day, false);
  const report = simulateDay(state);
  report.capex = capex; report.off = off; report.dfactor = dfactor;
  state.capexToday = 0;
  state.blockedSlots = {};
  state.reports.push(report);
  if (state.reports.length > 8) state.reports.shift();
  const repAvg = avgRep(state);
  const h = {
    day: report.day, revenue: report.revenue, profit: report.profit, cash: Math.round(state.cash), units: report.units,
    regulars: report.regulars, rep: Math.round(repAvg), hb: report.hb, soldout: report.soldout, balk: report.balk,
    waste: report.wasteCost - report.salvage, fixed: report.fixed, cogs: report.cogs, pass: report.pass, interested: report.interested,
    spotId: state.spotId, kind: state.kind, cat: state.products[0]?.cat, price: state.products[0]?.price, tier: state.products[0]?.tier,
    weather: report.weather, slots: report.slots.length, helpers: state.helpers, priceLost: report.priceLost, toRival: report.toRival,
    rent: report.fixedItems.filter((e) => e.k === 'rent').reduce((s, e) => s + e.amt, 0),
    wage: report.fixedItems.filter((e) => e.k === 'wage').reduce((s, e) => s + e.amt, 0),
  };
  state.history.push(h);
  const st = state.stats;
  st.hbTotal += report.hb;
  if (report.soldout > 5) st.soldoutDays++;
  st.wasteTotal += Math.max(0, report.wasteCost - report.salvage);
  if (!st.bestDay || h.profit > st.bestDay.profit) st.bestDay = { day: h.day, profit: h.profit };
  if (!st.worstDay || h.profit < st.worstDay.profit) st.worstDay = { day: h.day, profit: h.profit };
  state.phase = 'night';
  return report;
}

export function avgRep(state) {
  // 以当前点位客流加权的口碑
  const spot = state.world.spots[state.spotId];
  let s = 0, w = 0;
  for (const g of SEG_IDS) {
    const t = spot.traffic[g].reduce((a, n, si) => a + n * SEGMENTS[g].appetite[si], 0);
    s += state.rep[g] * t; w += t;
  }
  return w > 0 ? s / w : 50;
}

// 进入下一天。返回 {ended?}
export function nextDay(state) {
  if (state.phase !== 'night') throw new Error('not in night phase');
  // 到期政策清理
  state.policies = state.policies.filter((p) => p.until == null || p.until > state.day || p.keep);
  state.mods = state.mods.filter((m) => m.until == null || m.until > state.day);
  if (state.stockpile && (state.stockpile.units <= 0 || state.stockpile.until <= state.day)) {
    if (state.stockpile.units > 0) { state.stats.wasteTotal += state.stockpile.units * state.stockpile.uc; state.lastPileWaste = { units: state.stockpile.units, value: Math.round(state.stockpile.units * state.stockpile.uc) }; story(state, '🗑️', `囤的料没用完，${state.stockpile.units} 份过期报废。`); }
    state.stockpile = null;
  }
  if (state.cash < 0) {
    // 资不抵债检查由调用方先给借贷机会；这里若仍为负则破产
    const room = loanRoom(state);
    if (room.family + room.online <= 0 || state.flags.refuseLoan) {
      return endGame(state, 'bankrupt');
    }
  }
  if (state.day >= DAYS_TOTAL) return endGame(state, 'finish');
  state.day += 1;
  state.phase = 'prep';
  for (const prod of state.products) prod.stock = suggestStock(state, prod);
  return { ended: false };
}

export function endGame(state, reason) {
  state.phase = 'ended';
  state.ended = { reason, day: state.day };
  return { ended: true, reason };
}

export function quitGame(state) { return endGame(state, 'quit'); }

// ---------- 资产负债 ----------
export function inventoryValue(state) {
  return Math.round(state.products.reduce((s, p) => s + (p.carry || 0) * (p.carryCost || 0), 0) + (state.stockpile ? state.stockpile.units * state.stockpile.uc : 0));
}
export function assetResale(state) {
  return Math.round(state.assets.reduce((s, a) => s + a.cost * a.resale, 0));
}
export function totalDebt(state) {
  return Math.round(state.debt.family + state.debt.online + (state.debt.cousin || 0) + state.prepaid.balance);
}
export function netWorth(state) {
  return Math.round(state.cash + inventoryValue(state) + assetResale(state) - totalDebt(state));
}

export function loanRoom(state) {
  return {
    family: state.flags.familyLoanUsed ? 0 : 8000,
    online: Math.max(0, 20000 - state.debt.online),
  };
}
export function takeLoan(state, kind, amt) {
  const room = loanRoom(state);
  amt = Math.max(0, Math.min(Math.round(amt), room[kind] || 0));
  if (amt <= 0) return 0;
  state.debt[kind] += amt; cashMove(state, 'loan', kind === 'family' ? '向家里借款' : '网贷到账', amt); state.stats.loans += amt;
  if (kind === 'family') { state.flags.familyLoanUsed = true; story(state, '🧧', `跟家里借了 ${amt} 元。老妈说："不够再说，别去借那个什么秒到贷。"`); }
  else story(state, '📱', `在"秒到贷"借了 ${amt} 元，日息 0.6%。`);
  return amt;
}
export function repayLoan(state, kind, amt) {
  amt = Math.max(0, Math.min(Math.round(amt), state.debt[kind], Math.floor(state.cash)));
  state.debt[kind] -= amt; cashMove(state, 'loan', kind === 'family' ? '还家里钱' : '还网贷', -amt);
  return amt;
}

// ---------- 升级 ----------
export function canBuyUpgrade(state, id) {
  const U = UPGRADES[id];
  if (!U) return { ok: false, why: '没有这个东西' };
  if (state.upgrades[id]) return { ok: false, why: '已经有了' };
  if (state.cash < U.cost) return { ok: false, why: '钱不够' };
  return { ok: true };
}
export function buyUpgrade(state, id) {
  const c = canBuyUpgrade(state, id);
  if (!c.ok) return c;
  const U = UPGRADES[id];
  buyAsset(state, 'up_' + id, U.name, U.cost, U.resale);
  state.upgrades[id] = true;
  return { ok: true };
}
export function hireHelper(state) {
  if (state.helpers >= 3) return { ok: false, why: '摊子就这么大，站不下了' };
  state.helpers += 1;
  if (!state.flags.helperSince) state.flags.helperSince = state.day;
  story(state, '🧑‍🍳', `雇了第 ${state.helpers} 个帮手，日薪 ${state.helperWage}。`);
  return { ok: true };
}
export function fireHelper(state) {
  if (state.helpers <= 0) return { ok: false };
  state.helpers -= 1;
  state.slots = state.slots.slice(0, maxSlots(state));
  return { ok: true };
}

export function moveSpot(state, spotId) {
  if (spotId === state.spotId) return { ok: false, why: '就在这儿' };
  if (state.kind === 'shop') return { ok: false, why: '店面搬不走，先处理店面' };
  const cost = 150;
  if (state.cash < cost) return { ok: false, why: '搬家的钱都没有' };
  cashMove(state, 'expense', '搬摊费', -cost);
  const old = state.world.spots[state.spotId];
  const spot = state.world.spots[spotId];
  // 熟客跟不过来；口碑向中性回归（新地方没人认识你）
  for (const g of SEG_IDS) {
    state.regulars[g] *= 0.12;
    state.rep[g] = 50 + (state.rep[g] - 50) * 0.5;
  }
  state.spotId = spotId;
  if (!state.aware[spotId]) { state.aware[spotId] = {}; for (const g of SEG_IDS) state.aware[spotId][g] = START_AWARE; }
  state.since = state.since || {};
  if (state.since[spotId] == null) state.since[spotId] = state.day; // 第一次来才有"新摊尝鲜"；搬回老地方没有
  state.slots = bestSlotsFor(state.products[0].cat, spot, maxSlots(state));
  state.stats.moved++;
  story(state, '🚚', `从${old.name}搬到了${spot.name}。熟客没跟来几个。`);
  return { ok: true };
}

export function switchCategory(state, catId, mode = 'replace') {
  const C = CATEGORIES[catId];
  if (state.products.some((p) => p.cat === catId)) return { ok: false, why: '已经在卖了' };
  if (state.cash < C.setup) return { ok: false, why: `设备要 ${C.setup}，钱不够` };
  if (mode === 'add' && state.products.length >= 2) return { ok: false, why: '最多同时卖两样' };
  buyAsset(state, 'equip_' + catId, `${C.name}设备`, C.setup, 0.5);
  const prod = makeProduct(catId);
  if (mode === 'replace') {
    const old = state.products[0];
    const back = sellAsset(state, 'equip_' + old.cat);
    // 旧库存按残值处理
    state.products = [prod, ...state.products.slice(1)];
    state.stats.pivots++;
    story(state, '🔁', `不卖${CATEGORIES[old.cat].name}了，改卖${C.name}。旧设备回血 ${back} 元，手艺从头练。`);
    // 口碑部分保留（人还是那个人），熟客流失一半
    for (const g of SEG_IDS) state.regulars[g] *= 0.45;
  } else {
    state.products.push(prod);
    story(state, '➕', `加了第二样：${C.name}。`);
  }
  const spot = state.world.spots[state.spotId];
  const want = new Set(state.slots);
  for (const p of state.products) for (const s of bestSlotsFor(p.cat, spot, 1)) want.add(s);
  state.slots = SLOT_IDS.filter((s) => want.has(s)).slice(0, maxSlots(state));
  if (!state.slots.length) state.slots = bestSlotsFor(state.products[0].cat, spot, maxSlots(state));
  prod.stock = suggestStock(state, prod);
  return { ok: true };
}
export function dropProduct(state, idx) {
  if (state.products.length <= 1) return { ok: false, why: '总得卖点什么' };
  const p = state.products[idx];
  sellAsset(state, 'equip_' + p.cat);
  state.products.splice(idx, 1);
  return { ok: true };
}

// 开小店：押金（可退）+ 装修（基本沉没）
export function shopQuote(state, spotId = state.spotId, grade = 'small') {
  const spot = state.world.spots[spotId];
  const k = grade === 'flagship' ? 2.4 : 1;
  const upfront = Math.round(spot.shopUpfront * k);
  const deposit = Math.round(spot.shopRent * 30 * (grade === 'flagship' ? 1.6 : 1));
  const decor = upfront - deposit;
  const rent = Math.round(spot.shopRent * (grade === 'flagship' ? 1.9 : 1));
  return { upfront, deposit, decor, rent, grade };
}
export function openShop(state, grade = 'small') {
  if (state.kind === 'shop') return { ok: false, why: '已经有店了' };
  const q = shopQuote(state, state.spotId, grade);
  if (state.cash < q.upfront) return { ok: false, why: `要 ${q.upfront}，钱不够` };
  buyAsset(state, 'shop_deposit', '店面押金', q.deposit, 1.0);
  buyAsset(state, 'shop_decor', grade === 'flagship' ? '旗舰店装修' : '店面装修', q.decor, 0.08);
  state.kind = 'shop';
  state.shop = { spotId: state.spotId, rent: q.rent, grade, since: state.day };
  const spot = state.world.spots[state.spotId];
  story(state, '🏠', grade === 'flagship'
    ? `砸 ${q.upfront} 元在${spot.name}开了旗舰店，日租 ${q.rent}。`
    : `在${spot.name}盘下一间小店：押金+装修 ${q.upfront} 元，日租 ${q.rent}。`);
  return { ok: true, quote: q };
}
export function closeShop(state) {
  if (state.kind !== 'shop') return { ok: false };
  const d = sellAsset(state, 'shop_deposit');
  const c = sellAsset(state, 'shop_decor');
  state.kind = 'stall'; state.shop = null;
  state.slots = state.slots.slice(0, maxSlots(state));
  story(state, '🚪', `把店退了，押金拿回 ${d}，装修折价只收回 ${c}。回到小摊。`);
  return { ok: true, back: d + c };
}

// 政策
export function addPolicy(state, pol) {
  const p = { id: 'p' + (state.polSeq++), from: state.day, until: null, ...pol };
  state.policies.push(p);
  return p;
}
export function removePolicy(state, id) {
  const i = state.policies.findIndex((p) => p.id === id);
  if (i >= 0) state.policies.splice(i, 1);
}
export function addMod(state, mod) { state.mods.push({ from: state.day, until: null, ...mod }); }

// ---------- 存档 ----------
export function serialize(state) { return JSON.stringify(state); }
export function deserialize(str) {
  const s = JSON.parse(str);
  if (!s || s.v !== SAVE_VERSION) return null;
  return s;
}
