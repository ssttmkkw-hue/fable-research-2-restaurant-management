// 每日经营模拟：需求（多项 logit 选择）→ 排队/弃单/售罄 → 满意度 → 口碑/熟客 → 账本。
// 完全确定性：同一状态 + 同一天 = 同一结果。不依赖任何语言模型。
import { rngFor, clamp } from './rng.js';
import {
  SLOTS, SLOT_IDS, slotIndex, SEGMENTS, SEG_IDS, CATEGORIES, TIERS, PORTIONS, WEATHERS,
  HELPER_WAGE, isWeekend, START_AWARE, OPENING, LIVING_COST,
} from './data.js';

const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const FIT_K = 2.0; // 品类匹配度进入效用的系数
const PRICE_K = 3.2; // 相对价差进入效用的系数

// ---------- 政策效果汇总 ----------
export function activePolicies(state, day = state.day) {
  return state.policies.filter((p) => p.from <= day && (p.until == null || p.until >= day) && !p.off);
}
export function collectFx(state, day = state.day) {
  const fx = {
    util: {}, sat: {}, tolMult: {}, priceCut: [], aware: {}, segCost: {}, unitCost: 0, daily: 0,
    pools: [], orders: [], clearance: null, guarantee: null, serveMult: 1, qualityAdd: 0, churnMult: 1,
    bundle: null, showQuality: false, novelty: [], hbAdd: 0,
  };
  for (const p of activePolicies(state, day)) {
    const f = p.fx || {};
    for (const k of ['util', 'sat', 'aware', 'segCost']) if (f[k]) for (const g in f[k]) fx[k][g] = (fx[k][g] || 0) + f[k][g];
    if (f.tolMult) for (const g in f.tolMult) fx.tolMult[g] = (fx.tolMult[g] || 1) * f.tolMult[g];
    if (f.priceCut) fx.priceCut.push({ ...f.priceCut, name: p.name });
    if (f.unitCost) fx.unitCost += f.unitCost;
    if (f.daily) fx.daily += f.daily;
    if (f.pool) fx.pools.push({ ...f.pool, name: p.name, pid: p.id });
    if (f.order) fx.orders.push({ ...f.order, name: p.name, pid: p.id });
    if (f.clearance) fx.clearance = f.clearance;
    if (f.guarantee) fx.guarantee = f.guarantee;
    if (f.serveMult) fx.serveMult *= f.serveMult;
    if (f.qualityAdd) fx.qualityAdd += f.qualityAdd;
    if (f.hbAdd) fx.hbAdd += f.hbAdd;
    if (f.churnMult) fx.churnMult *= f.churnMult;
    if (f.bundle) fx.bundle = f.bundle;
    if (f.showQuality) fx.showQuality = true;
    if (f.novelty) fx.novelty.push({ ...f.novelty, age: day - p.from });
  }
  return fx;
}

// ---------- 环境修正（事件造成的客流/成本变化）----------
export function modMult(state, kind, q = {}) {
  let m = 1;
  for (const mod of state.mods) {
    if (mod.kind !== kind) continue;
    if (mod.from > state.day || (mod.until != null && mod.until < state.day)) continue;
    if (mod.spot && mod.spot !== q.spot) continue;
    if (mod.seg && mod.seg !== q.seg) continue;
    if (mod.slot && mod.slot !== q.slot) continue;
    if (mod.cat && mod.cat !== q.cat) continue;
    m *= mod.mult;
  }
  return m;
}

// ---------- 产品属性 ----------
export function unitCostOf(state, prod, fx) {
  const C = CATEGORIES[prod.cat];
  const base = C.baseCost * TIERS[prod.tier].costMult * PORTIONS[prod.portion].costMult;
  const sup = modMult(state, 'cost', { cat: prod.cat });
  return Math.round((base * sup + (fx ? fx.unitCost : 0)) * 100) / 100;
}
export function skillBonus(prod) {
  return Math.min(8, (prod.skillDays || 0) * 0.6);
}
export function qualityOf(state, prod, fx, overnightShare = 0) {
  const C = CATEGORIES[prod.cat];
  let pen = C.overnightPenalty * overnightShare;
  if (state.upgrades.cooler) pen *= 0.5;
  const q = TIERS[prod.tier].quality + skillBonus(prod) + (fx ? fx.qualityAdd : 0) - pen + (prod.qualityAdj || 0);
  return clamp(q, 5, 100);
}
export function staffFactor(state) {
  let s = 1 + [0, 0.6, 1.2, 1.7][Math.min(3, state.helpers)];
  if (state.kind === 'shop') s *= 1.2;
  return s;
}
export function serveRateOf(state, prod, fx) {
  const C = CATEGORIES[prod.cat];
  let r = C.serveRate * (state.upgrades.stove ? 1.35 : 1) * (fx ? fx.serveMult : 1) * (prod.serveAdj || 1);
  return r;
}
export function maxSlots(state) {
  const heavy = state.products.some((p) => CATEGORIES[p.cat].effort >= 2);
  return Math.max(1, Math.min(4, 2 + state.helpers) - (heavy ? 1 : 0));
}

// ---------- 效用 ----------
function segRefPrice(cat, g) { return CATEGORIES[cat].refPrice * SEGMENTS[g].budgetAdj; }

// offer: {cat, price, portion, rep(seg), visibleQ|null, utilAdd(seg), loyal}
function utilityOf(offer, g, si, weatherKind) {
  const C = CATEGORIES[offer.cat];
  const S = SEGMENTS[g];
  const fit = C.slotFit[si] * (C.segFit[g] || 0) * (weatherKind ? (C.weather[weatherKind] || 1) : 1);
  if (fit <= 0.001) return -99;
  const ref = segRefPrice(offer.cat, g);
  const rel = offer.price / ref - 1;
  let v = FIT_K * Math.log(fit);
  v -= S.pW * PRICE_K * rel;
  // 太便宜反而让讲究的人起疑
  if (rel < -0.3 && S.repW > 0.6) v -= (-(rel) - 0.3) * 2.2 * S.repW;
  const seenQ = offer.visibleQ != null ? 0.5 * offer.rep + 0.5 * offer.visibleQ : offer.rep;
  v += S.repW * (seenQ - 50) / 25;
  v += S.portW * PORTIONS[offer.portion || 'std'].v * 0.45;
  v += offer.utilAdd || 0;
  return v;
}

function bell(ticks) {
  const mu = (ticks - 1) / 2, sd = ticks / 3.6;
  const w = [];
  let tot = 0;
  for (let t = 0; t < ticks; t++) { const x = Math.exp(-(((t - mu) / sd) ** 2)); w.push(x); tot += x; }
  return w.map((x) => x / tot);
}

export function weatherOf(state, day = state.day) { return WEATHERS[state.world.weather[day] || 'sunny']; }

// 某点位某时段某客群：路过人数 & 想买吃的的人数
export function trafficAt(state, spot, g, si, w) {
  const sid = SLOT_IDS[si];
  let n = spot.traffic[g][si] || 0;
  if (isWeekend(state.day)) n *= spot.weekend[g] ?? 1;
  n *= modMult(state, 'traffic', { spot: spot.id, seg: g, slot: sid });
  let wt = w.traffic;
  if (w.kind === 'rain' && g === 'night') wt *= 0.75;
  n *= wt;
  return n;
}

function rivalOffer(state, r, g) {
  const promo = r.promo && r.promo.until >= state.day ? r.promo.pct : 0;
  return {
    cat: r.cat, price: r.price * (1 - promo), portion: r.portion, rep: r.rep[g], visibleQ: null,
    utilAdd: r.loyal * 0.5 * (g === 'neighbor' || g === 'worker' ? 1 : 0.3) + (r.hype || 0),
  };
}

// 效用里的"熟人/新鲜感"附加
function playerUtilAdd(state, prod, g, fx) {
  let add = fx.util[g] || 0;
  for (const nv of fx.novelty) {
    const decay = Math.max(0, 1 - nv.age / (nv.life || 7));
    add += (nv.strength || 0) * (nv.seg && nv.seg[g] != null ? nv.seg[g] : SEGMENTS[g].novelty) * decay;
  }
  add += prod.utilAdj || 0;
  add += openingBoost(state, g);
  return add;
}
// 新摊尝鲜：刚到一个地方的头几天，好奇的人会多看一眼、多买一次；新鲜劲几天就过去
export function openingBoost(state, g, day = state.day) {
  const since = state.since && state.since[state.spotId];
  if (since == null) return 0;
  const age = day - since;
  if (age < 0 || age >= OPENING.life) return 0;
  return OPENING.boost * (0.5 + SEGMENTS[g].novelty) * (1 - age / OPENING.life);
}
function priceCutFor(fx, g, sid) {
  let cut = 0;
  for (const pc of fx.priceCut) {
    if (pc.segs && !pc.segs.includes(g)) continue;
    if (pc.slots && !pc.slots.includes(sid)) continue;
    cut = Math.max(cut, pc.pct);
  }
  return cut;
}

// ============ 主函数 ============
export function simulateDay(state) {
  const day = state.day;
  const seed = state.seed;
  const rng = rngFor(seed, 'day', day, state.nonce || 0);
  const spot = state.world.spots[state.spotId];
  const w = weatherOf(state);
  const fx = collectFx(state);
  const isShop = state.kind === 'shop';
  const staff = staffFactor(state);
  const ledger = []; // {k,label,amt}  amt 为现金变动（正=流入）
  const cashStart = state.cash;
  const note = [];

  // ---- 1. 进货 ----
  const prods = state.products;
  const P = prods.map((prod) => {
    const uc = unitCostOf(state, prod, fx);
    const carry = Math.max(0, prod.carry || 0);
    const want = Math.max(0, Math.round(prod.stock || 0));
    let buy = Math.max(0, want - carry);
    return { prod, uc, carry, buy, want };
  });
  // 现金不足：按比例削减（留出今天的固定支出）
  const mustPay = fixedCostsToday(state, spot, fx).total;
  let budget = Math.max(0, state.cash - mustPay);
  // 囤货（如老吴的打折料）：先用囤货，用完再花钱进
  const pile = state.stockpile && state.stockpile.units > 0 && state.stockpile.until >= day ? state.stockpile : null;
  for (const x of P) {
    x.fromPile = 0;
    if (pile && pile.cat === x.prod.cat) x.fromPile = Math.min(x.buy, pile.units);
  }
  const wantCost = P.reduce((s, x) => s + (x.buy - x.fromPile) * x.uc, 0);
  if (wantCost > budget + 0.01) {
    const k = budget / wantCost;
    for (const x of P) x.buy = x.fromPile + Math.floor((x.buy - x.fromPile) * k);
    note.push({ k: 'cashShort', text: '现金不够，货没进齐。' });
  }
  let pileUsedValue = 0;
  for (const x of P) {
    const paidUnits = x.buy - x.fromPile;
    const cost = Math.round(paidUnits * x.uc);
    if (cost > 0) ledger.push({ k: 'purchase', label: `进货·${CATEGORIES[x.prod.cat].name} ${paidUnits}${shortUnit(x.prod.cat)}`, amt: -cost });
    if (x.fromPile > 0) { pile.units -= x.fromPile; pileUsedValue += x.fromPile * pile.uc; note.push({ k: 'pile', text: `用了囤货 ${x.fromPile} 份（还剩 ${pile.units} 份）。` }); }
    state.cash -= cost;
    x.avail = x.carry + x.buy;
    x.stock0 = x.avail;
    x.overnightShare = x.avail > 0 ? x.carry / x.avail : 0;
    // 库存成本（加权）
    x.invCost = x.carry * (x.prod.carryCost ?? x.uc) + x.fromPile * (pile ? pile.uc : 0) + paidUnits * x.uc;
    x.avgCost = x.avail > 0 ? x.invCost / x.avail : x.uc;
    x.quality = qualityOf(state, x.prod, fx, x.overnightShare);
    x.unitMin = 60 / serveRateOf(state, x.prod, fx);
    x.sold = 0; x.revenue = 0; x.queued = 0;
  }

  // ---- 2. 逐时段 ----
  const per = {}; // 每客群统计
  for (const g of SEG_IDS) per[g] = { pass: 0, interested: 0, arrive: 0, served: 0, balk: 0, soldout: 0, satSum: 0, hb: 0, regServed: 0, regLost: 0, newServed: 0, defect: 0, priceLost: 0, unaware: 0, toRival: 0, waitSum: 0 };
  const slotReports = [];
  const moments = [];
  const rivalDemand = {}; // rivalId -> {slotId: demand}
  const rivalsHere = state.world.rivals.filter((r) => r.alive && r.spotId === spot.id);
  let revenueCash = 0, revenue = 0, prepaidUsed = 0, platformFee = 0, extraUnitCost = 0, bundleRev = 0, bundleCost = 0, segExtra = 0;
  let ordersReport = [];
  const hbCases = { n: 0, bySeg: {} };

  const openSlots = SLOT_IDS.filter((sid) => state.slots.includes(sid) && !spot.closedSlots.includes(sid));
  const blocked = state.blockedSlots || {}; // 事件导致某时段无法营业（城管等）
  // 熟客在各营业时段的分配权重
  const regWeight = {};
  for (const g of SEG_IDS) {
    const ws = {};
    let tot = 0;
    for (const sid of openSlots) {
      const si = slotIndex(sid);
      let best = 0;
      for (const x of P) best = Math.max(best, CATEGORIES[x.prod.cat].slotFit[si] * (CATEGORIES[x.prod.cat].segFit[g] || 0));
      const wgt = SEGMENTS[g].appetite[si] * (spot.traffic[g][si] || 0) * best;
      ws[sid] = wgt; tot += wgt;
    }
    for (const sid of openSlots) ws[sid] = tot > 0 ? ws[sid] / tot : 0;
    regWeight[g] = ws;
  }

  for (const sid of openSlots) {
    const si = slotIndex(sid);
    const S = SLOTS[si];
    const srep = { slot: sid, ticks: [], served: 0, balk: 0, soldout: 0, arrive: 0, pass: 0, revenue: 0, maxQueue: 0, blocked: false };
    if (blocked[sid]) { srep.blocked = blocked[sid]; slotReports.push(srep); continue; }

    // 预订单（团餐）：开档前打包
    for (const od of fx.orders) {
      if (od.slot !== sid) continue;
      if (od.days && !od.days.includes(day)) continue;
      const x = P.find((y) => !od.cat || y.prod.cat === od.cat) || P[0];
      const give = Math.min(od.units, x.avail - x.sold);
      const amt = Math.round(give * od.price);
      x.sold += give; x.revenue += amt; revenue += amt; revenueCash += amt; srep.revenue += amt;
      per[od.seg || 'worker'].served += give;
      per[od.seg || 'worker'].satSum += give * (give >= od.units ? 0.72 : 0.3);
      ordersReport.push({ ...od, delivered: give, ok: give >= od.units, amt });
      moments.push({ slot: sid, tick: 0, kind: give >= od.units ? 'orderOk' : 'orderFail', seg: od.seg || 'worker', n: give, name: od.name });
    }

    // 各客群：需求分解
    const groups = []; // {g, pi, reg, exp, pool}
    for (const g of SEG_IDS) {
      const pass = trafficAt(state, spot, g, si, w);
      const interested = pass * SEGMENTS[g].appetite[si] * modMult(state, 'appetite', { spot: spot.id, seg: g, slot: sid });
      per[g].pass += pass; per[g].interested += interested; srep.pass += pass;
      const aware = clamp((state.aware[spot.id]?.[g] ?? START_AWARE) + (isShop ? 0.1 : 0), 0, 1);

      const cut = priceCutFor(fx, g, sid);
      const vP = P.map((x) => {
        if (x.avail <= 0) return -99;
        return utilityOf({
          cat: x.prod.cat, price: x.prod.price * (1 - cut), portion: x.prod.portion, rep: state.rep[g],
          visibleQ: fx.showQuality ? x.quality : null, utilAdd: playerUtilAdd(state, x.prod, g, fx),
        }, g, si, w.kind);
      });
      const vPref = P.map((x) => { // 反事实：按参考价卖
        if (x.avail <= 0) return -99;
        return utilityOf({
          cat: x.prod.cat, price: Math.min(x.prod.price * (1 - cut), segRefPrice(x.prod.cat, g)), portion: x.prod.portion, rep: state.rep[g],
          visibleQ: fx.showQuality ? x.quality : null, utilAdd: playerUtilAdd(state, x.prod, g, fx),
        }, g, si, w.kind);
      });
      const eP = vP.map(Math.exp);
      const sumP = eP.reduce((a, b) => a + b, 0);
      const sumPref = vPref.map(Math.exp).reduce((a, b) => a + b, 0);
      const e0 = Math.exp(spot.outside[si]);
      const rv = rivalsHere.filter((r) => r.slots.includes(sid)).map((r) => {
        const v = utilityOf(rivalOffer(state, r, g), g, si, w.kind);
        return { r, v, wgt: r.aware[g] * Math.exp(v) };
      });
      const sumR = rv.reduce((a, b) => a + b.wgt, 0);
      const denomWith = e0 + sumR + sumP;
      const denomWithout = e0 + sumR;

      // 熟客
      const R = state.regulars[g] || 0;
      let regVisit = R * SEGMENTS[g].visit * (regWeight[g][sid] || 0) * Math.min(1, (isWeekend(day) ? (spot.weekend[g] ?? 1) : 1)) * Math.min(1, w.traffic + (isShop ? 0.15 : 0) + 0.1);
      regVisit *= modMult(state, 'traffic', { spot: spot.id, seg: g, slot: sid }) < 0.5 ? 0.5 : 1;
      const bestRival = rv.reduce((m, x) => Math.max(m, x.v), -99);
      const bestP = Math.max(...vP);
      let stay = bestP <= -50 ? 0 : rv.length ? sigmoid(2.2 + bestP - bestRival) : 0.96;
      // 涨价冲击
      let shock = 0;
      for (const x of P) {
        const last = state.lastPrice[x.prod.cat];
        if (last && x.prod.price > last * 1.05) shock = Math.max(shock, (x.prod.price / last - 1) * SEGMENTS[g].pW * 2.2);
      }
      stay *= clamp(1 - shock, 0.2, 1);
      const regCome = regVisit * stay;
      per[g].defect += regVisit - regCome;

      const newPool = Math.max(0, interested - regVisit);
      let newDemand = newPool * aware * (sumP / denomWith);
      const refDemand = newPool * aware * (sumPref / (e0 + sumR + sumPref));
      per[g].priceLost += Math.max(0, refDemand - newDemand);
      per[g].unaware += newPool * (1 - aware) * (sumP / denomWith);
      // 对手需求 & 被对手抢走
      for (const x of rv) {
        const d = newPool * (aware * x.wgt / denomWith + (1 - aware) * x.wgt / denomWithout) + (regVisit - regCome) * 0.8 * (x.v === bestRival ? 1 : 0);
        rivalDemand[x.r.id] = rivalDemand[x.r.id] || {};
        rivalDemand[x.r.id][sid] = (rivalDemand[x.r.id][sid] || 0) + d;
        per[g].toRival += newPool * aware * x.wgt / denomWith;
      }
      const noise = Math.exp(rng.normal() * 0.1);
      newDemand *= noise;
      P.forEach((x, pi) => {
        if (sumP <= 0 || eP[pi] <= 0) return;
        const sh = eP[pi] / sumP;
        if (newDemand * sh > 0.01) groups.push({ g, pi, reg: false, exp: newDemand * sh, cut });
        if (regCome * sh > 0.01) groups.push({ g, pi, reg: true, exp: regCome * sh, cut });
      });
    }
    // 额外客源池（外卖/联名）
    for (const pool of fx.pools) {
      if (pool.slot && pool.slot !== sid) continue;
      if (pool.slots && !pool.slots.includes(sid)) continue;
      const g = pool.seg;
      P.forEach((x, pi) => {
        if (pool.cat && pool.cat !== x.prod.cat) return;
        if (x.avail <= 0) return;
        const v = utilityOf({
          cat: x.prod.cat, price: x.prod.price, portion: x.prod.portion, rep: state.rep[g],
          visibleQ: fx.showQuality ? x.quality : null, utilAdd: playerUtilAdd(state, x.prod, g, fx) + (pool.bonus || 0),
        }, g, si, pool.rainBoost ? null : w.kind);
        let size = pool.size * (pool.rainBoost && w.kind === 'rain' ? pool.rainBoost : 1) / (pool.slots ? pool.slots.length : 1);
        if (isWeekend(day) && pool.weekend != null) size *= pool.weekend;
        const d = size * 0.5 * Math.exp(v) / (Math.exp(v) + Math.exp(0.8)) / P.length;
        if (d > 0.01) groups.push({ g, pi, reg: false, exp: d, cut: 0, pool });
      });
    }

    // 对手需求溢出：先算对手容量（粗），溢出 40% 的人改来找你
    for (const r of rivalsHere) {
      if (!r.slots.includes(sid)) continue;
      const cap = rivalCap(r, sid);
      const d = rivalDemand[r.id]?.[sid] || 0;
      if (d > cap) {
        const spill = (d - cap) * 0.4;
        const tot = groups.filter((x) => !x.reg && !x.pool).reduce((s, x) => s + x.exp, 0);
        if (tot > 0) for (const gr of groups) if (!gr.reg && !gr.pool) gr.exp += spill * gr.exp / tot;
        srep.spill = (srep.spill || 0) + spill;
      }
    }

    // 逐 tick 排队
    const wts = bell(S.ticks);
    const queue = []; // {g,pi,reg,n,wait,cut,pool}
    let queueMin = 0;
    const tolBase = (g) => SEGMENTS[g].tol * (fx.tolMult[g] || 1) * (state.upgrades.seats ? 1.3 : 1) * (isShop ? 1.4 : 1);
    const serveGroup = (q, n) => {
      const x = P[q.pi];
      const g = q.g;
      const price = x.prod.price * (1 - (q.cut || 0));
      let unitRev = price;
      // 套餐
      if (fx.bundle) {
        const take = fx.bundle.take;
        unitRev += fx.bundle.addPrice * take;
        bundleRev += fx.bundle.addPrice * take * n;
        bundleCost += fx.bundle.addCost * take * n;
      }
      const amt = unitRev * n;
      x.sold += n; x.revenue += amt; revenue += amt; srep.revenue += amt; srep.served += n;
      if (q.pool && q.pool.feeRate) platformFee += amt * q.pool.feeRate;
      if (q.pool && q.pool.perUnit) extraUnitCost += q.pool.perUnit * n;
      if (fx.segCost[g]) segExtra += fx.segCost[g] * n;
      // 储值卡：熟客优先刷卡
      let cashPart = amt;
      if (q.reg && state.prepaid.balance > 0) {
        const use = Math.min(state.prepaid.balance, amt * 0.6);
        state.prepaid.balance -= use; prepaidUsed += use; cashPart -= use;
      }
      revenueCash += cashPart;
      // 满意度
      const Sg = SEGMENTS[g];
      const ref = segRefPrice(x.prod.cat, g);
      const tol = tolBase(g) * (q.pool ? 2.5 : 1);
      let sat = 0.55 + Sg.qSat * (x.quality - 60) / 100 + Sg.valueSat * clamp((ref - price) / ref, -0.6, 0.5)
        + Sg.portSat * PORTIONS[x.prod.portion].v - 0.15 * Math.min(2, q.wait / tol) ** 1.5 + (fx.sat[g] || 0);
      sat = clamp(sat, 0.02, 0.98);
      let hbRate = TIERS[x.prod.tier].heartburn + x.overnightShare * (CATEGORIES[x.prod.cat].style === 'batch' ? 0.03 : 0.01) + (x.prod.hbAdd || 0) + fx.hbAdd;
      hbRate *= modMult(state, 'heartburn', { cat: x.prod.cat });
      const hb = rng.round(n * hbRate);
      per[g].hb += hb; hbCases.n += hb; hbCases.bySeg[g] = (hbCases.bySeg[g] || 0) + hb;
      per[g].served += n; per[g].satSum += sat * (n - hb) + 0.05 * hb; per[g].waitSum += q.wait * n;
      if (q.reg) per[g].regServed += n; else per[g].newServed += n;
      return sat;
    };
    for (let t = 0; t < S.ticks; t++) {
      let arrivedT = 0, balkT = 0, soldoutT = 0;
      for (const gr of groups) {
        const n = rng.round(gr.exp * wts[t]);
        if (n <= 0) continue;
        const x = P[gr.pi];
        arrivedT += n; per[gr.g].arrive += n; srep.arrive += n;
        const left = x.avail - x.sold - x.queued;
        if (left <= 0) {
          soldoutT += n; per[gr.g].soldout += n; if (gr.reg) per[gr.g].regLost += n;
          continue;
        }
        const wait = queueMin / staff;
        const tol = tolBase(gr.g) * (gr.reg ? 1.3 : 1) * (gr.pool ? 2.5 : 1);
        const pb = sigmoid((wait - tol) / (0.3 * tol));
        let join = n - rng.round(n * pb);
        let so = 0;
        if (join > left) { so = join - left; join = left; }
        const bk = n - join - so;
        balkT += bk; per[gr.g].balk += bk; if (gr.reg) per[gr.g].regLost += bk + so;
        soldoutT += so; per[gr.g].soldout += so;
        if (join > 0) {
          queue.push({ g: gr.g, pi: gr.pi, reg: gr.reg, n: join, wait, cut: gr.cut, pool: gr.pool });
          x.queued += join; queueMin += join * x.unitMin;
        }
        if (bk > 0 && moments.length < 400) moments.push({ slot: sid, tick: t, kind: 'balk', seg: gr.g, n: bk, wait: Math.round(wait) });
      }
      // 服务
      let labor = 10 * staff;
      let servedT = 0;
      while (labor > 0.0001 && queue.length) {
        const q = queue[0];
        const x = P[q.pi];
        const can = Math.min(q.n, Math.floor(labor / x.unitMin + 1e-6));
        if (can <= 0) {
          // 小数劳动力：用概率完成 1 单，保证慢品类的期望速度正确
          if (rng.chance(labor / x.unitMin)) { finish(q, 1); }
          labor = 0; break;
        }
        finish(q, can);
        labor -= can * x.unitMin;
      }
      function finish(q, n) {
        const x = P[q.pi];
        const sat = serveGroup(q, n);
        q.n -= n; x.queued -= n; queueMin -= n * x.unitMin; servedT += n;
        if (moments.length < 400 && (t % 3 === 0 || sat < 0.35 || sat > 0.8)) moments.push({ slot: sid, tick: t, kind: q.reg ? 'regular' : sat > 0.72 ? 'happy' : sat < 0.4 ? 'unhappy' : 'buy', seg: q.g, n, sat });
        if (q.n <= 0) queue.shift();
      }
      if (queueMin < 0) queueMin = 0;
      const qLen = queue.reduce((s, q) => s + q.n, 0);
      srep.maxQueue = Math.max(srep.maxQueue, qLen);
      srep.balk += balkT; srep.soldout += soldoutT;
      if (soldoutT > 0) moments.push({ slot: sid, tick: t, kind: 'soldout', seg: null, n: soldoutT });
      srep.ticks.push({ arrive: arrivedT, served: servedT, queue: qLen, balk: balkT, soldout: soldoutT });
    }
    // 收尾：队里的人做完
    while (queue.length) {
      const q = queue.shift();
      q.wait += 3;
      const x = P[q.pi];
      serveGroup(q, q.n); x.queued -= q.n;
    }
    // 收摊前清货（当天最后一个营业时段）
    if (fx.clearance && sid === openSlots[openSlots.length - 1]) {
      for (const x of P) {
        const left = x.avail - x.sold;
        if (left <= 0 || CATEGORIES[x.prod.cat].spoil < 0.3) continue;
        // 降价清货：越狠卖得越多，上限受晚间客流约束
        const passAll = SEG_IDS.reduce((s, g) => s + trafficAt(state, spot, g, si, w), 0);
        const can = Math.min(left, Math.round(passAll * 0.03 * (0.5 + fx.clearance.pct * 2)));
        const n = Math.min(can, left);
        if (n > 0) {
          const amt = n * x.prod.price * (1 - fx.clearance.pct);
          x.sold += n; x.revenue += amt; revenue += amt; revenueCash += amt; srep.revenue += amt; srep.served += n;
          x.clearSold = n;
          per.neighbor.served += n; per.neighbor.satSum += n * 0.7; per.neighbor.newServed += n;
          moments.push({ slot: sid, tick: S.ticks - 1, kind: 'clearance', seg: 'neighbor', n });
        }
      }
    }
    slotReports.push(srep);
  }

  // ---- 3. 收入入账 ----
  revenue = Math.round(revenue); revenueCash = Math.round(revenueCash); prepaidUsed = Math.round(prepaidUsed);
  // 取整后保持 revenue = cash + prepaid
  revenueCash = revenue - prepaidUsed;
  if (revenueCash) ledger.push({ k: 'revenue', label: '营业收入（现金/扫码）', amt: revenueCash });
  state.cash += revenueCash;
  platformFee = Math.round(platformFee); extraUnitCost = Math.round(extraUnitCost); bundleCost = Math.round(bundleCost);
  if (platformFee) { ledger.push({ k: 'platform', label: '平台抽成', amt: -platformFee }); state.cash -= platformFee; }
  if (extraUnitCost) { ledger.push({ k: 'packing', label: '打包/配送耗材', amt: -extraUnitCost }); state.cash -= extraUnitCost; }
  if (bundleCost) { ledger.push({ k: 'bundle', label: '套餐加料成本', amt: -bundleCost }); state.cash -= bundleCost; }
  segExtra = Math.round(segExtra);
  if (segExtra) { ledger.push({ k: 'addon', label: '承诺的加料/赠送', amt: -segExtra }); state.cash -= segExtra; }

  // ---- 4. 库存：报废、残值、结转 ----
  let cogs = 0, wasteCost = 0, salvageIn = 0, invEnd = 0, invStart = 0;
  const prodReports = [];
  for (const x of P) {
    const C = CATEGORIES[x.prod.cat];
    invStart += x.carry * (x.prod.carryCost ?? x.uc);
    const left = x.avail - x.sold;
    let spoilRate = C.spoil * (state.upgrades.cooler ? 0.5 : 1);
    // 隔夜货不能再隔夜
    const spoiled = Math.min(left, Math.ceil(left * spoilRate - 1e-9));
    const keep = left - spoiled;
    const sv = Math.round(spoiled * C.salvage);
    cogs += x.sold * x.avgCost;
    wasteCost += spoiled * x.avgCost;
    salvageIn += sv;
    invEnd += keep * x.avgCost;
    x.prod.carry = keep; x.prod.carryCost = x.avgCost;
    x.prod.skillDays = (x.prod.skillDays || 0) + 1;
    state.lastPrice[x.prod.cat] = x.prod.price;
    prodReports.push({
      cat: x.prod.cat, price: x.prod.price, tier: x.prod.tier, portion: x.prod.portion, unitCost: x.uc,
      stock: x.stock0, bought: x.buy, carryIn: x.carry, sold: x.sold, left, spoiled, keep, salvage: sv,
      quality: Math.round(x.quality), revenue: Math.round(x.revenue), clearSold: x.clearSold || 0,
    });
  }
  if (salvageIn) { ledger.push({ k: 'salvage', label: '剩货处理（残值）', amt: salvageIn }); state.cash += salvageIn; }

  // ---- 5. 固定支出 ----
  const fc = fixedCostsToday(state, spot, fx, blocked);
  for (const e of fc.items) { ledger.push({ k: e.k, label: e.label, amt: -e.amt }); state.cash -= e.amt; }
  const units = P.reduce((s, x) => s + x.sold, 0);

  // ---- 6. 烧心赔付 ----
  let payout = 0;
  if (fx.guarantee && hbCases.n > 0) {
    payout = Math.round(hbCases.n * fx.guarantee.payout * 0.7); // 约七成会回来索赔
    ledger.push({ k: 'payout', label: `烧心包赔 ×${Math.round(hbCases.n * 0.7)}`, amt: -payout });
    state.cash -= payout;
  }

  // ---- 7. 口碑、熟客、知名度 ----
  const repBefore = { ...state.rep };
  const regBefore = { ...state.regulars };
  const segReports = {};
  let totalServed = 0, totalReg = 0;
  for (const g of SEG_IDS) {
    const Sg = SEGMENTS[g];
    const s = per[g];
    totalServed += s.served;
    const meanSat = s.served > 0 ? s.satSum / s.served : null;
    if (meanSat != null) {
      const target = clamp(50 + (meanSat - 0.55) * 140, 0, 100);
      state.rep[g] += Sg.alpha * (target - state.rep[g]) * Math.min(1, s.served / 15);
    }
    // 烧心：口碑直接受伤（传播力强的客群伤得重）
    // 一百个人里烧心一个，和十个人里烧心一个，传出去的分量不一样：卖得多时按比例稀释（最多稀释到三成）
    if (s.hb > 0) state.rep[g] -= Math.min(12, s.hb * Sg.wom * 1.1 * clamp(50 / Math.max(50, s.served), 0.3, 1));
    state.rep[g] = clamp(state.rep[g], 0, 100);

    // 熟客
    let R = state.regulars[g] || 0;
    const peak = Math.max(...spot.traffic[g].map((n, si) => n * Sg.appetite[si]));
    const cap = peak * 0.75;
    if (meanSat != null) {
      const gain = s.newServed * Sg.conv * clamp((meanSat - 0.36) / 0.4, 0, 1.3) * (1 - R / Math.max(1, cap));
      R += Math.max(0, gain);
      if (meanSat < 0.42) R -= s.regServed * 0.35 * (0.42 - meanSat) / 0.42;
    }
    R -= s.regLost * 0.18 * fx.churnMult; // 熟客白跑一趟
    R -= s.defect * 0.12; // 被对手拐走的，一部分不回来了
    R -= s.hb * Sg.wom * 1.5;
    R *= 1 - 0.015 * fx.churnMult; // 自然流失
    state.regulars[g] = clamp(R, 0, cap);
    totalReg += state.regulars[g];

    // 知名度
    const aw = state.aware[spot.id] = state.aware[spot.id] || {};
    const a0 = aw[g] ?? START_AWARE;
    const regShare = clamp(state.regulars[g] / Math.max(20, cap), 0, 1);
    let gainA = 0.09 + (state.upgrades.sign ? 0.06 : 0) + 0.3 * Sg.wom * regShare + (fx.aware[g] || 0) + (isShop ? 0.04 : 0);
    if (openSlots.length === 0) gainA = -0.03;
    aw[g] = clamp(a0 + (1 - a0) * gainA, 0.05, 1);

    segReports[g] = {
      pass: Math.round(s.pass), interested: Math.round(s.interested), arrive: s.arrive, served: s.served, balk: s.balk, soldout: s.soldout,
      sat: meanSat, hb: s.hb, regServed: s.regServed, newServed: s.newServed, defect: Math.round(s.defect),
      priceLost: Math.round(s.priceLost), unaware: Math.round(s.unaware), toRival: Math.round(s.toRival),
      avgWait: s.served > 0 ? s.waitSum / s.served : 0,
      rep0: repBefore[g], rep1: state.rep[g], reg0: regBefore[g] || 0, reg1: state.regulars[g],
    };
  }

  // ---- 8. 对手结算 ----
  const rivalReports = simulateRivals(state, rivalDemand, w, rng);

  // ---- 9. 汇总 ----
  const cashEnd = state.cash;
  const fixedTotal = fc.total;
  const otherCost = platformFee + extraUnitCost + bundleCost + payout + segExtra;
  const profit = Math.round(revenue - cogs - (wasteCost - salvageIn) - fixedTotal - otherCost);
  const report = {
    day, weather: w.id, spotId: spot.id, kind: state.kind, slots: openSlots,
    cashStart, cashEnd, revenue, revenueCash, prepaidUsed,
    cogs: Math.round(cogs), wasteCost: Math.round(wasteCost), salvage: salvageIn, fixed: fixedTotal, fixedItems: fc.items,
    other: otherCost, platformFee, payout, profit,
    invStart: Math.round(invStart), invEnd: Math.round(invEnd),
    pileUsed: Math.round(pileUsedValue), units, products: prodReports, segs: segReports, slotsR: slotReports, moments, ledger, notes: note,
    hb: hbCases.n, hbBySeg: hbCases.bySeg, regulars: Math.round(totalReg), served: totalServed,
    rivals: rivalReports, orders: ordersReport,
    pass: Math.round(SEG_IDS.reduce((s, g) => s + per[g].pass, 0)),
    interested: Math.round(SEG_IDS.reduce((s, g) => s + per[g].interested, 0)),
    balk: SEG_IDS.reduce((s, g) => s + per[g].balk, 0),
    soldout: SEG_IDS.reduce((s, g) => s + per[g].soldout, 0),
    priceLost: Math.round(SEG_IDS.reduce((s, g) => s + per[g].priceLost, 0)),
    unaware: Math.round(SEG_IDS.reduce((s, g) => s + per[g].unaware, 0)),
    toRival: Math.round(SEG_IDS.reduce((s, g) => s + per[g].toRival, 0)),
    defect: Math.round(SEG_IDS.reduce((s, g) => s + per[g].defect, 0)),
    staff, bundleRev: Math.round(bundleRev),
  };
  return report;
}

function shortUnit(cat) { return CATEGORIES[cat].unit.replace(/\(.*\)/, ''); }

export function fixedCostsToday(state, spot, fx, blocked = {}) {
  const items = [];
  const openSlots = SLOT_IDS.filter((sid) => state.slots.includes(sid) && !spot.closedSlots.includes(sid));
  if (state.kind === 'shop') {
    items.push({ k: 'rent', label: '店面租金', amt: state.shop.rent });
    items.push({ k: 'util', label: '水电燃气', amt: 45 });
  } else {
    let fee = 0;
    for (const sid of openSlots) fee += Math.round(spot.fee[slotIndex(sid)] * modMult(state, 'fee', { spot: spot.id }));
    if (fee) items.push({ k: 'rent', label: `摊位费（${openSlots.length} 个时段）`, amt: fee });
    if (openSlots.length) items.push({ k: 'util', label: '煤气/水/电瓶', amt: 12 + 6 * openSlots.length });
  }
  items.push({ k: 'living', label: '你自己的房租饭钱', amt: LIVING_COST });
  if (state.helpers > 0) {
    const wage = Math.round(state.helpers * (state.helperWage || HELPER_WAGE));
    items.push({ k: 'wage', label: `帮手工资 ×${state.helpers}`, amt: wage });
  }
  if (fx && fx.daily > 0) items.push({ k: 'policy', label: '活动/合作日常开支', amt: Math.round(fx.daily) });
  // 利息
  const interest = Math.round((state.debt.online || 0) * 0.006);
  if (interest > 0) items.push({ k: 'interest', label: '网贷利息', amt: interest });
  const interest2 = Math.round((state.debt.cousin || 0) * 0.003);
  if (interest2 > 0) items.push({ k: 'interest', label: '表哥借款利息', amt: interest2 });
  if (state.franchise && state.franchise.active) items.push({ k: 'franchise', label: '加盟管理费', amt: state.franchise.mgmtDaily });
  return { items, total: items.reduce((s, e) => s + e.amt, 0) };
}

// ---------- 对手 ----------
export function rivalCap(r, sid) {
  const C = CATEGORIES[r.cat];
  const hours = SLOTS[slotIndex(sid)].ticks / 6;
  return C.serveRate * hours * r.capMult * 0.75;
}
export function rivalUnitCost(r) {
  const C = CATEGORIES[r.cat];
  return C.baseCost * TIERS[r.tier].costMult * PORTIONS[r.portion].costMult * (r.costF || 1);
}

function simulateRivals(state, rivalDemand, w, rng) {
  const out = [];
  const day = state.day;
  for (const r of state.world.rivals) {
    if (!r.alive) continue;
    const spot = state.world.spots[r.spotId];
    const here = r.spotId === state.spotId;
    let sold = 0, demand = 0;
    for (const sid of r.slots) {
      if (spot.closedSlots.includes(sid)) continue;
      const si = slotIndex(sid);
      let d;
      if (here && rivalDemand[r.id]) d = rivalDemand[r.id][sid] || 0;
      else {
        // 不在玩家点位：同一套选择模型，只是没有玩家这个选项
        d = 0;
        const others = state.world.rivals.filter((o) => o.alive && o.spotId === r.spotId && o.slots.includes(sid));
        for (const g of SEG_IDS) {
          const pass = trafficAt(state, spot, g, si, w);
          const interested = pass * SEGMENTS[g].appetite[si];
          let denom = Math.exp(spot.outside[si]);
          let mine = 0;
          for (const o of others) {
            const v = utilityOf(rivalOffer(state, o, g), g, si, w.kind);
            const wg = o.aware[g] * Math.exp(v);
            denom += wg; if (o === r) mine = wg;
          }
          d += interested * mine / denom;
        }
      }
      d *= Math.exp(rng.normal() * 0.08);
      demand += d;
      sold += Math.min(d, rivalCap(r, sid)) * r.outlets ** 0.85;
    }
    sold = Math.round(sold);
    const promo = r.promo && r.promo.until >= day ? r.promo.pct : 0;
    const price = r.price * (1 - promo);
    const uc = rivalUnitCost(r);
    const revenue = Math.round(sold * price);
    const slotFee = r.slots.reduce((s, sid) => s + spot.fee[slotIndex(sid)], 0);
    const cost = Math.round(sold * uc * 1.08 + (r.fixed + slotFee) * r.outlets + (r.mktDaily || 0) + (r.debt > 0 ? r.debt * 0.004 : 0));
    const profit = revenue - cost;
    r.cash += profit;
    // 口碑：按其品质给出的期望满意度更新
    const q = TIERS[r.tier].quality + r.skill;
    const overload = demand > 0 ? clamp(demand / Math.max(1, sold) - 1, 0, 1) : 0;
    for (const g of SEG_IDS) {
      const Sg = SEGMENTS[g];
      const ref = segRefPrice(r.cat, g);
      let sat = 0.55 + Sg.qSat * (q - 60) / 100 + Sg.valueSat * clamp((ref - price) / ref, -0.6, 0.5) + Sg.portSat * PORTIONS[r.portion].v - 0.08 * overload;
      const hb = TIERS[r.tier].heartburn;
      const target = clamp(50 + (sat - 0.55) * 140, 0, 100) - hb * Sg.wom * 160; // 烧心的长期代价
      const vol = Math.min(1, sold / 40);
      r.rep[g] = clamp(r.rep[g] + Sg.alpha * 0.8 * (target - r.rep[g]) * vol, 0, 100);
      r.aware[g] = clamp(r.aware[g] + (1 - r.aware[g]) * (0.05 + (r.mktDaily ? 0.08 : 0)), 0, 1);
    }
    if (r.hype) r.hype = Math.max(0, r.hype - 0.12);
    r.history.push({ day, sold, revenue, profit, price: Math.round(price * 10) / 10, demand: Math.round(demand) });
    if (r.history.length > 10) r.history.shift();
    out.push({ id: r.id, name: r.name, sold, revenue, profit, price: Math.round(price * 10) / 10, here, cash: Math.round(r.cash), demand: Math.round(demand) });
  }
  return out;
}

// 某天的"客流系数"：用于按天气/周末调整备货建议。useForecast=true 时用天气预报而不是真实天气。
export function demandFactor(state, day, useForecast = false) {
  const spot = state.world.spots[state.spotId];
  const wid = (useForecast ? state.world.forecast[day] : state.world.weather[day]) || 'sunny';
  const w = WEATHERS[wid];
  const saveDay = state.day;
  state.day = day;
  let tot = 0;
  for (const sid of state.slots) {
    if (spot.closedSlots.includes(sid)) continue;
    const si = slotIndex(sid);
    for (const g of SEG_IDS) {
      let best = 0;
      for (const p of state.products) {
        const C = CATEGORIES[p.cat];
        best = Math.max(best, C.slotFit[si] * (C.segFit[g] || 0) * (w.kind ? (C.weather[w.kind] || 1) : 1));
      }
      tot += trafficAt(state, spot, g, si, w) * SEGMENTS[g].appetite[si] * Math.min(1.5, best) ** 1.6;
    }
  }
  state.day = saveDay;
  return tot;
}

// ---------- 供观察/顾问/机器人使用的"预估" ----------
// 不改状态，给出某点位某品类在当前世界下的成熟期理论日销（用于观察小游戏的对照与机器人）
export function estimatePotential(state, spotId, catId, opts = {}) {
  const spot = state.world.spots[spotId];
  const C = CATEGORIES[catId];
  const w = WEATHERS.sunny;
  const price = opts.price ?? C.refPrice;
  const rep = opts.rep ?? 55;
  const aware = opts.aware ?? 0.6;
  const res = {};
  for (const sid of SLOT_IDS) {
    if (spot.closedSlots.includes(sid)) { res[sid] = 0; continue; }
    const si = slotIndex(sid);
    let d = 0;
    const rv = state.world.rivals.filter((r) => r.alive && r.spotId === spotId && r.slots.includes(sid));
    for (const g of SEG_IDS) {
      let pass = spot.traffic[g][si] || 0;
      const interested = pass * SEGMENTS[g].appetite[si];
      const v = utilityOf({ cat: catId, price, portion: 'std', rep, visibleQ: null, utilAdd: 0 }, g, si, w.kind);
      let denom = Math.exp(spot.outside[si]) + Math.exp(v);
      for (const r of rv) denom += r.aware[g] * Math.exp(utilityOf(rivalOffer(state, r, g), g, si, w.kind));
      d += interested * aware * Math.exp(v) / denom;
    }
    const cap = C.serveRate * (SLOTS[si].ticks / 6) * 0.7;
    res[sid] = Math.round(Math.min(d, cap));
  }
  return res;
}
