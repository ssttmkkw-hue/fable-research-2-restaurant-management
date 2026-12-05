// 多种子 × 多策略 平衡报告。用法：node tests/sim-strategies.mjs [seeds=12] [bots=a,b]
import { BOTS, playBot } from './bots.mjs';
import * as G from '../public/js/engine/game.js';
import { CATEGORIES } from '../public/js/engine/data.js';

const nSeeds = Number(process.argv[2] || 12);
const botArg = process.argv[3] && !process.argv[3].startsWith('-') ? process.argv[3] : null;
const botIds = botArg ? botArg.split(',') : Object.keys(BOTS);
const seeds = Array.from({ length: nSeeds }, (_, i) => 1001 + i);
const pad = (s, n) => String(s).padEnd(n);
const padL = (s, n) => String(s).padStart(n);
console.log(pad('策略', 26), padL('净资产均值', 10), padL('最低', 8), padL('最高', 8), padL('破产', 5), padL('日均利润', 9), padL('末日熟客', 9), padL('日均销量', 9));
for (const b of botIds) {
  const nw = []; let bk = 0; let prof = 0; let regs = 0; let units = 0; let days = 0;
  const detail = [];
  for (const seed of seeds) {
    const { state, trace } = playBot(seed, b);
    const n = G.netWorth(state);
    nw.push(n);
    if (state.ended.reason === 'bankrupt') bk++;
    for (const r of trace) { prof += r.profit; units += r.units; days++; }
    regs += trace[trace.length - 1].regulars;
    detail.push(`${seed}:${state.world.spots[state.spotId].name}/${CATEGORIES[state.products[0].cat].name}=${n}`);
  }
  const avg = Math.round(nw.reduce((a, c) => a + c, 0) / nw.length);
  console.log(pad(BOTS[b].name, 26), padL(avg, 10), padL(Math.min(...nw), 8), padL(Math.max(...nw), 8), padL(bk, 5), padL(Math.round(prof / days), 9), padL(Math.round(regs / seeds.length), 9), padL(Math.round(units / days), 9));
  if (process.argv.includes('-v')) console.log('   ', detail.join('  '));
}
