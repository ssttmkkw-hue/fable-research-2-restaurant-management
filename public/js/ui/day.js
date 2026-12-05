// 每日主循环：备货定价 → 营业动画 → 小票算账 → 夜间
import { h, toast, money, signed, r1, sleep, badge, openSheet, confirmSheet } from './dom.js';
import { sky, sun, buildings, ground, walkers, PEOPLE } from './pano.js';
import { panels } from './panels.js';
import { AI, packChatter } from '../ai/index.js';
import { SLOTS, SLOT_IDS, SEGMENTS, SEG_IDS, CATEGORIES, TIERS, PORTIONS, WEATHERS, UPGRADES, DAYS_TOTAL, WEEKDAY_NAMES, weekdayOf, isWeekend, slotIndex } from '../engine/data.js';
import { whyIgnored } from '../engine/insight.js';
import { setPlan, planPreview, suggestStock, avgRep, netWorth, loanRoom, takeLoan, totalDebt } from '../engine/game.js';
import { activePolicies, maxSlots } from '../engine/sim.js';
import { rivalsAt } from '../engine/rivals.js';
import { CHARACTERS } from '../engine/customers.js';
import { rngFor } from '../engine/rng.js';

const slotOf = (id) => SLOTS[slotIndex(id)];
const totalReg = (s) => Math.round(SEG_IDS.reduce((a, g) => a + s.regulars[g], 0));
const unitName = (cat) => CATEGORIES[cat].unit.replace(/\(.*\)/, '');

export function hud(App) {
  const s = App.state;
  const w = WEATHERS[s.world.forecast[s.day] || 'sunny'];
  return h('div', { class: 'hud' },
    h('div', { class: 'cell day' }, h('div', { class: 'k' }, `${WEEKDAY_NAMES[weekdayOf(s.day)]}${isWeekend(s.day) ? ' · 周末' : ''}`), h('div', { class: 'v' }, `第 ${s.day}/${DAYS_TOTAL} 天`)),
    h('div', { class: 'cell tap', id: 'hud-cash', onclick: () => panels.ledger(App) }, h('div', { class: 'k' }, '现金 ›'), h('div', { class: 'v num' + (s.cash < 0 ? ' neg' : '') }, money(s.cash))),
    h('div', { class: 'cell tap', onclick: () => panels.customers(App) }, h('div', { class: 'k' }, '熟客 ›'), h('div', { class: 'v num' }, String(totalReg(s)))),
    h('div', { class: 'cell' }, h('div', { class: 'k' }, '口碑'), h('div', { class: 'v num' }, String(Math.round(avgRep(s))))));
}

function stallArt(s, cls = '') {
  const C = CATEGORIES[s.products[0].cat];
  const ups = Object.keys(s.upgrades).map((u) => UPGRADES[u].emoji).join('');
  return h('div', { class: 'mystall ' + cls },
    h('div', { class: 'sign' }, `${C.emoji} ${s.kind === 'shop' ? '小店' : ''}${C.name}${s.products[1] ? '+' + CATEGORIES[s.products[1].cat].name : ''}`),
    h('div', { class: 'cart' }, s.kind === 'shop' ? '🏪' : '🛺', s.helpers > 0 ? h('span', { style: { fontSize: '.5em' } }, '🧑‍🍳'.repeat(s.helpers)) : null),
    ups ? h('div', { class: 'ups' }, ups) : null);
}
function rivalArt(s) {
  const r = rivalsAt(s)[0];
  if (!r) return null;
  const promo = r.promo && r.promo.until >= s.day;
  return h('div', { class: 'rival2' }, CATEGORIES[r.cat].emoji, h('small', null, `${r.name} ¥${promo ? r1(r.price * (1 - r.promo.pct)) + '🔥' : r.price}`));
}

// ======================= 备货 =======================
export function prepScreen(App) {
  const s = App.state;
  const root = h('div', { class: 'screen' });
  let scrollTop = 0;
  const render = () => {
    const old = root.querySelector('.scroll'); if (old) scrollTop = old.scrollTop;
    root.innerHTML = '';
    const spot = s.world.spots[s.spotId];
    const pv = planPreview(s);
    const fW = WEATHERS[s.world.forecast[s.day] || 'sunny'];
    const fW2 = s.day < DAYS_TOTAL ? WEATHERS[s.world.forecast[s.day + 1] || 'sunny'] : null;
    const firstSlot = s.slots[0] || 'noon';

    const view = h('div', { class: 'stallview' }, sky(firstSlot), sun(firstSlot, fW.icon), buildings(s.spotId), ground(), stallArt(s), rivalArt(s),
      h('div', { class: 'wx' }, `${spot.emoji}${spot.name} · 预报 ${fW.icon}${fW.name}`));

    // 情报
    const news = [];
    for (const n of App.morningNotes) news.push(h('div', { class: 'newsline' }, `${n.icon} ${n.text}`));
    news.push(h('div', { class: 'newsline' }, `📻 天气预报：今天 ${fW.icon}${fW.name}`, fW2 ? `，明天 ${fW2.icon}${fW2.name}` : '', h('span', { class: 'muted' }, '（十次准八次）'), null));
    // 周末提醒：按这个地点、你出摊的时段，算出周末"想吃东西的人"是平时的几成
    const wk = weekendShare(s);
    const dow = weekdayOf(s.day);
    if (wk != null && (dow === 4 || dow === 5 || dow === 6) && Math.abs(wk - 1) >= 0.25) {
      const pct = Math.round(wk * 10);
      const where = spot.name;
      const txt = wk < 1
        ? (dow === 4 ? `📅 明天周六。${where}周末想吃东西的人只有平时的 ${pct} 成——备货照减，或者去别处摆两天（"折腾"里能搬）。` : `📅 今天${WEEKDAY_NAMES[dow]}。${where}周末只有平时 ${pct} 成的人，备货别照平时来。`)
        : (dow === 4 ? `📅 明天周六。${where}周末的人比平时多 ${Math.round((wk - 1) * 100)}%，货可以多备。` : `📅 今天${WEEKDAY_NAMES[dow]}。${where}周末人更多，别卖断货。`);
      news.push(h('div', { class: 'newsline', style: { color: wk < 1 ? '#b3412f' : '#1e8a4c', fontWeight: '700' } }, txt));
    }
    const todays = activePolicies(s).filter((p) => p.fx && p.fx.order);
    for (const p of todays) news.push(h('div', { class: 'newsline', style: { color: '#b3412f', fontWeight: '700' } }, `📦 今天要交货：${p.name}——开档前先从备货里打包，货不够就是违约。`));
    const ln = s.lastNight && s.flags.nightDay === s.day - 1 ? s.lastNight.news.filter((n) => n.here).slice(0, 2) : [];
    for (const n of ln) news.push(h('div', { class: 'newsline' }, `${n.emoji} ${n.text}`));
    if (s.stockpile && s.stockpile.units > 0) news.push(h('div', { class: 'newsline' }, `🧊 囤货还剩 ${s.stockpile.units} 份（第 ${s.stockpile.until} 天过期），进货时优先用。`));
    const pols = s.policies.filter((p) => !p.hidden && !(p.fx && p.fx.order));
    if (pols.length) news.push(h('div', { class: 'row wrap', style: { paddingTop: '6px' } }, pols.map((p) => h('span', { class: 'chip info', onclick: () => panels.ideas(App, render) }, p.name))));

    // 工具栏
    const dot = (on) => (on ? h('span', { class: 'dot' }) : null);
    const tb = h('div', { class: 'toolbar' },
      h('button', { id: 'tb-ideas', onclick: () => panels.ideas(App, render) }, h('span', { class: 'i' }, '💡'), '点子', dot(s.day >= 3 && !s.ideas.used && !s.flags.ideaHintSeen)),
      h('button', { id: 'tb-gear', onclick: () => panels.gear(App, render) }, h('span', { class: 'i' }, '🛠️'), '家当'),
      h('button', { id: 'tb-cust', onclick: () => panels.customers(App) }, h('span', { class: 'i' }, '👥'), '熟人'),
      h('button', { id: 'tb-rival', onclick: () => panels.rivals(App, render) }, h('span', { class: 'i' }, '🥊'), '对手', dot(rivalsAt(s).some((r) => r.promo && r.promo.until >= s.day))),
      h('button', { id: 'tb-ledger', onclick: () => panels.ledger(App) }, h('span', { class: 'i' }, '📒'), '账本'),
      h('button', { id: 'tb-more', onclick: () => panels.more(App, render) }, h('span', { class: 'i' }, '🧭'), '折腾'));

    // 商品卡
    const prodCards = s.products.map((prod, i) => {
      const C = CATEGORIES[prod.cat];
      const pp = pv.prods[i];
      const step = C.refPrice >= 15 ? 1 : 0.5;
      const upd = (patch) => { const arr = s.products.map(() => ({})); arr[i] = patch; setPlan(s, { products: arr }); App.save(); render(); };
      const rv = rivalsAt(s).find((r) => r.cat === prod.cat);
      const sug = suggestStock(s, prod);
      const marginPct = prod.price > 0 ? Math.round(pp.margin / prod.price * 100) : 0;
      return h('div', { class: 'card', 'data-prod': prod.cat },
        h('div', { class: 'row' }, h('h3', { class: 'grow', style: { margin: 0 } }, `${C.emoji} ${C.name}`), h('span', { class: 'muted' }, prod.skillDays >= 10 ? '手艺：熟练' : prod.skillDays >= 4 ? '手艺：上道了' : '手艺：新手'), s.products.length > 1 ? h('button', { class: 'mini gray', onclick: () => panels.dropProduct(App, i, render) }, '不卖了') : null),
        h('div', { class: 'field' },
          h('div', { class: 'lab' }, h('span', null, '卖多少钱'), h('span', null, `行情 ¥${C.refPrice}${rv ? ` · ${rv.name} ¥${rv.price}` : ''}`)),
          h('div', { class: 'stepper' },
            h('button', { 'data-act': 'price-', onclick: () => upd({ price: prod.price - step }) }, '−'),
            h('div', { class: 'val num grow' }, `¥${prod.price}`),
            h('button', { 'data-act': 'price+', onclick: () => upd({ price: prod.price + step }) }, '+'),
            h('div', { class: 'muted', style: { width: '112px', textAlign: 'right' } }, `成本 ¥${r1(pp.unitCost)}`, h('br'), h('b', { class: pp.margin > 0 ? 'pos' : 'neg' }, `每份赚 ¥${r1(pp.margin)}`), ` (${marginPct}%)`))),
        h('div', { class: 'field' },
          h('div', { class: 'lab' }, h('span', null, `今天备多少${unitName(prod.cat)}`), h('span', null, prod.carry > 0 ? `含昨天剩的 ${prod.carry}` : C.spoil >= 1 ? '卖不完全部报废' : C.spoil <= 0.15 ? '放得住，基本不浪费' : `卖不完约 ${Math.round(C.spoil * 100)}% 报废`)),
          h('div', { class: 'stepper' },
            h('button', { 'data-act': 'stock--', onclick: () => upd({ stock: prod.stock - 20 }) }, '«'),
            h('button', { 'data-act': 'stock-', onclick: () => upd({ stock: prod.stock - 5 }) }, '−'),
            h('div', { class: 'val num grow' }, String(prod.stock)),
            h('button', { 'data-act': 'stock+', onclick: () => upd({ stock: prod.stock + 5 }) }, '+'),
            h('button', { 'data-act': 'stock++', onclick: () => upd({ stock: prod.stock + 20 }) }, '»')),
          h('div', { class: 'muted', style: { marginTop: '4px' } }, s.history.length ? `按昨天的需求和今天的预报，大约 ${sug} 份。` : `开张第一天没有参考，系统保守估 ${sug} 份。`, prod.stock !== sug ? h('a', { href: '#', style: { color: '#b3412f', marginLeft: '6px' }, onclick: (e) => { e.preventDefault(); upd({ stock: sug }); } }, '照这个来') : null)),
        h('div', { class: 'field' },
          h('div', { class: 'lab' }, h('span', null, '用什么料'), h('span', null, TIERS[prod.tier].tag)),
          h('div', { class: 'seg' }, Object.values(TIERS).map((T) => h('button', { class: prod.tier === T.id ? 'on' : '', 'data-tier': T.id, onclick: () => upd({ tier: T.id }) }, T.name, h('small', null, T.id === 'std' ? '成本基准' : `成本 ${T.costMult > 1 ? '+' : '−'}${Math.round(Math.abs(T.costMult - 1) * 100)}%`))))),
        h('div', { class: 'field' },
          h('div', { class: 'lab' }, h('span', null, '给多少量')),
          h('div', { class: 'seg' }, Object.values(PORTIONS).map((T) => h('button', { class: prod.portion === T.id ? 'on' : '', 'data-portion': T.id, onclick: () => upd({ portion: T.id }) }, T.name, h('small', null, T.id === 'std' ? '　' : `成本 ${T.costMult > 1 ? '+' : '−'}${Math.round(Math.abs(T.costMult - 1) * 100)}%`))))));
    });

    // 时段
    const lim = maxSlots(s);
    const slotCard = h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { class: 'grow', style: { margin: 0 } }, '⏰ 出哪几个时段'), h('span', { class: 'muted' }, `人手最多撑 ${lim} 个`)),
      h('div', { class: 'row wrap', style: { marginTop: '8px' } }, SLOTS.map((S, si) => {
        const closed = spot.closedSlots.includes(S.id);
        const on = s.slots.includes(S.id);
        return h('button', { class: 'chip' + (on ? ' on' : ''), 'data-slot': S.id, style: { padding: '6px 10px', opacity: closed ? '.4' : '1' }, onclick: () => {
          if (closed) return toast('这个时段这里不让摆。');
          let next = on ? s.slots.filter((x) => x !== S.id) : [...s.slots, S.id];
          if (next.length > lim) return toast(`你${s.helpers ? '们' : '一个人'}最多撑 ${lim} 个时段。想多开得雇人（🛠️家当）。`);
          setPlan(s, { slots: next }); App.save(); render();
        } }, `${S.icon} ${S.name}`, s.kind === 'shop' ? '' : ` ¥${spot.fee[si]}`);
      })),
      s.kind === 'shop' ? h('div', { class: 'muted', style: { marginTop: '4px' } }, `店面按天收租 ¥${s.shop.rent}，开不开都要交。`) : null);

    // 预览
    const main = pv.prods[0];
    const be = Number.isFinite(pv.breakeven) ? pv.breakeven : null;
    const short = pv.buyTotal > s.cash;
    const preview = h('div', { class: 'preview' },
      h('div', { style: { gridColumn: '1 / -1' } }, '今天固定开销 ', h('b', { class: 'num' }, money(pv.fixed.total)), h('span', { class: 'lightmuted' }, `（${pv.fixed.items.map((e) => `${e.label.replace(/（.*）/, '')} ${e.amt}`).join(' + ')}）`)),
      h('div', null, '保本要卖 ', h('b', { class: 'num' }, be != null ? `${be} 份` : '卖一份亏一份')),
      h('div', null, '进货要花 ', h('b', { class: 'num', style: short ? { color: '#ff8a80' } : null }, money(pv.buyTotal)), short ? ' ⚠钱不够' : ''),
      h('div', null, '手脚最快能出 ', h('b', { class: 'num' }, `${pv.capacity} 份`)));

    const scroll = h('div', { class: 'scroll' }, view, tb, h('div', { class: 'card' }, news), prodCards, slotCard, preview);
    root.appendChild(hud(App));
    root.appendChild(scroll);
    scroll.scrollTop = scrollTop;
    const total = s.products.reduce((a, p) => a + p.stock, 0);
    const openBtn = h('button', { class: 'btn', id: 'btn-open', onclick: () => {
      if (!s.slots.length || total <= 0) return confirmSheet('今天歇业？', s.kind === 'shop' ? '不开门，房租照交。' : '不出摊就没有收入，熟客会白跑一趟。', '歇一天', () => App.open());
      if (main.margin <= 0) return confirmSheet('卖一份亏一份', `现在每份成本 ¥${r1(main.unitCost)}，卖 ¥${s.products[0].price}。确定这样开档？`, '就这样开', () => App.open());
      App.open();
    } }, !s.slots.length || total <= 0 ? '今天歇业' : '开档！');
    root.appendChild(h('div', { class: 'foot' }, openBtn));
  };
  render();
  return root;
}

// ======================= 营业动画 =======================
const LOST = new Set(['balk', 'soldout', 'price', 'rival', 'unhappy', 'heartburn', 'orderFail', 'cheapSus', 'nofit', 'unaware']);
const WIN = new Set(['happy', 'back', 'orderOk']);

export function runScreen(App, res) {
  const s = App.state; const rep = res.report;
  const spot = s.world.spots[rep.spotId];
  const W = WEATHERS[rep.weather];
  let skip = false;
  const skyEl = h('div', { class: 'sky noon' });
  const bld = buildings(rep.spotId);
  const sunEl = h('div', { class: 'sun', style: { position: 'absolute', right: '22px', top: '70px', fontSize: '40px' } }, W.icon);
  const walkLayer = h('div', { style: { position: 'absolute', left: 0, right: 0, bottom: '1%', height: '26%' } });
  const queueEl = h('div', { class: 'queue' });
  const soldEl = h('div', { class: 'v num' }, '0'); const revEl = h('div', { class: 'v num' }, '¥0'); const lostEl = h('div', { class: 'v num' }, '0');
  const bar = h('i');
  const view = h('div', { class: 'runview', onclick: () => { skip = true; } }, skyEl, sunEl, bld, h('div', { class: 'ground' }), walkLayer, stallArt(s), rivalArt(s), queueEl,
    h('div', { class: 'runhud' },
      h('div', { class: 'cell' }, h('div', { class: 'k' }, '卖出'), soldEl),
      h('div', { class: 'cell' }, h('div', { class: 'k' }, '营业额'), revEl),
      h('div', { class: 'cell' }, h('div', { class: 'k' }, '没做成'), lostEl)),
    h('div', { class: 'skiphint' }, '点屏幕跳过 ⏭'), h('div', { class: 'progress' }, bar));
  const root = h('div', { class: 'screen' }, view);
  const totalTicks = rep.slotsR.reduce((a, r) => a + Math.max(1, r.ticks.length), 0) || 1;
  let doneTicks = 0, sold = 0, rev = 0, lost = 0, lane = 0;
  const laneBusy = [0, 0, 0, 0];
  // 出摊时段越多，每格走得越快：一天的动画控制在十秒上下
  const tickMs = [175, 175, 135, 115][Math.min(3, Math.max(0, rep.slotsR.length - 1))];
  const banner = async (text, ms = 900) => { const b = h('div', { class: 'slotbanner' }, text); view.appendChild(b); await wait(ms); b.remove(); };
  const wait = async (ms) => { if (!skip) await sleep(ms); };
  const bubble = (b) => {
    if (skip) return;
    const S = SEGMENTS[b.seg] || SEGMENTS.commuter;
    const now = Date.now();
    let L = -1;
    for (let k = 0; k < 4; k++) { const c = (lane + k) % 4; if (laneBusy[c] <= now) { L = c; break; } }
    if (L < 0) return;
    laneBusy[L] = now + 3000; lane = L + 1;
    const el = h('div', { class: 'bubble' + (LOST.has(b.kind) ? ' lost' : WIN.has(b.kind) ? ' win' : b.kind === 'regular' ? ' reg' : ''), 'data-who': `${S.emoji} ${b.kind === 'regular' ? '熟客·' : ''}${S.name}`, style: { left: (L % 2 ? 30 : 5) + '%', top: (20.5 + L * 9) + '%' } }, b.text);
    view.appendChild(el); setTimeout(() => el.remove(), 3100);
  };
  const floaty = (text) => { if (skip) return; const f = h('div', { class: 'floaty', style: { left: (12 + Math.random() * 14) + '%', bottom: '50%' } }, text); view.appendChild(f); setTimeout(() => f.remove(), 1000); };

  (async () => {
    await sleep(60);
    if (W.kind === 'rain') view.appendChild(h('div', { style: { position: 'absolute', inset: 0, background: 'repeating-linear-gradient(105deg, transparent 0 14px, rgba(255,255,255,.16) 14px 15px)', pointerEvents: 'none', zIndex: 2 } }));
    for (const n of res.pre || []) await banner(`${n.icon} ${n.text}`, 1700);
    if (res.truce) await banner(`💥 ${res.truce.text}`, 2200);
    if (!rep.slotsR.length) await banner('今天歇业。街上照常热闹，只是与你无关。', 1500);
    for (const R of rep.slotsR) {
      const S = slotOf(R.slot); const si = slotIndex(R.slot);
      skyEl.className = 'sky ' + R.slot;
      walkLayer.innerHTML = '';
      const crowd = SEG_IDS.map((g) => ({ seg: g, n: Math.round((spot.traffic[g][si] || 0) * W.traffic * (isWeekend(rep.day) ? (spot.weekend[g] ?? 1) : 1)) })).filter((c) => c.n > 0);
      for (const w of walkers(crowd, R.slot, s.seed + rep.day, { max: 18, bandH: 90, forks: false })) walkLayer.appendChild(w);
      if (R.blocked) { await banner(`${S.icon} ${S.name}：${R.blocked === 'dodge' ? '躲巡查，没出摊' : R.blocked === 'caught' ? '被请走了' : '没能出摊'}`, 1300); doneTicks += 1; continue; }
      await banner(`${S.icon} ${S.name} ${S.time}`, 700);
      const bubbles = spread(pickQuotes((rep.bubbles || []).filter((b) => b.slot === R.slot), 5), R.ticks.length);
      const price = R.served > 0 ? R.revenue / R.served : 0;
      let stamped = false;
      for (let t = 0; t < R.ticks.length; t++) {
        const T = R.ticks[t];
        sold += T.served; rev += T.served * price; lost += T.balk + T.soldout;
        soldEl.textContent = String(sold); revEl.textContent = money(rev); lostEl.textContent = String(lost);
        if (!skip) {
          queueEl.innerHTML = '';
          const q = Math.min(7, T.queue);
          for (let k = 0; k < q; k++) queueEl.appendChild(h('span', null, PEOPLE[crowd.length ? crowd[(k + t) % crowd.length].seg : 'commuter'][k % 2]));
          if (T.queue > 7) queueEl.appendChild(h('span', { class: 'more' }, `+${T.queue - 7}`));
          if (T.served > 0 && t % 2 === 0) floaty(`+${money(T.served * price)}`);
          if (T.soldout > 0 && !stamped) { stamped = true; view.appendChild(h('div', { class: 'soldstamp' }, '卖光了！')); }
          for (const b of bubbles) if (b.tick === t) bubble(b);
        }
        doneTicks++; bar.style.width = Math.round(doneTicks / totalTicks * 100) + '%';
        await wait(tickMs);
      }
      view.querySelectorAll('.soldstamp').forEach((n) => n.remove());
      await wait(350);
    }
    soldEl.textContent = String(rep.units); revEl.textContent = money(rep.revenue); lostEl.textContent = String(rep.balk + rep.soldout);
    await wait(500);
    App.settle();
  })();
  return root;
}

// 从一堆气泡里挑几句：先保证每种"原因"各有一句，再按出现顺序补满
export function pickQuotes(list, n) {
  const out = []; const kinds = new Set();
  for (const b of list) if (!kinds.has(b.kind)) { kinds.add(b.kind); out.push(b); }
  for (const b of list) { if (out.length >= n) break; if (!out.includes(b)) out.push(b); }
  return out.slice(0, n);
}
// 把挑出来的气泡在一个时段里匀开
function spread(list, ticks) {
  const sorted = list.slice().sort((a, b) => a.tick - b.tick);
  return sorted.map((b, k) => ({ ...b, tick: Math.min(ticks - 1, Math.round((k + 0.4) * ticks / Math.max(1, sorted.length))) }));
}

// 周末 / 平日 "想吃东西的人"之比（只看当前地点、当前出摊时段）
function weekendShare(s) {
  const spot = s.world.spots[s.spotId];
  let wd = 0, we = 0;
  for (const g of SEG_IDS) for (const sid of s.slots) {
    const si = slotIndex(sid); const n = (spot.traffic[g][si] || 0) * SEGMENTS[g].appetite[si];
    wd += n; we += n * (spot.weekend[g] ?? 1);
  }
  return wd > 0 ? we / wd : null;
}

// ======================= 小票 =======================
function satFace(x) { return x == null ? '—' : x > 0.72 ? '😋' : x > 0.55 ? '🙂' : x > 0.42 ? '😐' : '😖'; }

export function settleScreen(App, res) {
  const s = App.state; const rep = res.report;
  const spot = s.world.spots[rep.spotId];
  const W = WEATHERS[rep.weather];
  const fW = s.world.forecast[rep.day];
  const ln = (label, amt, cls = '') => h('div', { class: 'ln ' + cls }, h('span', null, label), h('span', { class: 'num' }, typeof amt === 'number' ? signed(amt) : amt));
  const arrive = SEG_IDS.reduce((a, g) => a + rep.segs[g].arrive, 0);
  const funnelMax = Math.max(1, rep.pass);
  const fbar = (label, n) => h('div', { class: 'f' }, h('span', { class: 'lab' }, label), h('span', { class: 'bar', style: { width: Math.max(1, Math.sqrt(n / funnelMax) * 58) + '%' } }), h('span', { class: 'n num' }, n.toLocaleString('en-US')));
  const losses = [
    ['本来会买，但没注意到你', rep.unaware, '新摊子都这样。招牌、熟客带人、推广能让更多人知道你。'],
    ['嫌贵，没买', rep.priceLost, '按行情价本来会买的人。贵有贵的道理，但得让人看得见。'],
    ['去了对手那儿', rep.toRival, '同一拨想吃这口的人，被隔壁接走了。'],
    ['嫌队长，走了', rep.balk, '出餐速度跟不上高峰。加人、加灶，或者让人愿意等。'],
    ['来了，卖光了', rep.soldout, '备货不够。白跑一趟的熟客会记仇。'],
  ];
  const worst = losses.reduce((a, b) => (b[1] > a[1] ? b : a), losses[0]);
  const elsewhere = Math.max(0, rep.interested - arrive - rep.unaware - rep.priceLost - rep.toRival);
  const why = whyIgnored(s, rep, 2);
  const main = rep.products[0];
  const marginUnit = main.price - main.unitCost;
  const wasteNet = rep.wasteCost - rep.salvage;
  const offItems = (rep.off || []).filter((e) => e.amt);
  const regNow = totalReg(s); const reg0 = Math.round(SEG_IDS.reduce((a, g) => a + rep.segs[g].reg0, 0));
  const rep0 = SEG_IDS.filter((g) => rep.segs[g].served > 0);
  const ms = (rep.milestones || []).length ? h('div', { class: 'mstone' }, rep.milestones.map((m) => h('div', { class: 'ms' }, h('span', { class: 'ic' }, m.icon), h('div', null, h('b', null, m.title), h('div', null, m.text))))) : null;
  const heard = pickQuotes(rep.bubbles || [], 4);
  const heardCard = heard.length ? h('div', { class: 'card' }, h('h3', null, '👂 摊前听到的'),
    heard.map((b) => { const S = SEGMENTS[b.seg] || SEGMENTS.commuter; return h('div', { class: 'heard' + (LOST.has(b.kind) ? ' lost' : '') }, h('span', { class: 'hw' }, `${S.emoji} ${b.kind === 'regular' ? '熟客' : S.name}`), h('span', null, `“${b.text}”`)); })) : null;
  const chatBox = h('div', { class: 'chat' }, h('div', { class: 'hd' }, '街坊们的群聊 · 加载中…'));

  const receipt = h('div', { class: 'receipt' },
    h('h3', null, `第 ${rep.day} 天 · 小票`),
    h('div', { class: 'sub' }, `${spot.name} · ${W.icon}${W.name}${fW && fW !== rep.weather ? `（预报说的是${WEATHERS[fW].name}）` : ''} · ${rep.slots.map((x) => slotOf(x).name).join('+') || '歇业'}`),
    ln('营业额', rep.revenue),
    rep.products.map((p) => ln(`　${CATEGORIES[p.cat].name} ${p.sold} 份 × ¥${p.price}${p.clearSold ? `（含清货 ${p.clearSold}）` : ''}`, '', 's')),
    ln('卖出去的料钱', -rep.cogs),
    wasteNet > 0 ? ln(`倒掉的（${rep.products.reduce((a, p) => a + p.spoiled, 0)} 份）`, -wasteNet) : null,
    rep.fixedItems.map((e) => ln(e.label, -e.amt)),
    rep.other ? ln('活动/平台/赔付等', -rep.other) : null,
    h('hr', { class: 'dash' }),
    h('div', { class: 'total' }, h('span', null, '今天净赚'), h('span', { class: 'v num ' + (rep.profit >= 0 ? 'pos' : 'neg'), id: 'profit-v' }, signed(rep.profit))),
    h('div', { class: 'ln s' }, h('span', null, `现金 ${money(rep.cashStart)} → ${money(rep.cashEnd)}`), h('span', null, `保本线 ${marginUnit > 0 ? Math.ceil(rep.fixed / marginUnit) : '∞'} 份，卖了 ${rep.units}`)),
    offItems.length ? h('div', { class: 'ln s' }, h('span', null, '开档前另有：' + offItems.map((e) => `${e.label} ${signed(e.amt)}`).join('；'))) : null);

  const flow = h('div', { class: 'card' },
    h('h3', null, '👣 人都去哪了'),
    h('div', { class: 'funnel' }, fbar('路过', rep.pass), fbar('想吃东西', rep.interested), fbar('走到摊前', arrive), fbar('买到了', rep.served)),
    h('div', { class: 'lossgrid' }, losses.map((L) => h('div', { class: 'loss' + (L === worst && L[1] >= 5 ? ' worst' : ''), title: L[2] }, h('b', { class: 'num' }, String(L[1])), L[0]))),
    h('div', { class: 'loss', style: { marginTop: '6px' } }, h('b', { class: 'num' }, elsewhere.toLocaleString('en-US')), '压根没考虑你：去了食堂、便利店、别的摊，或者回家吃'),
    why.length ? h('div', { class: 'whybox' }, why.map((w) => h('div', null, `${SEGMENTS[w.seg].emoji} 想吃东西的${SEGMENTS[w.seg].name}有 `, h('b', { class: 'num' }, String(w.interested)), ` 人，只买了 ${w.served} 份：${w.text}。`))) : null,
    h('table', { class: 'tbl', style: { marginTop: '8px' } }, h('tr', null, h('th', null, '谁'), h('th', null, '路过'), h('th', null, '想吃'), h('th', null, '买了'), h('th', null, '吃完')),
      SEG_IDS.filter((g) => rep.segs[g].interested >= 5).sort((a, b) => rep.segs[b].interested - rep.segs[a].interested).slice(0, 4).map((g) => h('tr', null, h('td', null, `${SEGMENTS[g].emoji} ${SEGMENTS[g].name}`), h('td', null, String(rep.segs[g].pass)), h('td', null, String(rep.segs[g].interested)), h('td', null, h('b', null, String(rep.segs[g].served))), h('td', null, satFace(rep.segs[g].sat))))),
    worst[1] >= 5 ? h('div', { class: 'muted', style: { marginTop: '6px' } }, `今天漏得最多的：${worst[0]}（${worst[1]} 人）。${worst[2]}`) : h('div', { class: 'muted', style: { marginTop: '6px' } }, rep.units < 25 && rep.interested > 200 ? '街上想吃东西的人不少，但你卖的不是他们想的那一口——品类、价位和这里的人对不上。' : null));

  const detail = h('div', { class: 'card' },
    h('h3', null, '🧾 货和人'),
    rep.products.map((p) => h('div', { class: 'newsline' }, `${CATEGORIES[p.cat].emoji} 备 ${p.stock}，卖 ${p.sold}，剩 ${p.left}`, p.left > 0 ? `（倒掉 ${p.spoiled}${p.keep ? `，留到明天 ${p.keep}` : ''}）` : '', ` · 出品 ${p.quality} 分`)),
    h('div', { class: 'row wrap', style: { marginTop: '6px' } },
      h('span', { class: 'chip ' + (regNow >= reg0 ? 'good' : 'bad') }, `熟客 ${regNow}（${signed(regNow - reg0) || '0'}）`),
      rep.hb > 0 ? h('span', { class: 'chip bad' }, `🔥 ${rep.hb} 人吃完烧心`) : (main.tier === 'good' && rep.units > 0 ? h('span', { class: 'chip good' }, '没人烧心') : null),
      rep.backflow > 2 ? h('span', { class: 'chip good' }, `回头的客人 +${rep.backflow}`) : null),
    (rep.notes || []).map((n) => h('div', { class: 'muted' }, n.text)),
    (res.impressions || []).map((im) => h('div', { class: 'fx bad', style: { marginTop: '6px' } }, `${CHARACTERS[im.id].emoji} ${CHARACTERS[im.id].name}${{ soldout: '今天来的时候卖光了，白跑一趟。', heartburn: '吃完烧心了。', pricehike: '发现你涨价了，没说什么，但脸色不太好。' }[im.kind] || ''}`)),
    (res.promises || []).map((p) => h('div', { class: 'fx ' + (p.ok ? 'good' : 'bad'), style: { marginTop: '6px' } }, p.text)));

  const root = h('div', { class: 'screen' },
    h('div', { class: 'scroll', style: { paddingTop: '18px' } }, receipt, ms, flow, heardCard, detail, chatBox),
    h('div', { class: 'foot' }, h('button', { class: 'btn', id: 'btn-close', onclick: () => App.afterSettle() }, s.pendingScene ? '收摊——咦，有人找' : '收摊')));

  // 街谈巷议：真实模型或本地模拟，明确标注来源
  (async () => {
    const { facts, _local } = packChatter(s, rep);
    const r = await App.ask('daily_chatter', { facts, _local }, { facts }, 9000);
    const msgs = (r.data && r.data.msgs) || [];
    chatBox.innerHTML = '';
    chatBox.appendChild(h('div', { class: 'hd' }, `"${s.world.districtName}吃货互助群" `, badge(r.src)));
    const rng = rngFor(s.seed, 'av', rep.day);
    for (const m of msgs) chatBox.appendChild(h('div', { class: 'm' }, h('div', { class: 'av' }, rng.pick(['🐱', '🌻', '🍉', '🐶', '🌙', '🍀', '🐟', '🎈'])), h('div', null, h('div', { class: 'nm' }, m.who), h('div', { class: 'bd' }, m.text))));
  })();
  return root;
}

// ======================= 夜间 =======================
export function nightScreen(App, n) {
  const s = App.state;
  const root = h('div', { class: 'screen' });
  const render = () => {
    root.innerHTML = '';
    const nw = netWorth(s);
    const broke = s.cash < 0;
    const room = loanRoom(s);
    const here = n.news.filter((x) => x.here); const far = n.news.filter((x) => !x.here);
    const newsCard = n.news.length ? h('div', { class: 'card' },
      h('h3', null, '🌙 街上的动静'),
      here.map((x) => h('div', { class: 'newsline' }, h('b', null, `${x.emoji} ${x.text}`), x.line ? h('div', null, `"${x.line}" `, badge('ai')) : null, x.why ? h('div', { class: 'muted' }, `为什么：${x.why}`) : null)),
      far.slice(0, 3).map((x) => h('div', { class: 'newsline muted' }, `${x.emoji} 听说：${x.text}`))) : h('div', { class: 'card dark' }, '🌙 今晚街上没什么新鲜事。');
    const wom = n.wom && n.wom.length ? h('div', { class: 'card' }, h('h3', null, '🗣️ 口碑'), n.wom.map((w) => h('div', { class: 'newsline' }, w.text))) : null;
    const invite = n.invite && !s.advisor.sessions.some((x) => x.day === s.day) ? h('div', { class: 'card', style: { border: '2px solid #e11d48' } },
      h('h3', null, '🎙️ 《盘哥盘店》邀请你连麦'),
      h('div', null, `"${s.world.districtName}那个卖${CATEGORIES[s.products[0].cat].name}的，在不在？上来，我给你盘盘。"`),
      h('div', { class: 'muted' }, '盘哥会当着直播间几千人翻你的账本。完成他留的作业，直播间观众会来捧场。'),
      h('div', { class: 'btnrow', style: { marginTop: '8px' } },
        h('button', { class: 'btn paper small', id: 'btn-skip-live', onclick: () => { n.invite = false; s.lastNight.invite = false; App.save(); render(); } }, '今天太累，不去'),
        h('button', { class: 'btn small', id: 'btn-live', onclick: () => App.advisor(() => { n.invite = false; s.lastNight.invite = false; App.night(); }) }, '连麦！'))) : null;
    const brokeCard = broke ? h('div', { class: 'card', style: { border: '2px solid #e2574c' } },
      h('h3', null, '💸 现金见底了'),
      h('div', null, `账上是 ${money(s.cash)}。明天进货的钱都没有。`),
      room.family > 0 ? h('button', { class: 'btn small', style: { marginTop: '8px' }, id: 'btn-loan-family', onclick: () => { takeLoan(s, 'family', Math.min(room.family, Math.max(2000, Math.ceil(-s.cash / 1000) * 1000 + 1500))); App.save(); render(); } }, `跟家里开口（免息，只能借一次，最多 ¥${room.family}）`) : null,
      room.online > 0 ? h('button', { class: 'btn small paper', style: { marginTop: '8px' }, id: 'btn-loan-online', onclick: () => { takeLoan(s, 'online', Math.min(room.online, Math.ceil(-s.cash / 1000) * 1000 + 1500)); App.save(); render(); } }, '点开"秒到贷"（日息 0.6%）') : null,
      h('button', { class: 'btn small ghost', style: { marginTop: '8px', color: '#3a2a1c', borderColor: '#cdb98f' }, id: 'btn-giveup', onclick: () => confirmSheet('认赔离场？', '不借了。把车和设备卖掉，这一局到此为止。', '收摊回家', () => { s.flags.refuseLoan = true; App.nextDay(); }) }, '不借了，认赔')) : null;
    const sum = h('div', { class: 'card dark' },
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'lightmuted' }, '身家（现金+存货+设备折价−欠款）'), h('div', { class: 'big num' }, money(nw))),
        h('div', { class: 'right' }, h('div', { class: 'lightmuted' }, '欠款'), h('div', { class: 'num' }, money(totalDebt(s))))),
      h('div', { class: 'bars', style: { marginTop: '8px', height: '46px' } }, miniBars(s)),
      h('div', { class: 'lightmuted', style: { marginTop: '4px' } }, `每日净利 · 还剩 ${DAYS_TOTAL - s.day} 天`));
    root.appendChild(h('div', { class: 'scroll', style: { paddingTop: '22px' } }, brokeCard, invite, newsCard, wom, sum));
    root.appendChild(h('div', { class: 'foot' }, h('button', { class: 'btn' + (broke ? ' disabled' : ''), id: 'btn-sleep', onclick: () => App.nextDay() }, s.day >= DAYS_TOTAL ? '二十八天到了，算总账' : `睡觉。明天第 ${s.day + 1} 天`)));
  };
  render();
  return root;
}

export function miniBars(s) {
  const H = s.history;
  const max = Math.max(1, ...H.map((x) => Math.abs(x.profit)));
  const bars = [];
  for (let d = 0; d < DAYS_TOTAL; d++) {
    const x = H[d];
    if (!x) { bars.push(h('i', { style: { height: '1px', background: 'rgba(255,255,255,.2)' } })); continue; }
    bars.push(h('i', { class: x.profit < 0 ? 'neg' : '', title: `第${x.day}天 ${signed(x.profit)}`, style: { height: Math.max(2, Math.abs(x.profit) / max * 100) + '%', alignSelf: 'flex-end', background: x.profit < 0 ? '#e2574c' : '#2e9e5b' } }));
  }
  return bars;
}
