// AI 经营对手：有自己的现金、成本、定位和策略；和玩家用同一套顾客选择模型抢客。
// 每晚：引擎列出"合法动作"→ 决策器（启发式；AI 模式下可由模型从合法动作里挑）→ 引擎执行。
// 对手不会无限资金，也不会无条件针对玩家：进驻、降价、退出都由其自身账目触发。
import { rngFor, clamp } from './rng.js';
import { CATEGORIES, TIERS, SEG_IDS, UPGRADES } from './data.js';
import { RIVAL_TYPES, makeRival, bestSlotsFor, catScoreAtSpot } from './world.js';
import { rivalUnitCost, rivalCap } from './sim.js';
import { story, cashMove, buyAsset } from './game.js';

const r2 = (x) => Math.round(x * 2) / 2;
const avg = (arr, f) => (arr.length ? arr.reduce((s, x) => s + f(x), 0) / arr.length : 0);

export function rivalsAt(state, spotId = state.spotId) {
  return state.world.rivals.filter((r) => r.alive && r.spotId === spotId);
}

function recent(r, n = 3) { return r.history.slice(-n); }
function playerRecentProfit(state, n = 3) { return avg(state.history.slice(-n), (h) => h.profit); }
function playerPriceFor(state, cat) {
  const p = state.products.find((x) => x.cat === cat);
  return p ? p.price : null;
}

// ---------- 合法动作 ----------
export function legalActions(state, r) {
  const C = CATEGORIES[r.cat];
  const acts = [{ id: 'hold', label: '维持现状' }];
  const floor = r2(Math.max(rivalUnitCost(r) * 1.12, C.refPrice * 0.45));
  const truce = r.truce && r.truce.until >= state.day;
  const minP = truce ? Math.max(floor, r2(C.refPrice * r.truce.floorF)) : floor;
  if (r.price - 0.5 >= minP) acts.push({ id: 'price_down', label: `降价到 ${r.price - 0.5}`, price: r.price - 0.5 });
  if (r.price - 1.5 >= minP && C.refPrice >= 10) acts.push({ id: 'price_down2', label: `大幅降价到 ${r.price - 1.5}`, price: r.price - 1.5 });
  if (r.price + 0.5 <= C.refPrice * 1.6) acts.push({ id: 'price_up', label: `涨价到 ${r.price + 0.5}`, price: r.price + 0.5 });
  if (!truce && !(r.promo && r.promo.until >= state.day) && r.cash > 4000 && (r.promoCount || 0) < 2) acts.push({ id: 'promo', label: '半价/大促三天', pct: r.type === 'chain' ? 0.25 : 0.4, days: 3 });
  if (r.cash > 3500 && !r.mktDaily) acts.push({ id: 'marketing', label: '砸钱做营销', cost: 1500 });
  if (r.tier !== 'good' && r.cash > 5000) acts.push({ id: 'tier_up', label: '升级食材' });
  if (r.tier !== 'cheap') acts.push({ id: 'tier_down', label: '换便宜料' });
  if (r.cash > 7000 && r.outlets < 4) acts.push({ id: 'expand', label: '再开一个摊' });
  if (r.outlets > 1) acts.push({ id: 'shrink', label: '关掉一个摊' });
  if (!RIVAL_TYPES[r.type].spots || true) {
    for (const sid of state.world.spotOrder) {
      if (sid === r.spotId) continue;
      if (RIVAL_TYPES[r.type].spots && !RIVAL_TYPES[r.type].spots.includes(sid)) continue;
      if (catScoreAtSpot(r.cat, state.world.spots[sid]) <= 0) continue;
      acts.push({ id: 'move_' + sid, label: `搬去${state.world.spots[sid].name}`, spot: sid });
    }
  }
  acts.push({ id: 'exit', label: '收摊不干了' });
  return acts;
}

// ---------- 启发式决策 ----------
export function chooseAction(state, r) {
  const rng = rngFor(state.seed, 'rival', state.day, r.id);
  const acts = legalActions(state, r);
  const has = (id) => acts.find((a) => a.id === id);
  const C = CATEGORIES[r.cat];
  const hist = recent(r);
  const prof = avg(hist, (h) => h.profit);
  const sold = avg(hist, (h) => h.sold);
  const cap = r.slots.reduce((s, sid) => s + rivalCap(r, sid), 0) * r.outlets;
  const util = cap > 0 ? sold / cap : 0;
  const here = r.spotId === state.spotId;
  const pPrice = playerPriceFor(state, r.cat);
  const day = state.day;

  // 破产线
  if (r.cash < 0) {
    if (r.outlets > 1 && has('shrink')) return { ...has('shrink'), why: '现金见底，砍掉一个摊' };
    if (r.type === 'kuozhang' && !r.borrowed) return { id: 'borrow', label: '借钱续命', why: '"这是战略性亏损"' };
    return { ...has('exit'), why: '撑不下去了' };
  }
  if (hist.length >= 3 && prof < -150 && r.cash < 2500 && r.type !== 'chain') {
    if (r.outlets > 1) return { ...has('shrink'), why: '亏得太快' };
  }

  switch (r.type) {
    case 'juanwang': {
      // 看到别处有人排长队、赚得多，就搬过去抄作业（仅当自己这边不赚钱或对方明显更赚）
      if (!here && day >= 4 && day <= 16 && !r.movedIn) {
        const pp = playerRecentProfit(state);
        const crowd = rivalsAt(state).length;
        const sameCatOk = catScoreAtSpot(state.products[0].cat, state.world.spots[state.spotId]) > 0;
        if (pp > Math.max(180, prof * 1.3) && crowd < 2 && sameCatOk && rng.chance(0.55)) {
          return { id: 'copy_player', label: '搬到玩家对面卖同款', why: `看你那儿天天排队，日赚 ${Math.round(pp)}，比他自己强` };
        }
      }
      if (r.cash < 4500 && has('price_up')) return { ...has('price_up'), why: '卷不动了，回点血' };
      if (here && pPrice != null && r.price > pPrice * 0.85) {
        const a = has('price_down2') || has('price_down');
        if (a && a.price >= rivalUnitCost(r) * 1.12) return { ...a, why: '必须比你便宜' };
      }
      if (util < 0.55 && has('promo') && r.cash > 6000 && rng.chance(0.5)) return { ...has('promo'), why: '人不够多，开大' };
      if (util > 0.92 && has('price_up') && rng.chance(0.3)) return { ...has('price_up'), why: '卖断货了，试着涨五毛' };
      break;
    }
    case 'chef': {
      if (util > 0.9 && has('price_up') && rng.chance(0.4)) return { ...has('price_up'), why: '做不过来，涨价筛客' };
      if (util < 0.35 && has('price_down') && r.price > C.refPrice && rng.chance(0.35)) return { ...has('price_down'), why: '曲高和寡，放下一点身段' };
      break;
    }
    case 'wanghong': {
      if (has('marketing') && day % 6 === (r.id.charCodeAt(1) % 6) && r.cash > 5000) return { ...has('marketing'), why: '流量就是生命' };
      if (util > 0.85 && has('price_up') && rng.chance(0.4)) return { ...has('price_up'), why: '火了就涨' };
      if (prof < 0 && has('promo') && rng.chance(0.3)) return { ...has('promo'), why: '数据不好看，做活动冲一波' };
      break;
    }
    case 'chain': {
      if (here && pPrice != null && util < 0.5 && has('promo') && rng.chance(0.35)) return { ...has('promo'), why: '总部下发了促销任务' };
      break;
    }
    case 'shuren': {
      if (util > 0.95 && has('price_up') && rng.chance(0.15)) return { ...has('price_up'), why: '十一年没涨了，涨五毛' };
      break;
    }
    case 'kuozhang': {
      if (has('expand') && day >= 3 && day % 5 === 3 && r.outlets < 4) return { ...has('expand'), why: '"规模就是护城河"' };
      if (r.cash < 6000 && !r.borrowed && r.outlets >= 2) return { id: 'borrow', label: '借钱扩张', why: '"现金流紧张是暂时的"' };
      break;
    }
  }
  // 通用：长期亏损且别处更好 → 搬家；连续亏损 → 退出
  if (hist.length >= 3 && prof < -80 && day >= 6 && r.type !== 'chain' && r.type !== 'shuren') {
    const moves = acts.filter((a) => a.id.startsWith('move_'));
    if (moves.length && rng.chance(0.25)) {
      const m = rng.pick(moves);
      return { ...m, why: '这边不行，换个地方试试' };
    }
  }
  return { ...has('hold'), why: '' };
}

// ---------- 执行 ----------
export function applyAction(state, r, act) {
  const C = CATEGORIES[r.cat];
  const here = r.spotId === state.spotId;
  const news = [];
  const say = (text, kind = 'rival') => news.push({ rid: r.id, name: r.name, emoji: r.emoji, text, kind, here, why: act.why });
  switch (true) {
    case act.id === 'hold': break;
    case act.id === 'price_down' || act.id === 'price_down2' || act.id === 'price_up': {
      const old = r.price; r.price = act.price;
      if (here) say(`${r.name}把${C.name}从 ${old} 元${act.id === 'price_up' ? '涨' : '降'}到了 ${r.price} 元。`);
      break;
    }
    case act.id === 'promo': {
      r.promo = { until: state.day + act.days, pct: act.pct }; r.promoCount = (r.promoCount || 0) + 1;
      const label = act.pct >= 0.4 ? '全场半价' : '第二份半价';
      r.promo.label = label;
      r.log.push({ day: state.day, text: `做了 ${act.days} 天"${label}"` });
      if (here) { say(`${r.name}挂出横幅："${label}，连搞 ${act.days} 天！"`, 'promo'); story(state, '⚔️', `${r.name}在你对面搞"${label}"。`); }
      break;
    }
    case act.id === 'marketing': {
      r.cash -= act.cost; r.hype = (r.hype || 0) + 0.9;
      for (const g of SEG_IDS) r.aware[g] = clamp(r.aware[g] + 0.15, 0, 1);
      if (here) say(`${r.name}请了三个博主来拍视频，摊前挤满了举手机的人。`, 'promo');
      break;
    }
    case act.id === 'tier_up': { r.tier = r.tier === 'cheap' ? 'std' : 'good'; if (here) say(`${r.name}换了更好的食材。`); break; }
    case act.id === 'tier_down': { r.tier = r.tier === 'good' ? 'std' : 'cheap'; if (here) say(`听说${r.name}悄悄换了便宜料。`); break; }
    case act.id === 'expand': {
      r.cash -= 5000; r.outlets += 1; r.skill -= 3;
      r.log.push({ day: state.day, text: `开了第 ${r.outlets} 个摊` });
      say(`${r.name}又开了一个摊，现在一共 ${r.outlets} 个。朋友圈文案："布局全城，只是开始。"`, 'expand');
      break;
    }
    case act.id === 'shrink': { r.outlets -= 1; r.cash += 1500; say(`${r.name}关掉了一个摊。`, 'expand'); break; }
    case act.id === 'borrow': {
      r.borrowed = true; r.debt += 10000; r.cash += 10000;
      say(`${r.name}借了十万——哦不，一万。他管这叫"A 轮融资"。`, 'expand');
      break;
    }
    case act.id === 'copy_player': {
      const pc = state.products[0].cat;
      const old = state.world.spots[r.spotId].name;
      r.spotId = state.spotId; r.cat = pc; r.movedIn = state.day; r.joinedDay = state.day;
      const spot = state.world.spots[r.spotId];
      r.slots = bestSlotsFor(pc, spot, 2);
      r.price = r2(Math.max(rivalUnitCost(r) * 1.15, Math.min(state.products[0].price * 0.82, CATEGORIES[pc].refPrice * 0.82)));
      for (const g of SEG_IDS) { r.rep[g] = 46; r.aware[g] = 0.4; }
      say(`${r.name}把摊子从${old}挪到了你正对面，卖的也是${CATEGORIES[pc].name}，${r.price} 元。`, 'enter');
      story(state, '👀', `${r.name}看你生意好，搬到对面卖同款${CATEGORIES[pc].name}，便宜 ${Math.max(0, state.products[0].price - r.price)} 元。`);
      break;
    }
    case act.id.startsWith('move_'): {
      const wasHere = here;
      r.spotId = act.spot; r.joinedDay = state.day;
      r.slots = bestSlotsFor(r.cat, state.world.spots[act.spot], C.effort >= 2 ? 1 : 2);
      for (const g of SEG_IDS) { r.aware[g] = Math.min(r.aware[g], 0.45); }
      const nowHere = r.spotId === state.spotId;
      if (wasHere) news.push({ rid: r.id, name: r.name, emoji: r.emoji, text: `${r.name}收拾东西搬走了，去了${state.world.spots[act.spot].name}。`, kind: 'leave', here: true, why: act.why });
      else if (nowHere) { news.push({ rid: r.id, name: r.name, emoji: r.emoji, text: `${r.name}搬到了你这边，卖${C.name}，${r.price} 元。`, kind: 'enter', here: true, why: act.why }); }
      break;
    }
    case act.id === 'exit': {
      r.alive = false; r.exitDay = state.day;
      news.push({ rid: r.id, name: r.name, emoji: r.emoji, text: `${r.name}收摊不干了。${r.outlets > 1 ? `${r.outlets} 个摊一夜之间全撤了。` : ''}`, kind: 'exit', here, why: act.why });
      story(state, '🪦', `${r.name}（${r.title}）退出了${state.world.districtName}。`);
      // 设备转让机会
      state.events.queue.push({ day: state.day + 1, id: 'rival_sale', data: { rid: r.id } });
      break;
    }
    default: break;
  }
  if (r.mktDaily && state.day >= r.mktUntil) r.mktDaily = 0;
  return news;
}

// 每晚调用。decisions 可由 AI 提供：{rivalId: actionId}（必须在合法动作内，否则回退启发式）
export function rivalsNight(state, decisions = {}) {
  const news = [];
  for (const r of state.world.rivals) {
    if (!r.alive) continue;
    let act = null;
    const legal = legalActions(state, r);
    const d = decisions[r.id];
    if (d) {
      const found = legal.find((a) => a.id === d.id);
      if (found) act = { ...found, why: d.why || '', line: d.line, src: 'ai' };
    }
    if (!act) act = chooseAction(state, r);
    if (act.id === 'copy_player' || act.id === 'borrow') { /* 仅启发式可产出的特殊动作 */ }
    const n = applyAction(state, r, act);
    for (const x of n) { if (act.line) x.line = act.line; news.push(x); }
    // 休战到期
    if (r.truce && r.truce.until < state.day) r.truce = null;
  }
  // 中期竞争：如果你赚钱而对面没人，会有新人进场（市场规律，不是针对）
  maybeNewcomer(state, news);
  return news;
}

function maybeNewcomer(state, news) {
  if (state.flags.newcomerDone) return;
  if (state.day < 6 || state.day > 14) return;
  if (rivalsAt(state).length >= 1) { if (state.day >= 9) state.flags.newcomerDone = true; return; }
  const pp = avg(state.history.slice(-3), (h) => h.profit);
  if (pp < 220) return;
  const rng = rngFor(state.seed, 'newcomer', state.day);
  if (!rng.chance(0.4)) return;
  const used = new Set(state.world.rivals.map((r) => r.type));
  const cands = ['juanwang', 'wanghong', 'kuozhang', 'chef'].filter((t) => !used.has(t));
  const type = cands.length ? rng.pick(cands) : 'juanwang';
  const pc = state.products[0].cat;
  const spot = state.world.spots[state.spotId];
  const r = makeRival(type, state.spotId, pc, spot, state.world.rivals.length);
  if (used.has(type)) { r.name = rng.pick(['孙老板', '小马哥', '胖姐']); }
  r.joinedDay = state.day; r.movedIn = state.day;
  for (const g of SEG_IDS) { r.aware[g] = Math.min(r.aware[g], 0.4); }
  state.world.rivals.push(r);
  state.flags.newcomerDone = true;
  news.push({ rid: r.id, name: r.name, emoji: r.emoji, text: `你对面新支了个摊：${r.name}（${r.title}），也卖${CATEGORIES[pc].name}，${r.price} 元。`, kind: 'enter', here: true, why: `这条街上你日赚 ${Math.round(pp)} 的事，藏不住` });
  story(state, '👀', `生意好了就有人跟：${r.name}在对面开卖同款，${r.price} 元。`);
}

// ---------- 玩家与对手的交涉 ----------
export function dealOptions(state, r) {
  const C = CATEGORIES[r.cat];
  const opts = [];
  const sameCat = state.products.some((p) => p.cat === r.cat);
  opts.push({ id: 'treat', label: '请他吃顿饭，套套近乎', hint: '花 80 元；关系 +，能打听到点东西', cost: 80 });
  if (sameCat && !(r.truce && r.truce.until >= state.day)) opts.push({ id: 'truce', label: '谈价格休战（7 天都不低于参考价九折）', hint: '他答不答应看他的账本和你们的关系' });
  if (!sameCat) opts.push({ id: 'combo', label: `联名套餐：你的${CATEGORIES[state.products[0].cat].name} + 他的${C.name}`, hint: '双方互相带客；每单各让 1 元' });
  if (r.cash < 5000 || r.type === 'shuren') opts.push({ id: 'buyout', label: '提出盘下他的摊子', hint: '他缺钱或想退才会卖' });
  if (r.tier === 'cheap' || r.revealed) opts.push({ id: 'report', label: '匿名举报他用料有问题', hint: '如果他真有问题会被查；如果被他知道是你…' });
  return opts;
}

export function resolveDeal(state, r, optId) {
  const rng = rngFor(state.seed, 'deal', state.day, r.id, optId);
  const C = CATEGORIES[r.cat];
  const hist = recent(r);
  const prof = avg(hist, (h) => h.profit);
  const lines = []; const fx = [];
  const L = (who, t) => lines.push([who, t]);
  switch (optId) {
    case 'treat': {
      if (state.cash < 80) { L('sys', '你摸了摸口袋，算了。'); break; }
      cashMove(state, 'expense', `请${r.name}吃饭`, -80);
      r.relation = clamp(r.relation + 15, -100, 100); r.revealed = true;
      const tips = {
        juanwang: `我跟你说实话，我一份只赚 ${Math.max(0.3, r.price - rivalUnitCost(r)).toFixed(1)} 块。我也不想卷，可我只会这个。`,
        chef: '手艺这东西，急不得。你那个火候……算了，吃饭吃饭。',
        wanghong: '产品？产品不重要。重要的是让人觉得不来打卡就落伍了。',
        chain: '我就是个店长。总部让促销我就促销，亏了算我的，赚了算总部的。',
        shuren: '做街坊生意，就一条：别骗人。骗一回，十年都洗不掉。',
        kuozhang: '兄弟，眼光放长远！我下个月要开到第八家，你要不要入股？',
      };
      L(r.id, tips[r.type] || '来，喝。');
      fx.push(['bad', '现金 −80'], ['good', `和${r.name}的关系 +15，他的底细已显示在面板里`]);
      break;
    }
    case 'truce': {
      const willing = r.type === 'chef' || r.type === 'shuren' || prof < 120 || r.relation >= 20 || r.cash < 6000;
      const stubborn = r.type === 'juanwang' && r.cash >= 6000 && r.relation < 30;
      if (willing && !stubborn) {
        r.truce = { until: state.day + 7, floorF: 0.9 };
        if (r.price < r2(C.refPrice * 0.9)) r.price = r2(C.refPrice * 0.9);
        r.promo = null;
        state.flags.truce = { rid: r.id, until: state.day + 7, floor: r2(C.refPrice * 0.9), cat: r.cat };
        r.relation = clamp(r.relation + 10, -100, 100);
        L(r.id, r.type === 'juanwang' ? '……行吧。再卷下去咱俩都得去送外卖。七天，谁降价谁是孙子。' : '可以。和气生财。');
        fx.push(['good', `休战 7 天：双方${C.name}都不低于 ${r2(C.refPrice * 0.9)} 元`], ['info', '你要是先破约，他会记仇并反击。']);
        story(state, '🤝', `和${r.name}谈成了 7 天价格休战。`);
      } else {
        L(r.id, r.type === 'juanwang' ? '休战？我便宜我有理啊。你嫌我便宜，你也便宜呗。' : '现在谈这个，早了点。');
        fx.push(['info', `${r.name}没答应。他现在日子还过得去（近三日均利 ${Math.round(prof)} 元），没有休战的动力。`]);
      }
      break;
    }
    case 'combo': {
      if (r.relation >= -10) {
        r.combo = true; r.relation = clamp(r.relation + 10, -100, 100);
        state.policies.push({ id: 'p' + (state.polSeq++), name: `联名：${CATEGORIES[state.products[0].cat].name}+${r.name}家${C.name}`, kind: 'partnership', src: 'deal', from: state.day + 1, until: null, fx: { unitCost: 0.35, util: { office: 0.18, student: 0.2, neighbor: 0.1, night: 0.15, worker: 0.08, commuter: 0.05 } }, note: '互相带客；每单约让 1 元（三成顾客买套餐）' });
        r.hype = (r.hype || 0) + 0.2;
        L(r.id, '行啊，一个吃的一个喝的，不打架。牌子我来写。');
        fx.push(['good', '联名套餐明天开始：双方都多一点客人，每份成本约 +0.35 元']);
        story(state, '🤝', `和${r.name}搞了联名套餐。同行不一定是冤家。`);
      } else {
        L(r.id, '跟你？算了吧。');
        fx.push(['info', '关系太差，谈不拢。']);
      }
      break;
    }
    case 'buyout': {
      const price = r.type === 'shuren' ? 3000 : Math.max(1500, Math.round(CATEGORIES[r.cat].setup * 0.6));
      const willing = r.cash < 5000 || (r.type === 'shuren' && state.day >= 14 && state.rep.neighbor >= 60);
      if (!willing) { L(r.id, r.type === 'shuren' ? '我还干得动。等你把街坊都认全了再说。' : '我干得好好的，不卖。'); fx.push(['info', '他现在不想卖。']); break; }
      if (state.cash < price) { L(r.id, `${price} 块，少一分不行。你先凑钱。`); fx.push(['info', `需要 ${price} 元。`]); break; }
      cashMove(state, 'capex', `盘下${r.name}的摊子`, -price);
      state.assets.push({ id: 'buyout_' + r.id, name: `${r.name}的设备`, cost: price, resale: 0.4, day: state.day });
      r.alive = false; r.exitDay = state.day;
      // 接手他的熟客与口碑的一部分
      for (const g of SEG_IDS) { state.regulars[g] += r.loyal > 0.5 ? (g === 'neighbor' ? 18 : 4) : 3; }
      if (!state.upgrades.stove) { state.upgrades.stove = true; fx.push(['good', '顺带得到：双灶（出餐 +35%）']); }
      L(r.id, r.type === 'shuren' ? '摊子给你了。街坊也交给你了。别糊弄他们。' : '拿去吧。祝你比我走得远。');
      fx.push(['bad', `现金 −${price}`], ['good', `${r.name}退出，他的一部分熟客转到你这儿`]);
      story(state, '🔑', `花 ${price} 元盘下了${r.name}的摊子。`);
      break;
    }
    case 'report': {
      const guilty = r.tier === 'cheap';
      const found = rng.chance(0.4);
      if (guilty) {
        r.cash -= 800; for (const g of SEG_IDS) r.rep[g] = clamp(r.rep[g] - 6, 0, 100);
        L('sys', `市场监管所上门抽检：${r.name}的料有票据，但油超期使用，罚 800 元。`);
        fx.push(['good', `${r.name}被罚 800 元，口碑下降`]);
      } else {
        L('sys', `市场监管所上门抽检，${r.name}一切合格。`);
        fx.push(['info', '他没问题。你浪费了监管所一个下午。']);
      }
      if (found) {
        r.relation = clamp(r.relation - 50, -100, 100); r.grudge = true;
        L(r.id, '是你举报的吧？行，咱们走着瞧。');
        fx.push(['bad', `${r.name}知道是你了。关系 −50，他会找机会还回来。`]);
        state.events.queue.push({ day: state.day + rng.int(2, 4), id: 'revenge_report', data: { rid: r.id } });
      } else fx.push(['info', '没人知道是谁举报的。']);
      story(state, '🕵️', `匿名举报了${r.name}。${guilty ? '他确实有问题。' : '结果人家是干净的。'}`);
      break;
    }
    default: break;
  }
  return { lines, fx };
}

// 玩家是否违反休战（每天营业前检查）
export function checkTruce(state) {
  const t = state.flags.truce;
  if (!t || t.until < state.day) { if (t) state.flags.truce = null; return null; }
  const r = state.world.rivals.find((x) => x.id === t.rid);
  if (!r || !r.alive) { state.flags.truce = null; return null; }
  const p = state.products.find((x) => x.cat === t.cat);
  if (p && p.price < t.floor) {
    state.flags.truce = null; r.truce = null; r.relation = clamp(r.relation - 35, -100, 100);
    r.promo = { until: state.day + 3, pct: 0.4, label: '全场半价' };
    story(state, '💥', `你先破了和${r.name}的休战约定。他当天挂出"全场半价"。`);
    return { rid: r.id, name: r.name, text: `你把价格降到了 ${p.price} 元，低于约定的 ${t.floor} 元。${r.name}："行，你不仁别怪我不义。"——他挂出了三天"全场半价"。` };
  }
  return null;
}

export function rivalCard(state, r) {
  const C = CATEGORIES[r.cat];
  const hist = recent(r);
  const promo = r.promo && r.promo.until >= state.day ? r.promo : null;
  return {
    id: r.id, name: r.name, title: r.title, emoji: r.emoji, intro: r.intro, cat: r.cat, catName: C.name,
    price: r.price, promo: promo ? { label: promo.label, until: promo.until, price: Math.round(r.price * (1 - promo.pct) * 10) / 10 } : null,
    spot: state.world.spots[r.spotId].name, here: r.spotId === state.spotId, alive: r.alive, outlets: r.outlets,
    sold: Math.round(avg(hist, (h) => h.sold)),
    revealed: !!r.revealed, tier: r.revealed ? TIERS[r.tier].name : '？', cash: r.revealed ? Math.round(r.cash) : null,
    profit: r.revealed ? Math.round(avg(hist, (h) => h.profit)) : null,
    relation: r.relation, truce: r.truce && r.truce.until >= state.day ? r.truce.until : null, log: r.log.slice(-3),
  };
}
