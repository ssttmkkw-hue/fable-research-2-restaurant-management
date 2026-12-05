// 世界生成：由种子决定商圈、点位参数、隐藏真相（工期、巡查、加盟骗局、供应商货源）、天气、对手。
// "真相"在开局就定死，后续事件只读取，不因玩家选择改写。
import { rngFor, clamp } from './rng.js';
import {
  SPOT_TYPES, SPOT_TYPE_IDS, SEG_IDS, SLOT_IDS, CATEGORIES, DAYS_TOTAL, ENTITY_TYPES, WEATHERS, TIERS,
} from './data.js';

const DIRS = ['东', '南', '西', '北'];
const DISTRICT_NAMES = ['幸福里', '光明路', '建设街', '向阳巷', '和平桥', '红旗坡', '柳荫街', '新风里'];

export const RIVAL_TYPES = {
  juanwang: {
    id: 'juanwang', name: '钱多多', title: '卷王', emoji: '🤑',
    intro: '信条："便宜一块，天下我有。"',
    tier: 'cheap', portion: 'std', priceF: 0.8, capMult: 1.25, cash: 14000, fixed: 120, skill: 0,
    awareness: 0.45, cats: ['baozi', 'hefan', 'jianbing', 'zhujiao', 'bbq'], spots: null, loyal: 0,
  },
  chef: {
    id: 'chef', name: '老周', title: '技术流', emoji: '👨‍🍳',
    intro: '国营饭店退下来的。话少，火候准，慢。',
    tier: 'good', portion: 'std', priceF: 1.2, capMult: 0.7, cash: 12000, fixed: 100, skill: 10,
    awareness: 0.5, cats: ['zhujiao', 'baozi', 'jianbing', 'bbq'], spots: ['office', 'resid', 'nightmkt', 'metro'], loyal: 0.2,
  },
  wanghong: {
    id: 'wanghong', name: 'Coco姐', title: '网红营销', emoji: '🤳',
    intro: '摊位三分之二是补光灯。产品一般，文案一流。',
    tier: 'std', portion: 'small', priceF: 1.18, capMult: 0.9, cash: 18000, fixed: 220, skill: 0,
    awareness: 0.8, cats: ['milktea', 'jianbing', 'bbq'], spots: ['school', 'nightmkt', 'metro', 'office'], loyal: 0,
  },
  chain: {
    id: 'chain', name: '甜掉牙连锁', title: '连锁加盟店', emoji: '🏪',
    intro: '全国三千家。原料便宜、出品稳定、房租很贵、店长很累。',
    tier: 'std', portion: 'std', priceF: 0.82, capMult: 1.6, cash: 30000, fixed: 520, skill: 2, costF: 0.8,
    awareness: 0.95, cats: ['milktea', 'baozi'], spots: ['school', 'office', 'metro'], loyal: 0.1,
  },
  shuren: {
    id: 'shuren', name: '陈叔', title: '熟人经济', emoji: '🧓',
    intro: '在这儿摆了十一年。谁家孩子考多少分他都知道。',
    tier: 'std', portion: 'big', priceF: 0.95, capMult: 0.8, cash: 9000, fixed: 60, skill: 5,
    awareness: 0.9, cats: ['baozi', 'jianbing', 'hefan', 'zhujiao'], spots: ['resid', 'site', 'school'], loyal: 0.9,
  },
  kuozhang: {
    id: 'kuozhang', name: '贾总', title: '盲目扩张', emoji: '🕴️',
    intro: '名片上印着"餐饮集团创始人"。目前集团有一辆三轮车。',
    tier: 'std', portion: 'std', priceF: 1.0, capMult: 1.0, cash: 16000, fixed: 150, skill: 0,
    awareness: 0.5, cats: ['zhujiao', 'milktea', 'bbq', 'hefan', 'jianbing'], spots: null, loyal: 0,
  },
};

function jitter(rng, x, pct) { return x * (1 + rng.range(-pct, pct)); }

export function generateWorld(seed) {
  const rng = rngFor(seed, 'world');
  const districtName = rng.pick(DISTRICT_NAMES);

  // 4 个点位：保证玩法多样——至少一个"熟客型"(小区/工地/学校)、至少一个"人流型"(地铁/写字楼/夜市)
  let picks;
  for (let guard = 0; guard < 50; guard++) {
    picks = rng.shuffle(SPOT_TYPE_IDS).slice(0, 4);
    const sticky = picks.some((p) => ['resid', 'site', 'school'].includes(p));
    const flow = picks.some((p) => ['metro', 'office', 'nightmkt'].includes(p));
    if (sticky && flow) break;
  }
  const dirs = rng.shuffle(DIRS);
  const spots = {};
  const spotOrder = [];
  picks.forEach((tid, i) => {
    const T = SPOT_TYPES[tid];
    const traffic = {};
    for (const g of SEG_IDS) {
      const k = jitter(rng, 1, 0.2);
      traffic[g] = (T.traffic[g] || [0, 0, 0, 0]).map((x) => Math.round(x * k));
    }
    const feeK = jitter(rng, 1, 0.15);
    const ents = rng.shuffle(T.entities).slice(0, 2);
    const spot = {
      id: tid, name: T.name, emoji: T.emoji, dir: dirs[i], look: T.look,
      traffic,
      fee: T.fee.map((x) => Math.round((x * feeK) / 5) * 5),
      outside: T.outside.map((x) => x * jitter(rng, 1, 0.08)),
      shopRent: Math.round((T.shopRent * feeK) / 10) * 10,
      shopUpfront: Math.round((T.shopUpfront * jitter(rng, 1, 0.1)) / 500) * 500,
      weekend: { ...T.weekend },
      closedSlots: T.closedSlots ? T.closedSlots.slice() : [],
      entities: ents,
      patrolDays: [], // 城管巡查的星期（0=周一）
      chengguan: T.chengguan,
    };
    if (T.chengguan >= 0.1) {
      const wd = rng.shuffle([0, 1, 2, 3, 4]).slice(0, T.chengguan >= 0.18 ? 2 : 1);
      spot.patrolDays = wd.sort();
    }
    spots[tid] = spot;
    spotOrder.push(tid);
  });

  // 隐藏真相
  const truths = {};
  if (spots.site) {
    const never = rng.chance(0.35);
    const planned = never ? 99 : rng.int(12, 19);
    const delay = never ? 0 : rng.pick([0, 0, 1, 2, 3]);
    truths.site = { plannedEnd: planned, actualEnd: planned + delay };
  }
  if (spots.school) {
    const examStart = rng.int(9, 18);
    truths.school = { examStart, examDays: 3 };
  }
  const scam = rng.chance(0.68);
  truths.franchise = {
    brand: rng.pick(['霸王脆皮鸡排', '黄金手抓饼', '蜜城小甜水', '老街坊卤味研究所']),
    fee: 8888,
    scam,
    supplyMarkup: scam ? 0.38 : 0.06, // 必须从总部进货的加价
    awarenessBoost: scam ? 0.05 : 0.22,
    mgmtDaily: scam ? 60 : 30,
    hqStores: scam ? 0 : rng.int(6, 14), // 直营店数量——调查可得
    registered: !scam, // 特许经营备案
    runawayDay: scam ? rng.int(18, 24) : null,
  };
  truths.supplier = {
    nearExpiry: rng.chance(0.55), // 打折货是否临期
    discount: 0.3,
  };
  truths.cousinPlan = { cost: 50000, loan: 40000 };

  // 天气：按"季节"加权
  const season = rng.pick(['summer', 'autumn', 'winter', 'spring']);
  const wWeights = {
    summer: { sunny: 30, cloudy: 20, rain: 16, storm: 9, hot: 25, cold: 0 },
    autumn: { sunny: 40, cloudy: 28, rain: 14, storm: 4, hot: 4, cold: 10 },
    winter: { sunny: 32, cloudy: 28, rain: 10, storm: 2, hot: 0, cold: 28 },
    spring: { sunny: 36, cloudy: 26, rain: 20, storm: 6, hot: 6, cold: 6 },
  }[season];
  const wIds = Object.keys(WEATHERS);
  const weather = [null];
  const forecast = [null];
  const wr = rngFor(seed, 'weather');
  let stormCount = 0;
  for (let d = 1; d <= DAYS_TOTAL; d++) {
    let w = wr.weighted(wIds, (id) => wWeights[id]);
    if (d <= 2 && (w === 'storm' || w === 'rain')) w = 'cloudy'; // 开局两天不下雨，避免无解开局
    if (w === 'storm') { stormCount++; if (stormCount > 2) w = 'rain'; }
    weather.push(w);
    forecast.push(wr.chance(0.8) ? w : wr.weighted(wIds, (id) => wWeights[id]));
  }
  // 保证至少有一场暴雨（暴雨事件是备货博弈的核心素材）
  if (!weather.includes('storm')) {
    const d = wr.int(8, 22);
    weather[d] = 'storm';
    forecast[d] = wr.chance(0.75) ? 'storm' : 'rain';
  }

  // 对手：3 个原型，放到合适点位
  const rr = rngFor(seed, 'rivals');
  const types = rr.shuffle(Object.keys(RIVAL_TYPES));
  const rivals = [];
  const usedSpotCat = new Set();
  for (const t of types) {
    if (rivals.length >= 3) break;
    const RT = RIVAL_TYPES[t];
    const candSpots = spotOrder.filter((s) => !RT.spots || RT.spots.includes(s));
    if (!candSpots.length) continue;
    const spotId = rr.pick(candSpots);
    const cat = pickCatForSpot(rr, RT.cats, spots[spotId]);
    if (!cat || usedSpotCat.has(spotId + cat)) continue;
    usedSpotCat.add(spotId + cat);
    rivals.push(makeRival(t, spotId, cat, spots[spotId], rivals.length));
  }

  return {
    seed, districtName, season, spotOrder, spots, truths, weather, forecast, rivals,
  };
}

// 给定点位，挑一个该点位"吃得开"的品类
export function catScoreAtSpot(catId, spot) {
  const C = CATEGORIES[catId];
  let best = 0;
  SLOT_IDS.forEach((sid, si) => {
    if (spot.closedSlots.includes(sid)) return;
    let s = 0;
    for (const g of SEG_IDS) s += (spot.traffic[g][si] || 0) * C.slotFit[si] * (C.segFit[g] || 0);
    best = Math.max(best, s);
  });
  return best;
}
function pickCatForSpot(rng, cats, spot) {
  const scored = cats.map((c) => ({ c, s: catScoreAtSpot(c, spot) })).filter((x) => x.s > 0);
  if (!scored.length) return null;
  scored.sort((a, b) => b.s - a.s);
  return rng.weighted(scored.slice(0, 2), (x) => x.s).c;
}

export function bestSlotsFor(catId, spot, n = 2) {
  const C = CATEGORIES[catId];
  const arr = SLOT_IDS.map((sid, si) => {
    if (spot.closedSlots.includes(sid)) return { sid, s: -1 };
    let s = 0;
    for (const g of SEG_IDS) s += (spot.traffic[g][si] || 0) * C.slotFit[si] * (C.segFit[g] || 0);
    return { sid, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  // 只开"值得开"的时段：分数不到最好时段 45% 的不开
  const top = arr.length ? arr[0].s : 0;
  const keep = arr.filter((x) => x.s >= top * 0.45).slice(0, n).map((x) => x.sid);
  return SLOT_IDS.filter((s) => keep.includes(s));
}

export function makeRival(typeId, spotId, cat, spot, idx) {
  const RT = RIVAL_TYPES[typeId];
  const C = CATEGORIES[cat];
  const rep = {}; const aware = {};
  for (const g of SEG_IDS) {
    rep[g] = clamp(48 + (TIERS[RT.tier].quality - 60) * 0.35 + RT.skill + (RT.loyal > 0.5 && g === 'neighbor' ? 14 : 0), 20, 90);
    aware[g] = RT.awareness;
  }
  return {
    id: 'r' + idx, type: typeId, name: RT.name, title: RT.title, emoji: RT.emoji, intro: RT.intro,
    spotId, cat, price: Math.round(C.refPrice * RT.priceF * 2) / 2,
    basePriceF: RT.priceF,
    tier: RT.tier, portion: RT.portion,
    slots: bestSlotsFor(cat, spot, C.effort >= 2 ? 1 : 2),
    cash: RT.cash, debt: 0, fixed: RT.fixed, capMult: RT.capMult, skill: RT.skill, costF: RT.costF || 1,
    loyal: RT.loyal,
    rep, aware, alive: true, outlets: 1,
    promo: null, // {until, pct, label}
    truce: null, // {until, floorF}
    relation: 0, // 对玩家的态度 -100..100
    history: [], // {day, sold, revenue, profit}
    log: [], // 值得记住的事
    joinedDay: 1,
  };
}
