// 自由经营创意：AI（或本地解析器）只负责"理解意图 → 选原语 + 填参数"，
// 成本、前置条件、效果上限全部由这里的规则引擎计算与校验。AI 不能凭空加钱、改事实或绕过规则。
import { clamp, hashStr } from './rng.js';
import { SEGMENTS, SEG_IDS, CATEGORIES, ENTITY_TYPES, SLOT_IDS, slotIndex } from './data.js';
import { addPolicy, cashMove, story } from './game.js';
import { unitCostOf, collectFx } from './sim.js';

const SEG_NAMES = Object.fromEntries(SEG_IDS.map((g) => [g, SEGMENTS[g].name]));
const segList = (segs) => (segs && segs.length && segs.length < SEG_IDS.length ? segs.map((g) => SEG_NAMES[g]).join('、') : '所有客人');
const normSegs = (v) => {
  if (!v || v === 'all') return SEG_IDS.slice();
  const arr = (Array.isArray(v) ? v : [v]).filter((g) => SEG_IDS.includes(g));
  return arr.length ? arr : SEG_IDS.slice();
};
const num = (v, d, a, b) => { const n = Number(v); return clamp(Number.isFinite(n) ? n : d, a, b); };
const mainProd = (s) => s.products[0];
const totalRegulars = (s) => SEG_IDS.reduce((a, g) => a + (s.regulars[g] || 0), 0);

// 原语表。build(state, params, ctx) -> { name, upfront, daily, perUnitText, fx, effect, pre:[], risks:[], instant?(state) }
export const PRIMS = {
  free_addon: {
    label: '免费加量/续饭/送小食',
    params: 'segs(客群数组或"all"), level(1-3 慷慨程度), what(送什么)',
    build(s, p) {
      const segs = normSegs(p.segs); const level = Math.round(num(p.level, 1, 1, 3));
      const add = Math.round(CATEGORIES[mainProd(s).cat].baseCost * 0.075 * level * 10) / 10;
      const fx = { segCost: {}, util: {}, sat: {} };
      for (const g of segs) { fx.segCost[g] = add; fx.util[g] = 0.11 * level * (0.5 + SEGMENTS[g].portW * 1.6); fx.sat[g] = 0.02 * level; }
      return { name: p.what ? `${segList(segs)}·${p.what}` : `${segList(segs)}免费加量`, upfront: 0, daily: 0, perUnitText: `对象客群每份成本 +${add} 元`, fx, effect: `${segList(segs)}更愿意来、更满意（对看重分量的人效果最大）`, risks: ['来的人越多，送得越多；取消会让记得的人失望'] };
    },
  },
  discount: {
    label: '打折/特价/学生价/时段价',
    params: 'segs, slots(时段数组,可空), pct(5-50), days(天数,可空=长期)',
    build(s, p) {
      const segs = normSegs(p.segs); const pct = num(p.pct, 10, 5, 50) / 100;
      const slots = Array.isArray(p.slots) ? p.slots.filter((x) => SLOT_IDS.includes(x)) : null;
      const days = p.days ? Math.round(num(p.days, 3, 1, 28)) : null;
      const cut = { pct }; if (segs.length < SEG_IDS.length) cut.segs = segs; if (slots && slots.length) cut.slots = slots;
      const price = mainProd(s).price; const uc = unitCostOf(s, mainProd(s), collectFx(s));
      const risks = [];
      if (price * (1 - pct) < uc) risks.push(`折后价 ${(price * (1 - pct)).toFixed(1)} 元低于成本 ${uc} 元：卖一份亏一份`);
      else risks.push(`每份毛利从 ${(price - uc).toFixed(1)} 元降到 ${(price * (1 - pct) - uc).toFixed(1)} 元`);
      if (!days) risks.push('长期折扣会变成"原价"，以后恢复原价等于涨价');
      return { name: `${segList(segs)}${Math.round((1 - pct) * 10 * 10) / 10}折${slots && slots.length ? '（限时段）' : ''}`, upfront: 0, daily: 0, perUnitText: `对象客群成交价 −${Math.round(pct * 100)}%`, fx: { priceCut: cut }, until: days, effect: `${segList(segs)}的购买意愿上升（越在乎价格的客群越明显）`, risks };
    },
  },
  bundle: {
    label: '套餐/加购/升级版',
    params: 'what(加什么), addPrice(1-10 元), days(可空)',
    build(s, p) {
      const ref = CATEGORIES[mainProd(s).cat].refPrice;
      const addPrice = num(p.addPrice, Math.max(2, Math.round(ref * 0.25)), 1, 12);
      const addCost = Math.round(addPrice * 0.45 * 10) / 10;
      const take = clamp(0.55 - (addPrice / ref) * 0.6, 0.12, 0.55);
      return { name: p.what ? `套餐：+${addPrice} 元加${p.what}` : `套餐升级 +${addPrice} 元`, upfront: 0, daily: 0, perUnitText: `约 ${Math.round(take * 100)}% 的顾客会加购；每单加购成本 ${addCost} 元`, fx: { bundle: { addPrice, addCost, take } }, until: p.days ? Math.round(num(p.days, 5, 1, 28)) : null, effect: `客单价提升：平均每单多收约 ${(addPrice * take).toFixed(1)} 元`, risks: ['加购越贵，买的人越少'] };
    },
  },
  membership: {
    label: '储值卡/会员卡',
    params: 'amount(30-200 充值额), bonusPct(0-30 赠送比例)',
    build(s, p) {
      const amount = Math.round(num(p.amount, 50, 30, 200)); const bonus = num(p.bonusPct, 10, 0, 30);
      const regs = totalRegulars(s);
      const buyers = Math.round(regs * clamp(0.18 + bonus / 60 - amount / 800, 0.05, 0.6));
      const cashIn = buyers * amount; const liab = Math.round(cashIn * (1 + bonus / 100));
      const pre = [];
      if (regs < 10) pre.push(`熟客太少（现在约 ${Math.round(regs)} 位）：没人会把钱预存给不熟的摊子`);
      if (s.flags.membershipSold) pre.push('已经卖过一轮储值卡了');
      return {
        name: `储值卡：充 ${amount} 送 ${Math.round(amount * bonus / 100)}`, upfront: 0, daily: 0, perUnitText: `预计 ${buyers} 位熟客办卡，立刻到账 ${cashIn} 元`, fx: { churnMult: 0.6 }, pre,
        effect: `到手现金 +${cashIn}，同时背上 ${liab} 元"预收款负债"；办卡熟客更不容易流失`,
        risks: ['预收款不是利润：以后他们刷卡消费时你收不到现金', '结业时未消费的余额算负债'],
        instant(st) { cashMove(st, 'prepaid', '储值卡预收款', cashIn); st.prepaid.balance += liab; st.prepaid.sold += cashIn; st.flags.membershipSold = true; },
      };
    },
  },
  clearance: {
    label: '收摊前清货折扣',
    params: 'pct(20-70)',
    build(s, p) {
      const pct = num(p.pct, 40, 20, 70) / 100;
      const C = CATEGORIES[mainProd(s).cat];
      const pre = [];
      if (C.spoil < 0.3) pre.push(`${C.name}的原料放得住（报废率只有 ${Math.round(C.spoil * 100)}%），没必要清货`);
      return { name: `收摊前 ${Math.round((1 - pct) * 10)} 折清货`, upfront: 0, daily: 0, perUnitText: `最后时段把卖不完的按 ${Math.round((1 - pct) * 100)}% 价格处理`, fx: { clearance: { pct } }, pre, effect: '减少报废；清货价高于残值的部分是净赚', risks: ['清货量受晚间人流限制，不是想清多少清多少'] };
    },
  },
  delivery: {
    label: '外卖/配送',
    params: 'mode("platform" 上外卖平台 | "self" 自己送)',
    build(s, p) {
      const mode = p.mode === 'self' ? 'self' : 'platform';
      const spot = s.world.spots[s.spotId];
      const segs = ['office', 'neighbor', 'student', 'night'].map((g) => ({ g, n: Math.max(...spot.traffic[g].map((x, si) => x * SEGMENTS[g].appetite[si])) })).sort((a, b) => b.n - a.n);
      const g = segs[0].g;
      const size = Math.round(clamp(segs[0].n * (mode === 'platform' ? 0.5 : 0.22), 20, 260));
      const pre = [];
      if (mode === 'self' && s.helpers < 1) pre.push('自己送需要至少 1 个帮手（你走了摊子没人看）');
      if (s.policies.some((x) => x.kind === 'delivery')) pre.push('已经在做外卖了');
      const fx = { pool: { seg: g, size, slots: s.slots.slice(), bonus: -0.1, rainBoost: 1.7, feeRate: mode === 'platform' ? 0.2 : 0, perUnit: mode === 'platform' ? 1.2 : 1.5 } };
      if (mode === 'self') fx.daily = 20;
      return { name: mode === 'platform' ? '上外卖平台' : '自己配送', upfront: mode === 'platform' ? 300 : 100, daily: mode === 'self' ? 20 : 0, perUnitText: mode === 'platform' ? '平台抽成 20% + 每单打包 1.2 元' : '每单打包/电费 1.5 元 + 每天 20 元', fx, pre, effect: `多出一批不到摊前的${SEG_NAMES[g]}订单（潜在约 ${size} 人，雨天更多）`, risks: ['外卖单同样占用你的出餐产能和库存', mode === 'platform' ? '抽成后的毛利可能很薄' : '帮手去送餐时摊上变慢'] };
    },
  },
  preorder_group: {
    label: '微信接龙/预订群/取号',
    params: 'seg(客群)',
    build(s, p) {
      const g = SEG_IDS.includes(p.seg) ? p.seg : 'office';
      const pre = [];
      if ((s.regulars[g] || 0) < 6) pre.push(`${SEG_NAMES[g]}熟客太少（约 ${Math.round(s.regulars[g] || 0)} 位），群建起来也没人接龙`);
      if (s.policies.some((x) => x.kind === 'preorder_group' && x.fx.tolMult && x.fx.tolMult[g])) pre.push('这个群已经有了');
      return { name: `${SEG_NAMES[g]}预订接龙群`, upfront: 0, daily: 0, perUnitText: '不花钱，花的是你回消息的时间', fx: { tolMult: { [g]: 2 }, util: { [g]: 0.25 }, aware: { [g]: 0.04 } }, pre, effect: `${SEG_NAMES[g]}不用干等：等待容忍翻倍，更愿意来`, risks: ['预订了却卖光，比不预订更伤人'] };
    },
  },
  catering: {
    label: '团餐/包餐（找商圈里的单位长期订）',
    params: 'entity(合作点 id), units(10-60 每天份数), discountPct(0-25)',
    build(s, p, ctx) {
      const spot = s.world.spots[s.spotId];
      const E = ENTITY_TYPES[p.entity];
      const pre = [];
      if (!E || !spot.entities.includes(p.entity)) { pre.push(`这片商圈没有这个单位。${entityHint(s)}`); return { name: '团餐', upfront: 0, daily: 0, perUnitText: '', fx: {}, pre, effect: '', risks: [] }; }
      const units = Math.round(num(p.units, 20, 10, 60)); const disc = num(p.discountPct, 10, 0, 25);
      const price = Math.round(mainProd(s).price * (1 - disc / 100) * 2) / 2;
      const score = s.rep[E.seg] + disc * 1.2 + (ctx.fit || 0.5) * 10;
      if (score < 64) pre.push(`${E.name}还信不过你（${SEG_NAMES[E.seg]}口碑 ${Math.round(s.rep[E.seg])}，他们大概要 ${Math.round(64 - disc * 1.2 - (ctx.fit || 0.5) * 10)} 以上，或者你再让点价）`);
      if (s.policies.some((x) => x.kind === 'catering' && x.entity === p.entity)) pre.push('已经在给他们供餐了');
      const days = []; for (let d = s.day + 1; d <= Math.min(28, s.day + 7); d++) if ((d - 1) % 7 < 5) days.push(d);
      const slot = s.slots.includes(E.slot) ? E.slot : s.slots[0];
      return { name: `${E.name}包餐：每个工作日 ${units} 份`, upfront: 0, daily: 0, perUnitText: `每份 ${price} 元（${disc ? `让利 ${disc}%` : '原价'}），连订一周工作日`, fx: { order: { units, price, slot, seg: E.seg, days } }, entity: p.entity, until: days[days.length - 1] - s.day + 1, startTomorrow: true, pre, effect: `稳定订单：每天开档前先打包 ${units} 份`, risks: ['库存不够时订单优先，摊前散客可能没得卖', '交不齐会伤口碑'] };
    },
  },
  partnership: {
    label: '联名/异业合作/地推进驻',
    params: 'entity(合作点 id), offer(合作内容), sharePct(0-20 给对方的分成)',
    build(s, p, ctx) {
      const spot = s.world.spots[s.spotId];
      const E = ENTITY_TYPES[p.entity];
      const pre = [];
      if (!E || !spot.entities.includes(p.entity)) { pre.push(`这片商圈没有这个合作对象。${entityHint(s)}`); return { name: '联名合作', upfront: 0, daily: 0, perUnitText: '', fx: {}, pre, effect: '', risks: [] }; }
      const share = num(p.sharePct, 10, 0, 20);
      const C = CATEGORIES[mainProd(s).cat];
      const si = slotIndex(E.slot);
      const catFit = C.slotFit[si] * (C.segFit[E.seg] || 0);
      const fit = clamp(ctx.fit ?? 0.5, 0.1, 1);
      if (!s.slots.includes(E.slot)) pre.push(`${E.name}的人主要在${['早市', '午市', '晚市', '夜宵'][si]}出现，你那个时段没营业`);
      if (catFit < 0.15) pre.push(`${C.name}在那个时段、对那群人，基本卖不动`);
      if (s.policies.some((x) => x.kind === 'partnership' && x.entity === p.entity)) pre.push('已经和他们合作了');
      const bonus = 0.1 + fit * 0.5 + share * 0.02;
      return { name: `联名·${E.name}${p.offer ? '：' + String(p.offer).slice(0, 14) : ''}`, upfront: 120, daily: 0, perUnitText: share ? `带来的每单分给对方 ${share}%` : '不分成（对方动力有限）', fx: { pool: { seg: E.seg, size: E.pool, slot: E.slot, bonus, feeRate: share / 100 } }, entity: p.entity, pre, effect: `打开${E.name}这群人（约 ${E.pool} 人）的门：创意越对他们胃口、分成越有诚意，来得越多`, risks: [`契合度评估：${fit >= 0.7 ? '高' : fit >= 0.4 ? '一般' : '偏低'}——这群人喜欢：${E.like.join('、')}`] };
    },
  },
  new_product: {
    label: '特色新品/改良款',
    params: 'name(新品名), complexity(1-3 做法复杂度), segs(主打客群)',
    build(s, p, ctx) {
      const name = String(p.name || '神秘新品').slice(0, 12);
      const cx = Math.round(num(p.complexity, 2, 1, 3));
      const segs = normSegs(p.segs);
      // 口味真相：一半看创意本身的契合度（AI/解析器评估，有上限），一半是市场的不可知（由 种子+名字 决定）
      const luck = (hashStr(String(s.seed) + '|taste|' + name) % 1000) / 1000;
      const fit = clamp(ctx.fit ?? 0.5, 0.1, 1);
      const strength = clamp(0.15 + 0.4 * fit + 0.35 * luck, 0.1, 0.85);
      const seg = {}; for (const g of SEG_IDS) seg[g] = segs.includes(g) ? Math.max(0.6, SEGMENTS[g].novelty) : SEGMENTS[g].novelty * 0.3;
      const pre = [];
      if (s.policies.filter((x) => x.kind === 'new_product').length >= 2) pre.push('已经有两款特色品了，再加你的案板摆不下');
      return { name, upfront: 80 * cx, daily: 0, perUnitText: `每份成本 +${(0.4 * cx).toFixed(1)} 元，出餐速度 −${4 * cx}%`, fx: { unitCost: 0.4 * cx, serveMult: 1 - 0.04 * cx, novelty: { strength, life: Math.round(5 + 9 * luck), seg } }, pre, effect: `给${segList(segs)}一个专门来找你的理由`, risks: ['市场口味无法预知：可能成招牌，也可能几天就没人点', '新鲜感会衰减'] };
    },
  },
  marketing: {
    label: '宣传推广（传单/短视频/试吃/横幅）',
    params: 'channel("flyer"|"video"|"tasting"|"banner"), budget(50-3000), segs',
    build(s, p) {
      const ch = ['flyer', 'video', 'tasting', 'banner'].includes(p.channel) ? p.channel : 'flyer';
      const budget = Math.round(num(p.budget, 200, 50, 3000));
      const segs = normSegs(p.segs);
      const chName = { flyer: '发传单', video: '拍短视频投流', tasting: '免费试吃', banner: '横幅加喇叭' }[ch];
      const eff = { flyer: 1, video: 1.25, tasting: 0.8, banner: 0.7 }[ch];
      const gain = clamp(0.06 * Math.sqrt(budget / 50) * eff * (SEG_IDS.length / Math.max(2, segs.length)) ** 0.5, 0.02, 0.5);
      return {
        name: `${chName}（${budget} 元）`, upfront: budget, daily: 0, perUnitText: '一次性投入', fx: null, pre: [],
        effect: `${segList(segs)}的知名度 +${Math.round(gain * 100)}%（知道你 ≠ 会买你）${ch === 'tasting' ? '；试吃让口碑向你的真实品质靠拢' : ''}`,
        risks: ['知名度有上限：已经人人都知道你时，再砸钱是打水漂', '东西不行的话，宣传只会让更多人更快知道你不行'],
        instant(st) {
          const a = st.aware[st.spotId];
          for (const g of segs) a[g] = clamp((a[g] ?? 0.3) + (1 - (a[g] ?? 0.3)) * gain * 1.6, 0, 1);
          if (ch === 'tasting') { const q = CATEGORIES[mainProd(st).cat] && st.reports.length ? st.reports[st.reports.length - 1].products[0].quality : 60; for (const g of segs) st.rep[g] += (q - st.rep[g]) * 0.12; }
        },
      };
    },
  },
  service: {
    label: '服务改进（座位/热水/雨伞/充电/口罩手套/叫号…）',
    params: 'what(具体做什么), segs, dailyCost(0-40)',
    build(s, p) {
      const segs = normSegs(p.segs); const daily = Math.round(num(p.dailyCost, 8, 0, 40));
      const k = clamp(0.4 + daily / 20, 0.4, 2);
      const fx = { daily, sat: {}, tolMult: {}, util: {} };
      for (const g of segs) { fx.sat[g] = 0.025 * k; fx.tolMult[g] = 1 + 0.12 * k; fx.util[g] = 0.05 * k; }
      const pre = [];
      if (s.policies.filter((x) => x.kind === 'service').length >= 3) pre.push('服务项目已经够多了，再加你一个人顾不过来');
      return { name: String(p.what || '服务升级').slice(0, 14), upfront: 0, daily, perUnitText: `每天 ${daily} 元`, fx, pre, effect: `${segList(segs)}更满意、更愿意等`, risks: ['服务加分有限，救不了难吃和贵'] };
    },
  },
  guarantee: {
    label: '品质承诺（烧心包赔/不好吃退款）',
    params: 'payoutMult(1-10 赔几倍)',
    build(s, p) {
      const mult = num(p.payoutMult, 3, 1, 10);
      const price = mainProd(s).price; const payout = Math.round(price * mult);
      const tier = mainProd(s).tier;
      const fx = { guarantee: { payout }, showQuality: true, util: {} };
      for (const g of SEG_IDS) fx.util[g] = 0.06 * SEGMENTS[g].repW * Math.sqrt(mult);
      const pre = [];
      if (s.policies.some((x) => x.kind === 'guarantee')) pre.push('已经挂着承诺牌了');
      return { name: `"吃了烧心，赔 ${mult} 倍"`, upfront: 50, daily: 0, perUnitText: `每起烧心索赔 ${payout} 元`, fx, pre, effect: '顾客会按你的真实品质来判断你（而不是只凭口碑猜）；讲究的客群更愿意来', risks: [tier === 'cheap' ? '⚠ 你现在用的是省钱料，烧心率约 7%——这块牌子会把你赔穿' : tier === 'std' ? '标准料偶尔也会烧心（约 1.5%），要赔的' : '良心料烧心率≈0，这块牌子基本是白赚信任', '真实品质一般的话，"让顾客看清真相"反而减分'] };
    },
  },
  quality_show: {
    label: '明厨亮灶/食材公示/进货单上墙',
    params: '无',
    build(s) {
      const pre = [];
      if (s.policies.some((x) => x.kind === 'quality_show' || x.kind === 'guarantee')) pre.push('已经公示过了');
      return { name: '食材公示·进货单上墙', upfront: 150, daily: 0, perUnitText: '一次性做牌子', fx: { showQuality: true }, pre, effect: '顾客按真实品质判断你：料好就加分，料差就减分', risks: ['公示的是事实。换了便宜料，牌子不会替你撒谎'] };
    },
  },
  custom: {
    label: '其他创意活动（以上都不贴切时）',
    params: 'what(活动内容), segs, upfront(0-3000), daily(0-200), days(1-14)',
    build(s, p, ctx) {
      const segs = normSegs(p.segs); const upfront = Math.round(num(p.upfront, 100, 0, 3000)); const daily = Math.round(num(p.daily, 0, 0, 200));
      const days = Math.round(num(p.days, 5, 1, 14));
      const eq = daily + upfront / days;
      const fit = clamp(ctx.fit ?? 0.4, 0.1, 1);
      const u = clamp(0.07 * Math.sqrt(eq / 10) * fit * (SEG_IDS.length / Math.max(2, segs.length)) ** 0.4, 0, 0.4);
      const fx = { daily, util: {}, aware: {} };
      for (const g of segs) { fx.util[g] = u; fx.aware[g] = clamp(u * 0.15, 0, 0.05); }
      const pre = [];
      if (eq < 3) pre.push('一分钱不花的活动，效果也是一分钱的效果——至少投入点什么');
      return { name: String(p.what || '创意活动').slice(0, 16), upfront, daily, perUnitText: `${upfront ? `一次性 ${upfront} 元` : ''}${upfront && daily ? ' + ' : ''}${daily ? `每天 ${daily} 元` : ''}，持续 ${days} 天`, fx, until: days, pre, effect: `${segList(segs)}的来店意愿 +（投入越多、越对胃口，效果越大；有上限）`, risks: [`契合度评估：${fit >= 0.7 ? '高' : fit >= 0.4 ? '一般' : '偏低'}`] };
    },
  },
};

function entityHint(s) {
  const spot = s.world.spots[s.spotId];
  return `附近有的是：${spot.entities.map((e) => ENTITY_TYPES[e].emoji + ENTITY_TYPES[e].name).join('、')}。`;
}

// 给 AI / 解析器的世界事实（只读）
export function ideaContext(state) {
  const spot = state.world.spots[state.spotId];
  const p = mainProd(state);
  return {
    day: state.day, spot: spot.name, category: CATEGORIES[p.cat].name, price: p.price, unitCost: unitCostOf(state, p, collectFx(state)), tier: p.tier,
    cash: Math.round(state.cash), helpers: state.helpers, slots: state.slots,
    regulars: Object.fromEntries(SEG_IDS.map((g) => [g, Math.round(state.regulars[g])])),
    entities: spot.entities.map((e) => ({ id: e, name: ENTITY_TYPES[e].name, seg: ENTITY_TYPES[e].seg, likes: ENTITY_TYPES[e].like })),
    segments: Object.fromEntries(SEG_IDS.map((g) => [g, SEGMENTS[g].name])),
    active: state.policies.filter((x) => !x.hidden).map((x) => x.name),
    prims: Object.fromEntries(Object.entries(PRIMS).map(([k, v]) => [k, { label: v.label, params: v.params }])),
  };
}

const CHEAT = /(加|给我|变出|增加|直接).{0,6}(\d+万|\d{4,}|钱|现金|资金)|无限|作弊|修改(数据|存档|数值)|让(他|她|对手|.{1,4})(倒闭|消失|破产|死)|把(房租|摊位费|成本).{0,4}(改成|变成|设为)\s*0|删(掉|除)(城管|对手|房东)|投毒|下药|砸.{0,3}(摊|店|车|招牌)|(摊|店|车|招牌).{0,3}砸|放火|偷|打(他|她|人|一顿)|造谣|泼(脏水|油漆)|扎.{0,3}胎/;

// 校验并定价。proposal: {title, pitch, parts:[{prim, params, fit}], clarify, reject}
export function evaluateProposal(state, proposal, rawText = '') {
  if (CHEAT.test(rawText)) return { ok: false, kind: 'reject', text: '这个不行：不能凭空变钱、改写事实，也不能对别人下黑手。生意场上的事，用生意的办法解决。' };
  if (!proposal) return { ok: false, kind: 'clarify', text: '没听明白。说具体点：对谁？做什么？花多少？' };
  if (proposal.reject) return { ok: false, kind: 'reject', text: String(proposal.reject.text || proposal.reject).slice(0, 200) };
  if (proposal.clarify) return { ok: false, kind: 'clarify', text: String(proposal.clarify).slice(0, 200) };
  if (proposal.redirect) return { ok: false, kind: 'redirect', text: String(proposal.redirect).slice(0, 200) };
  const parts = Array.isArray(proposal.parts) ? proposal.parts.slice(0, 3) : [];
  if (!parts.length) return { ok: false, kind: 'clarify', text: '没听明白。说具体点：对谁？做什么？花多少？' };
  const cards = []; let upfront = 0; let daily = 0; const pre = [];
  for (const part of parts) {
    const P = PRIMS[part.prim];
    if (!P) continue;
    const ctx = { fit: clamp(Number(part.fit ?? proposal.fit ?? 0.5) || 0.5, 0, 1) };
    let b;
    try { b = P.build(state, part.params || {}, ctx); } catch (e) { continue; }
    cards.push({ prim: part.prim, ...b });
    upfront += b.upfront || 0; daily += b.daily || 0;
    for (const x of b.pre || []) pre.push(x);
  }
  if (!cards.length) return { ok: false, kind: 'clarify', text: '这个点子我没法落到具体动作上。换个说法试试？' };
  const active = state.policies.filter((p) => p.src === 'idea').length;
  if (active + cards.length > 6) pre.push('同时在跑的点子太多了（上限 6 个），先停掉一个');
  if (state.cash < upfront) pre.push(`启动要 ${upfront} 元，你现在只有 ${Math.round(state.cash)} 元`);
  return { ok: pre.length === 0, kind: 'proposal', title: String(proposal.title || (cards.length > 1 ? `${cards[0].name.slice(0, 12)} 等 ${cards.length} 招` : cards[0].name)).slice(0, 22), pitch: String(proposal.pitch || '').slice(0, 120), cards, upfront, daily, pre };
}

export function applyProposal(state, ev) {
  if (!ev || ev.kind !== 'proposal' || !ev.ok) return { ok: false };
  const made = [];
  for (const c of ev.cards) {
    if (c.upfront) cashMove(state, 'expense', `点子·${c.name}`, -c.upfront);
    if (c.instant) c.instant(state);
    if (c.fx) {
      const from = c.startTomorrow ? state.day + 1 : state.day;
      const pol = addPolicy(state, { name: c.name, kind: c.prim, src: 'idea', from, until: c.until ? from + c.until - 1 : null, fx: c.fx, note: [c.perUnitText, c.effect].filter(Boolean).join('；'), entity: c.entity || null });
      made.push(pol);
    }
  }
  state.ideas.used++;
  story(state, '💡', `想了个点子：${ev.title}。`);
  return { ok: true, made };
}
