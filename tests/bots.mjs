// 策略机器人：用于平衡测试。每个机器人 = 开局选择 + 每日调整规则。
import { CATEGORIES, SEG_IDS, SLOT_IDS } from '../public/js/engine/data.js';
import * as G from '../public/js/engine/game.js';
import * as F from '../public/js/engine/flow.js';
import { catScoreAtSpot, bestSlotsFor } from '../public/js/engine/world.js';
import { estimatePotential } from '../public/js/engine/sim.js';

// 通用：按昨天的需求备货（newsvendor 的朴素版）
export function restock(state, safety = 1.1) {
  state.products.forEach((prod) => { prod.stock = Math.round(G.suggestStock(state, prod) * safety / 1.06); });
}

function bestCombo(state, cats) {
  let best = null;
  for (const sid of state.world.spotOrder) {
    for (const c of cats) {
      const est = estimatePotential(state, sid, c, { aware: 0.7, rep: 60 });
      const C = CATEGORIES[c];
      const slots = bestSlotsFor(c, state.world.spots[sid], C.effort >= 2 ? 1 : 2);
      const units = slots.reduce((s, x) => s + est[x], 0);
      const fee = slots.reduce((s, x) => s + state.world.spots[sid].fee[SLOT_IDS.indexOf(x)], 0);
      const score = units * (C.refPrice - C.baseCost) - fee - C.setup / 20;
      if (!best || score > best.score) best = { sid, c, score };
    }
  }
  return best;
}

export const BOTS = {
  // 什么都不调：标准料标准价，按昨天销量备货
  baseline: {
    name: '佛系默认',
    start(state) { const b = bestCombo(state, Object.keys(CATEGORIES)); F.begin(state, b.sid, b.c, 80); },
    daily(state) { restock(state, 1.1); },
  },
  lowprice: {
    name: '低价走量',
    start(state) { const b = bestCombo(state, ['baozi', 'hefan', 'jianbing']); F.begin(state, b.sid, b.c, 80); },
    daily(state) {
      const p = state.products[0]; p.tier = 'cheap'; p.price = Math.round(CATEGORIES[p.cat].refPrice * 0.8 * 2) / 2;
      restock(state, 1.15);
      if (state.day === 6 && state.cash > 3000) G.buyUpgrade(state, 'stove');
      if (state.day === 10 && state.cash > 4000 && state.helpers === 0) G.hireHelper(state);
    },
  },
  efficient: {
    name: '低价高效率(标准料)',
    start(state) { const b = bestCombo(state, ['baozi', 'hefan', 'jianbing', 'zhujiao']); F.begin(state, b.sid, b.c, 80); },
    daily(state) {
      const p = state.products[0]; p.tier = 'std'; p.price = Math.round(CATEGORIES[p.cat].refPrice * 0.88 * 2) / 2;
      restock(state, 1.12);
      if (state.day === 3 && state.cash > 3000) G.buyUpgrade(state, 'stove');
      if (state.day === 5 && state.cash > 2000) G.buyUpgrade(state, 'sign');
      const last = state.reports[state.reports.length - 1];
      if (last && last.balk > last.served * 0.15 && state.cash > 4000 && state.helpers < 1) G.hireHelper(state);
    },
  },
  quality: {
    name: '良心高质',
    start(state) { const b = bestCombo(state, ['zhujiao', 'baozi', 'jianbing', 'milktea']); F.begin(state, b.sid, b.c, 80); },
    daily(state) {
      const p = state.products[0]; p.tier = 'good'; p.price = Math.round(CATEGORIES[p.cat].refPrice * 1.15 * 2) / 2;
      restock(state, 1.08);
      if (state.day === 5 && state.cash > 2500) G.buyUpgrade(state, 'sign');
    },
  },
  qualityCheapPrice: {
    name: '良心料+低价(赔本赚吆喝)',
    start(state) { const b = bestCombo(state, ['zhujiao', 'baozi', 'hefan']); F.begin(state, b.sid, b.c, 80); },
    daily(state) {
      const p = state.products[0]; p.tier = 'good'; p.portion = 'big'; p.price = Math.round(CATEGORIES[p.cat].refPrice * 0.8 * 2) / 2;
      restock(state, 1.1);
    },
  },
  greedy: {
    name: '黑心高价',
    start(state) { const b = bestCombo(state, Object.keys(CATEGORIES)); F.begin(state, b.sid, b.c, 80); },
    daily(state) {
      const p = state.products[0]; p.tier = 'cheap'; p.portion = 'small'; p.price = Math.round(CATEGORIES[p.cat].refPrice * 1.3 * 2) / 2;
      restock(state, 1.1);
    },
  },
  expander: {
    name: '盲目扩张',
    start(state) { const b = bestCombo(state, Object.keys(CATEGORIES)); F.begin(state, b.sid, b.c, 80); },
    daily(state) {
      restock(state, 1.3);
      if (state.day === 2) { G.hireHelper(state); G.hireHelper(state); }
      if (state.day === 4 && state.kind !== 'shop') {
        const q = G.shopQuote(state, state.spotId, 'flagship');
        const need = q.upfront - state.cash + 1000;
        if (need > 0) { G.takeLoan(state, 'family', 8000); G.takeLoan(state, 'online', need); }
        G.openShop(state, 'flagship');
      }
    },
  },
  smart: {
    name: '精明经营',
    start(state) { const b = bestCombo(state, Object.keys(CATEGORIES)); F.begin(state, b.sid, b.c, 80); },
    daily(state) {
      const p = state.products[0];
      const spot = state.world.spots[state.spotId];
      // 按主力客群选档次与价格
      let main = 'commuter', best = 0;
      for (const g of SEG_IDS) { const t = Math.max(...spot.traffic[g]); if (t * (CATEGORIES[p.cat].segFit[g] || 0) > best) { best = t * (CATEGORIES[p.cat].segFit[g] || 0); main = g; } }
      if (main === 'commuter') { p.tier = 'std'; p.price = CATEGORIES[p.cat].refPrice; }
      else if (main === 'office' || main === 'night') { p.tier = 'good'; p.price = Math.round(CATEGORIES[p.cat].refPrice * 1.2 * 2) / 2; }
      else if (main === 'worker') { p.tier = 'std'; p.portion = 'big'; p.price = Math.round(CATEGORIES[p.cat].refPrice * 0.95 * 2) / 2; }
      else { p.tier = 'good'; p.price = CATEGORIES[p.cat].refPrice; }
      restock(state, 1.1);
      const last = state.reports[state.reports.length - 1];
      if (last && last.balk > last.served * 0.15 && state.cash > 3000 && !state.upgrades.stove) G.buyUpgrade(state, 'stove');
      if (last && last.balk > last.served * 0.2 && state.cash > 4000 && state.upgrades.stove && state.helpers < 1) G.hireHelper(state);
      if (state.day === 4 && state.cash > 2000) G.buyUpgrade(state, 'sign');
      if (CATEGORIES[p.cat].spoil >= 0.4 && state.day === 7 && state.cash > 3000) G.buyUpgrade(state, 'cooler');
    },
  },
};
for (const c of Object.keys(CATEGORIES)) {
  BOTS['cat_' + c] = {
    name: '默认·' + CATEGORIES[c].name,
    start(state) { const b = bestCombo(state, [c]); F.begin(state, b.sid, b.c, 80); },
    daily(state) { restock(state, 1.1); },
  };
}

// 场景选择策略：prudent 谨慎 / yes 来者不拒 / no 一律拒绝 / first 永远第一个
const PRUDENT = {
  supplier: 'b', franchise: 'b', qr: 'a', chengguan: 'a', storm: 'a', inspection: 'a', complaint: 'b', helper_raise: 'a', cousin: 'd',
  landlord: 'b', hao_pitch: 'b', hao_video: 'a', big_order: 'b', weird_dish: 'a', price_war: 'b', rival_sale: 'stove', festival: 'a',
  z_first: 'a', z_order: 'a', z_payday: 'a', z_contract: 'a', l_first: 'a', l_hygiene: 'a', l_order: 'a', l_light: 'a', w_first: 'b', w_oil: 'a',
  w_heartburn: 'a', w_dance: 'a', m_first: 'a', m_weird: 'a', m_student_price: 'c', k_first: 'a', k_drunk: 'a',
};
export function chooseOption(scene, mode = 'prudent', state) {
  const opts = scene.options.filter((o) => !o.disabled);
  if (!opts.length) return scene.options[0].id;
  const has = (id) => opts.find((o) => o.id === id);
  if (mode === 'first') return opts[0].id;
  if (mode === 'last') return opts[opts.length - 1].id;
  if (mode === 'yes') return opts[0].id;
  if (mode === 'no') return (has('d') || has('c') || opts[opts.length - 1]).id;
  if (mode === 'random') return opts[Math.floor((state.day * 7 + scene.id.length * 13) % opts.length)].id;
  // 调查过的加盟：真相好就签，否则拒
  if (scene.id === 'franchise' && state.flags.franchiseChecked) return has('d').id;
  if (scene.id === 'supplier' && state.flags.supplierSeen) return (state.world.truths.supplier.nearExpiry ? has('c') : has('a') || has('c')).id;
  const want = PRUDENT[scene.id];
  return (has(want) || opts[0]).id;
}

export function playBot(seed, botId, opts = {}) {
  const bot = BOTS[botId];
  const mode = opts.mode || bot.mode || 'prudent';
  const state = F.start(seed);
  bot.start(state);
  // bot.start 调了 chooseStart；补上顾客与事件排期
  const trace = []; const scenes = [];
  let guard = 0;
  const runScenes = (scene) => {
    let local = 0;
    while (scene && guard++ < 800 && local++ < 8) {
      const opt = chooseOption(scene, mode, state);
      scenes.push({ day: state.day, id: scene.id, opt });
      const res = F.resolveScene(state, scene, opt);
      if (opts.onScene) opts.onScene(state, scene, opt, res);
      scene = res.next || null;
    }
  };
  while (state.phase !== 'ended') {
    const m = F.morning(state);
    runScenes(m.scene);
    bot.daily(state);
    const o = F.open(state);
    trace.push(o.report);
    if (opts.onDay) opts.onDay(state, o.report, o);
    runScenes(o.scene);
    const n = F.night(state);
    if (opts.advisor !== false && n.invite) F.startAdvisor(state);
    if (state.cash < 0) {
      const room = G.loanRoom(state);
      if (room.family > 0) G.takeLoan(state, 'family', Math.min(room.family, -state.cash + 1500));
      if (state.cash < 0 && room.online > 0 && !opts.noOnline) G.takeLoan(state, 'online', Math.min(room.online, -state.cash + 1500));
    }
    if (opts.night) opts.night(state);
    const a = F.advance(state);
    if (a.ended) return { state, trace, scenes, ending: a.ending };
  }
  return { state, trace, scenes, ending: F.buildEnding(state) };
}
