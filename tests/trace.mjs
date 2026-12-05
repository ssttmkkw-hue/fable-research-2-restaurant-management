// 单局逐日明细。用法：node tests/trace.mjs <seed> <bot>
import { playBot } from './bots.mjs';
import * as G from '../public/js/engine/game.js';
import { SEG_IDS } from '../public/js/engine/data.js';
const seed = Number(process.argv[2] || 1001), bot = process.argv[3] || 'baseline';
const { state, trace } = playBot(seed, bot);
console.log('spots', state.world.spotOrder.join(','), 'rivals', state.world.rivals.map(r => `${r.name}@${r.spotId}/${r.cat}¥${r.price}`).join(' '));
console.log('day wthr | pass intr arrv | stock sold left | balk sout pLost unaw toRiv | rev cogs waste fix prof | cash reg rep | aware');
for (const r of trace) {
  const p = r.products[0];
  const aw = state.aware[r.spotId];
  console.log(String(r.day).padStart(2), r.weather.padEnd(6), '|', r.pass, r.interested, Object.values(r.segs).reduce((s, x) => s + x.arrive, 0), '|', p.stock, p.sold, p.left, '|', r.balk, r.soldout, r.priceLost, r.unaware, r.toRival, '|', r.revenue, r.cogs, r.wasteCost - r.salvage, r.fixed, r.profit, '|', Math.round(r.cashEnd), r.regulars, SEG_IDS.map(g => Math.round(r.segs[g].rep1)).join('/'), '|', r.rivals.filter(x => x.here).map(x => `${x.name}:${x.sold}@${x.price}`).join(' '));
}
console.log('net worth', G.netWorth(state), 'segs served last:', SEG_IDS.map(g => g + ':' + trace[trace.length - 1].segs[g].served).join(' '));
