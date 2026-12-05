// "人都去哪了"的最后一块拼图：想吃东西、却压根没考虑你的那群人，为什么？
// 全部从引擎里真实起作用的因素推出来（时段匹配、口味匹配、心理价位、知名度、外部选择），不是随机文案。
import { SEGMENTS, SEG_IDS, CATEGORIES, SLOTS, slotIndex, START_AWARE } from './data.js';

// 某客群在今天开的几个时段里，"这个点吃这个"合不合适（按想吃的人数加权）
function slotFitFor(state, report, cat, g) {
  const spot = state.world.spots[report.spotId]; const C = CATEGORIES[cat];
  let w = 0, f = 0;
  for (const sid of report.slots) {
    const si = slotIndex(sid);
    const n = (spot.traffic[g][si] || 0) * SEGMENTS[g].appetite[si];
    w += n; f += n * C.slotFit[si];
  }
  return w > 0 ? f / w : 1;
}

// 返回 [{seg, interested, served, reason, text}]，最多 max 条，按"漏掉的人数"排序
export function whyIgnored(state, report, max = 2) {
  const prod = report.products[0];
  if (!prod || !report.slots.length) return [];
  const C = CATEGORIES[prod.cat];
  const slotNames = report.slots.map((sid) => SLOTS[slotIndex(sid)].name).join('/');
  const out = [];
  for (const g of SEG_IDS) {
    const s = report.segs[g]; const S = SEGMENTS[g];
    if (!s || s.interested < 20) continue;
    const got = s.served + s.balk + s.soldout;
    if (got / s.interested > 0.22) continue; // 这群人已经抓得不错了
    const missed = Math.round(s.interested - got - s.priceLost - s.unaware - s.toRival);
    if (missed < 10) continue;
    const sf = slotFitFor(state, report, prod.cat, g);
    const gf = C.segFit[g] || 0;
    const ref = Math.round(C.refPrice * S.budgetAdj * 2) / 2;
    const aware = state.aware[report.spotId]?.[g] ?? START_AWARE;
    let reason, text;
    if (sf < 0.5) { reason = 'slot'; text = `${slotNames}不是${S.name}吃${C.name}的点`; }
    else if (gf < 0.8) { reason = 'taste'; text = `${C.name}不太对${S.name}的胃口`; }
    else if (prod.price > ref * 1.12) { reason = 'price'; text = `对${S.name}来说偏贵——这群人心里的价位在 ¥${ref} 上下`; }
    else if (aware < 0.55) { reason = 'aware'; text = `多数${S.name}还不知道这儿有你这个摊`; }
    else { reason = 'habit'; text = `这个点${S.name}的现成选择太多（食堂、便利店、回家吃），你还没给出一个非来不可的理由`; }
    out.push({ seg: g, interested: s.interested, served: s.served, missed, reason, text });
  }
  out.sort((a, b) => b.missed - a.missed);
  return out.slice(0, max);
}
