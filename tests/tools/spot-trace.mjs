// 某个 地点+品类 在"不做任何调整"下 28 天的周利润/熟客走势。用法：node tests/tools/spot-trace.mjs <spot> <cat> [priceMult=1] [tier=std]
import * as F from '../../public/js/engine/flow.js';
import { CATEGORIES, SEG_IDS } from '../../public/js/engine/data.js';
const [spot, cat, pm = '1', tier = 'std'] = process.argv.slice(2);
for (const seed of [11, 22, 33, 44]) {
  const s = F.start(seed);
  if (!s.world.spotOrder.includes(spot)) { console.log(seed, '这条街没有', spot); continue; }
  F.begin(s, spot, cat, null);
  s.products[0].price = Math.round(CATEGORIES[cat].refPrice * Number(pm) * 2) / 2; s.products[0].tier = tier;
  const wk = [0, 0, 0, 0]; const un = [0, 0, 0, 0];
  while (s.phase !== 'ended') {
    let sc = F.morning(s).scene; let k = 0; while (sc && k++ < 8) sc = F.resolveScene(s, sc, sc.options.filter((o) => !o.disabled).slice(-1)[0].id).next;
    const o = F.open(s); wk[Math.floor((o.report.day - 1) / 7)] += o.report.profit; un[Math.floor((o.report.day - 1) / 7)] += o.report.units;
    sc = o.scene; k = 0; while (sc && k++ < 8) sc = F.resolveScene(s, sc, sc.options.filter((o) => !o.disabled).slice(-1)[0].id).next;
    F.night(s, {}); F.advance(s);
  }
  const regs = Math.round(SEG_IDS.reduce((a, g) => a + s.regulars[g], 0));
  console.log(`seed ${seed} ${spot}/${cat} 周利润 ${wk.map((x) => Math.round(x)).join(' / ')}  周销量 ${un.join(' / ')}  熟客 ${regs}  口碑(街坊) ${Math.round(s.rep.neighbor)}  知名度(街坊) ${Math.round((s.aware[spot].neighbor || 0) * 100)}%`);
}
