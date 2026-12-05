// 各 点位×品类 在"行情价、标准料、按建议备货"下头几天的销量/利润矩阵
import * as F from '../../public/js/engine/flow.js';
import * as G from '../../public/js/engine/game.js';
import { CATEGORIES, SLOT_IDS } from '../../public/js/engine/data.js';
import { maxSlots } from '../../public/js/engine/sim.js';
import { bestSlotsFor } from '../../public/js/engine/world.js';
const seeds = [11, 22, 33];
const pm = Number(process.argv[2] || 1);
const rows = {};
for (const seed of seeds) {
  const s0 = F.start(seed);
  for (const sid of s0.world.spotOrder) for (const cat of Object.keys(CATEGORIES)) {
    const s = F.start(seed); F.begin(s, sid, cat, 80);
    const key = sid + '/' + cat;
    const r = rows[key] = rows[key] || { u: [0,0,0,0], p: [0,0,0,0], n: 0, tot: 0 };
    r.n++;
    for (let d = 1; d <= 14; d++) {
      const m = F.morning(s); let sc = m.scene; let k = 0; while (sc && k++ < 8) { const o = sc.options.filter((x) => !x.disabled); sc = F.resolveScene(s, sc, o[o.length - 1].id).next; }
      const p = s.products[0]; p.price = Math.round(CATEGORIES[cat].refPrice * pm * 2) / 2;
      s.slots = bestSlotsFor(cat, s.world.spots[sid], maxSlots(s));
      s.products.forEach((x) => { x.stock = G.suggestStock(s, x); });
      const o = F.open(s); sc = o.scene; k = 0; while (sc && k++ < 8) { const oo = sc.options.filter((x) => !x.disabled); sc = F.resolveScene(s, sc, oo[oo.length - 1].id).next; }
      const i = d === 1 ? 0 : d === 3 ? 1 : d === 7 ? 2 : d === 14 ? 3 : -1;
      if (i >= 0) { r.u[i] += o.report.units; r.p[i] += o.report.profit; }
      r.tot += o.report.profit;
      F.night(s, {}); F.advance(s);
    }
  }
}
console.log('combo'.padEnd(20), 'units d1/d3/d7/d14'.padEnd(22), 'profit d1/d3/d7/d14'.padEnd(26), '14d total');
for (const [k, r] of Object.entries(rows)) console.log(k.padEnd(20), r.u.map((x) => Math.round(x / r.n)).join('/').padEnd(22), r.p.map((x) => Math.round(x / r.n)).join('/').padEnd(26), Math.round(r.tot / r.n));
