// 不变量检查：账本可追溯、现金连续、无 NaN、存档往返确定性。
import { BOTS, playBot } from './bots.mjs';
import * as G from '../public/js/engine/game.js';
import * as F from '../public/js/engine/flow.js';

let fail = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fail++; if (fail < 30) console.log('  ✗', msg); } };
const hasNaN = (o, path = '') => {
  if (typeof o === 'number') return Number.isFinite(o) ? null : path;
  if (o && typeof o === 'object') for (const k in o) { const r = hasNaN(o[k], path + '.' + k); if (r) return r; }
  return null;
};
const seeds = [11, 22, 33, 44, 55, 66, 77, 88];
const modes = ['prudent', 'yes', 'no', 'random'];
let runs = 0;
for (const seed of seeds) for (const bot of Object.keys(BOTS)) {
  const mode = modes[(seed + bot.length) % modes.length];
  let prevCashEnd = null;
  const { state, trace, ending } = playBot(seed, bot, { mode, onDay(st, r) {
    // 1. 当日账本条目之和 = 现金变动
    const sumL = r.ledger.reduce((a, e) => a + e.amt, 0);
    ok(Math.abs((r.cashEnd - r.cashStart) - sumL) < 1.01, `seed ${seed} ${bot} d${r.day}: ledger ${sumL} != Δcash ${r.cashEnd - r.cashStart}`);
    // 2. 现金连续：昨日期末 + 场外流水 = 今日期初
    if (prevCashEnd != null) {
      const off = r.off.reduce((a, e) => a + e.amt, 0);
      ok(Math.abs(prevCashEnd + off - r.cashStart) < 1.01, `seed ${seed} ${bot} d${r.day}: continuity ${prevCashEnd}+${off} != ${r.cashStart}`);
    }
    prevCashEnd = r.cashEnd;
    // 3. 收入 = Σ 各产品收入；销量不超过库存
    const pr = r.products.reduce((a, p) => a + p.revenue, 0);
    ok(Math.abs(pr - r.revenue) <= r.products.length + 1, `seed ${seed} ${bot} d${r.day}: revenue ${r.revenue} vs products ${pr}`);
    for (const p of r.products) { ok(p.sold <= p.stock, `oversold d${r.day}`); ok(p.sold + p.left === p.stock, `stock identity d${r.day}`); ok(p.spoiled + p.keep === p.left, 'leftover identity'); }
    // 4. 利润恒等式：利润 = Δ现金(营业) + Δ库存 + 囤货消耗调整
    const opCash = r.cashEnd - r.cashStart;
    const dInv = r.invEnd - r.invStart;
    ok(Math.abs(r.profit - (opCash + dInv - r.pileUsed + r.prepaidUsed)) < 4, `seed ${seed} ${bot} d${r.day}: profit ${r.profit} vs cash ${opCash} + inv ${dInv} - pile ${r.pileUsed} + prepaid ${r.prepaidUsed}`);
    const bad = hasNaN(r.segs) || hasNaN(r.products) || hasNaN({ c: st.cash, rep: st.rep, reg: st.regulars });
    ok(!bad, `NaN at ${bad} seed ${seed} ${bot} d${r.day}`);
    ok(r.units >= 0 && r.revenue >= 0, 'negative sales');
  } });
  runs++;
  ok(Number.isFinite(G.netWorth(state)), 'networth NaN');
  ok(ending && ending.title, 'no ending title');
  // 资产负债：净资产 = 现金 + 库存 + 资产残值 − 负债
  ok(G.netWorth(state) === Math.round(state.cash + G.inventoryValue(state) + G.assetResale(state) - G.totalDebt(state)), 'net worth identity');
}
// 5. 确定性：同种子同操作 → 同结果；存档往返后继续 → 同结果
for (const seed of [5, 6, 7]) {
  const a = playBot(seed, 'smart'); const b = playBot(seed, 'smart');
  ok(G.netWorth(a.state) === G.netWorth(b.state) && a.state.cash === b.state.cash, `determinism seed ${seed}`);
  // 存档往返：跑到第 10 天序列化再反序列化
  let st = F.start(seed); BOTS.smart.start(st);
  let st2 = null;
  for (let d = 1; d <= 28 && st.phase !== 'ended'; d++) {
    for (const S of [st, st2]) { if (!S || S.phase === 'ended') continue; const m = F.morning(S); let sc = m.scene; let gd = 0; while (sc && gd++ < 20) { const os = sc.options.filter((o) => !o.disabled); const res = F.resolveScene(S, sc, os[os.length - 1].id); sc = res.next; } BOTS.smart.daily(S); const o = F.open(S); sc = o.scene; gd = 0; while (sc && gd++ < 20) { const os = sc.options.filter((o) => !o.disabled); const res = F.resolveScene(S, sc, os[os.length - 1].id); sc = res.next; } F.night(S); if (S.cash < 0) G.takeLoan(S, 'family', 8000); F.advance(S); }
    if (d === 10) st2 = G.deserialize(G.serialize(st));
  }
  ok(st2 && Math.round(st.cash) === Math.round(st2.cash) && G.netWorth(st) === G.netWorth(st2), `save/load roundtrip seed ${seed}: ${st.cash} vs ${st2 && st2.cash}`);
}
console.log(`invariants: ${checks - fail}/${checks} passed over ${runs} runs`);
if (fail) process.exit(1);
