// 重点顾客：有身份、预算、偏好、记忆和承诺。普通客流由 sim.js 统计模拟。
// 每个"桥段(beat)"读取真实状态生成台词，选项的后果是结构化的（政策/订单/口碑/熟客），由引擎执行。
import { rngFor, clamp } from './rng.js';
import { SEGMENTS, SEG_IDS, CATEGORIES, TIERS, SLOT_IDS, slotIndex, START_AWARE } from './data.js';
import { addPolicy, addMod, story, cashMove } from './game.js';
import { unitCostOf, collectFx } from './sim.js';

export const CHARACTERS = {
  zhang: { id: 'zhang', name: '老张', title: '钢筋班班长', seg: 'worker', emoji: '👷', color: '#f5a623', voice: '嗓门大，实在，爱开玩笑，认死理。说话带"嘛""咯"。最看重吃饱和实惠，讨厌被糊弄。' },
  lin: { id: 'lin', name: '小林', title: '写字楼白领', seg: 'office', emoji: '👩‍💼', color: '#4a90e2', voice: '语速快，礼貌但没耐心，时间按分钟算。看重速度和卫生，会在办公室群里实时播报。' },
  wang: { id: 'wang', name: '王姨', title: '广场舞队队长', seg: 'neighbor', emoji: '👵', color: '#d0021b', voice: '热心、精明、消息灵通，爱砍价，自称"姨不是差这一块钱"。满意了全小区替你宣传，不满意全小区都知道。' },
  man: { id: 'man', name: '小满', title: '高二学生', seg: 'student', emoji: '🎒', color: '#7ed321', voice: '社牛，脑洞大，生活费紧张，什么新奇都想试，说话带网络口头禅但不过分。' },
  kai: { id: 'kai', name: '凯哥', title: '夜班代驾', seg: 'night', emoji: '🛵', color: '#9013fe', voice: '夜里才上班，见多识广，讲义气，话糙理不糙。' },
  hao: { id: 'hao', name: '阿豪', title: '探店博主', seg: null, emoji: '🤳', color: '#ff5e8a', voice: '镜头前热情夸张，"家人们"不离口；镜头后精打细算，只认数据和报价。' },
};

export function initCustomers(state) {
  // 选当前点位最有分量的 3 个客群对应的角色 + 阿豪
  const spot = state.world.spots[state.spotId];
  const cat = state.products[0].cat;
  const score = (g) => spot.traffic[g].reduce((s, n, si) => s + n * SEGMENTS[g].appetite[si] * CATEGORIES[cat].slotFit[si] * (CATEGORIES[cat].segFit[g] || 0), 0);
  const segChar = { worker: 'zhang', office: 'lin', neighbor: 'wang', student: 'man', night: 'kai' };
  const segs = Object.keys(segChar).sort((a, b) => score(b) - score(a)).slice(0, 3);
  for (const g of segs) ensureChar(state, segChar[g]);
  ensureChar(state, 'hao');
}
export function ensureChar(state, id) {
  if (!state.customers[id]) {
    state.customers[id] = { id, aff: 0, met: false, visits: 0, memory: [], done: {}, lastBeat: 0, promises: [] };
  }
  return state.customers[id];
}
export function remember(c, day, type, text, data) {
  c.memory.push({ day, type, text, data: data || null });
  if (c.memory.length > 14) c.memory.splice(0, c.memory.length - 14);
}
export function affAdd(c, n) { c.aff = clamp(c.aff + n, -100, 100); }
const lastOf = (c, type) => { for (let i = c.memory.length - 1; i >= 0; i--) if (c.memory[i].type === type) return c.memory[i]; return null; };

function repAdd(state, g, n) { state.rep[g] = clamp(state.rep[g] + n, 0, 100); }
function regAdd(state, g, n) { state.regulars[g] = Math.max(0, (state.regulars[g] || 0) + n); }
function awareAdd(state, g, n) {
  const a = state.aware[state.spotId]; a[g] = clamp((a[g] ?? START_AWARE) + n, 0, 1);
}
const fmt = (n) => (Math.round(n * 10) / 10).toString();
const mainProd = (state) => state.products[0];
const catName = (state) => CATEGORIES[mainProd(state).cat].name;
function bestSlotForSeg(state, g) {
  const spot = state.world.spots[state.spotId];
  let best = state.slots[0], bs = -1;
  for (const sid of state.slots) {
    const si = slotIndex(sid);
    const s = spot.traffic[g][si] * SEGMENTS[g].appetite[si];
    if (s > bs) { bs = s; best = sid; }
  }
  return best;
}

// ---------- 每日自动记忆：重点顾客也是来吃饭的 ----------
export function dailyImpressions(state, report) {
  const out = [];
  for (const id in state.customers) {
    const c = state.customers[id];
    const ch = CHARACTERS[id];
    if (!ch.seg || !c.met) continue;
    const s = report.segs[ch.seg];
    if (!s) continue;
    const rng = rngFor(state.seed, 'imp', state.day, id);
    if (!rng.chance(SEGMENTS[ch.seg].visit + 0.15)) continue; // 今天没来
    c.visits++;
    const prod = mainProd(state);
    const last = c.lastPricePaid;
    if (s.served === 0 && s.soldout > 0) {
      affAdd(c, -4); remember(c, state.day, 'soldout', `第${state.day}天来的时候卖光了，白跑一趟`);
      out.push({ id, kind: 'soldout' });
    } else if (s.hb > 0 && rng.chance(Math.min(0.8, s.hb / Math.max(3, s.served) * 6))) {
      affAdd(c, -10); remember(c, state.day, 'heartburn', `第${state.day}天吃完烧心了`);
      c.pendingHeartburn = true;
      out.push({ id, kind: 'heartburn' });
    } else if (last && prod.price > last * 1.05) {
      affAdd(c, -5); remember(c, state.day, 'pricehike', `第${state.day}天发现涨价了：${fmt(last)}→${fmt(prod.price)}`);
      c.pendingPriceHike = { from: last, to: prod.price };
      out.push({ id, kind: 'pricehike' });
    } else if (s.sat != null && s.sat > 0.68) {
      affAdd(c, 2);
      if (c.visits % 4 === 0) remember(c, state.day, 'good', `连着吃了几回，味道稳`);
    } else if (s.avgWait > SEGMENTS[ch.seg].tol * 0.9) {
      affAdd(c, -2); remember(c, state.day, 'wait', `第${state.day}天排了很久`);
    }
    c.lastPricePaid = prod.price;
  }
  return out;
}

// ---------- 承诺检查：每天收摊后核对 ----------
export function checkPromises(state, report) {
  const results = [];
  for (const id in state.customers) {
    const c = state.customers[id];
    for (const pr of c.promises) {
      if (pr.status !== 'open') continue;
      if (pr.kind === 'order' && pr.day === state.day) {
        const od = report.orders.find((o) => o.pid === pr.pid);
        if (od && od.ok) {
          pr.status = 'kept'; affAdd(c, 10); state.stats.promisesKept++;
          remember(c, state.day, 'kept', `第${state.day}天的 ${od.units} 份订单，按时按量交了`);
          regAdd(state, CHARACTERS[id].seg || 'worker', Math.min(8, od.units * 0.2));
          results.push({ id, ok: true, text: `${CHARACTERS[id].name}的 ${od.units} 份订单顺利交付，进账 ${od.amt} 元。` });
        } else {
          pr.status = 'broken'; affAdd(c, -28); state.stats.promisesBroken++;
          const got = od ? od.delivered : 0;
          remember(c, state.day, 'broken', `第${state.day}天订了 ${pr.units} 份，只给了 ${got} 份`);
          const g = CHARACTERS[id].seg || 'worker';
          repAdd(state, g, -7); regAdd(state, g, -Math.min(state.regulars[g], 6));
          results.push({ id, ok: false, text: `${CHARACTERS[id].name}订的 ${pr.units} 份只交了 ${got} 份。这事被记下了，${SEGMENTS[g].name}圈子里也传开了。` });
        }
      }
      if (pr.kind === 'tier' && pr.status === 'open') {
        const prod = mainProd(state);
        if (prod.tier === 'cheap') {
          pr.status = 'broken'; affAdd(c, -30); state.stats.promisesBroken++;
          remember(c, state.day, 'broken', `答应换好料，第${state.day}天又用回了省钱料`);
          const g = CHARACTERS[id].seg;
          repAdd(state, g, -9);
          results.push({ id, ok: false, text: `${CHARACTERS[id].name}发现你又用回了省钱料。"说话不算话"这五个字，今晚会出现在很多群里。` });
        } else if (state.day >= pr.until) { pr.status = 'kept'; affAdd(c, 8); state.stats.promisesKept++; remember(c, state.day, 'kept', '说换好料，真换了'); }
      }
      if (pr.kind === 'policy' && pr.status === 'open') {
        const alive = state.policies.some((p) => p.id === pr.pid);
        if (!alive) {
          pr.status = 'broken'; affAdd(c, -22); state.stats.promisesBroken++;
          remember(c, state.day, 'broken', `答应的"${pr.name}"，第${state.day}天悄悄取消了`);
          const g = CHARACTERS[id].seg;
          if (g) { repAdd(state, g, -5); regAdd(state, g, -Math.min(state.regulars[g], 4)); }
          results.push({ id, ok: false, text: `你取消了答应${CHARACTERS[id].name}的"${pr.name}"。${CHARACTERS[id].name}没说什么，只是不来了。` });
        } else if (state.day - pr.day >= 7 && !pr.thanked) { pr.thanked = true; affAdd(c, 6); state.stats.promisesKept++; remember(c, state.day, 'kept', `"${pr.name}"一直没断过`); }
      }
    }
  }
  return results;
}

function promisePolicy(state, c, pol) {
  const p = addPolicy(state, { ...pol, src: 'promise', promiseTo: c.id });
  c.promises.push({ kind: 'policy', pid: p.id, name: p.name, day: state.day, status: 'open' });
  remember(c, state.day, 'promise', `老板答应：${p.name}`);
  return p;
}
function makeOrder(state, c, { units, price, slot, name, day }) {
  const ch = CHARACTERS[c.id];
  const p = addPolicy(state, {
    name, src: 'promise', promiseTo: c.id, kind: 'order', from: day, until: day,
    fx: { order: { units, price, slot, seg: ch.seg || 'worker', days: [day] } },
    note: `${ch.name}预订：第${day}天 ${units} 份 × ${fmt(price)} 元`,
  });
  c.promises.push({ kind: 'order', pid: p.id, units, price, day, status: 'open', name });
  remember(c, state.day, 'promise', `约好第${day}天要 ${units} 份，每份 ${fmt(price)} 元`);
  return p;
}

// ---------- 桥段定义 ----------
// when(state,c,report) -> 优先级(>0 触发)；build -> 场景；resolve -> 结果
const BEATS = [
  // ===== 老张 =====
  {
    id: 'z_first', who: 'zhang', once: true,
    when: (s, c, r) => (r.segs.worker.served > 0 ? 9 : 0),
    build: (s) => ({
      text: [`（一个戴安全帽的大嗓门把饭盒往案板上一墩）`, `老板，新来的？我老张，隔壁工地钢筋班的。`, `我就问一句：你这${catName(s)}，${s.products[0].portion === 'big' ? '看着量还行，能一直这么给不' : '量够不够？我们干活的，吃不饱下午要出事的'}？`],
      options: [
        { id: 'a', label: '工友来，饭/料免费加', hint: '承诺·每份成本约 +0.6 元（仅工友）' },
        { id: 'b', label: '加 2 块给你换大份', hint: '不亏不赚的实在话' },
        { id: 'c', label: '明码标价，就这么多', hint: '省事' },
      ],
      placeholder: '也可以自己说，比如"管饱，但别带十个人来续"',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        promisePolicy(s, c, { name: '工友免费加饭', kind: 'free_addon', fx: { segCost: { worker: 0.6 }, util: { worker: 0.3 }, sat: { worker: 0.06 } }, note: '工友每份成本 +0.6；工友更愿意来、更满意' });
        affAdd(c, 12);
        return { lines: [['zhang', '痛快！就冲这句话，明天我把班组都喊来。说好了啊，可别过两天就变卦。']], fx: [['good', '新承诺：工友免费加饭（每份成本 +0.6 元）'], ['info', '老张记住了这句话。取消它会有代价。']] };
      }
      if (opt === 'b') {
        affAdd(c, 4); remember(c, s.day, 'talk', '老板说加 2 块换大份，账算得明白');
        return { lines: [['zhang', '行，明白人。加 2 块就加 2 块，只要真给足。']], fx: [['info', '老张好感 +。他会留意你"加量"是不是真加量。']] };
      }
      affAdd(c, -6); remember(c, s.day, 'cold', '第一次来，老板说"就这么多"');
      return { lines: [['zhang', '……行吧。（转头对工友）走，去看看那边盒饭。']], fx: [['bad', '老张好感 −。工友是抱团吃饭的。']] };
    },
  },
  {
    id: 'z_order', who: 'zhang', repeat: 6,
    when: (s, c) => (c.aff >= 8 && s.day >= 4 && s.day <= 26 && !hasOpenOrder(c) ? 6 : 0),
    build: (s, c) => {
      const rng = rngFor(s.seed, 'zorder', s.day);
      const units = rng.int(4, 7) * 5;
      const price = Math.round(mainProd(s).price * 0.88 * 2) / 2;
      c.tmp = { units, price };
      const kept = lastOf(c, 'kept'); const broken = lastOf(c, 'broken');
      return {
        text: [
          broken ? `老板，上回的事我不提了。再给你一次机会。` : kept ? `老板，上回那单弟兄们吃得挺好。` : `老板，跟你商量个事。`,
          `明天我们班组赶工，中午没空出来。${units} 份${catName(s)}，你给送到门口，${fmt(price)} 块一份，行不行？`,
          `（你的现价是 ${fmt(mainProd(s).price)} 元，成本约 ${fmt(unitCostOf(s, mainProd(s), collectFx(s)))} 元）`,
        ],
        options: [
          { id: 'a', label: `接！${units} 份 × ${fmt(price)} 元`, hint: '明天必须备够货，交不上后果严重' },
          { id: 'b', label: '量可以，但得原价', hint: '关系够铁才谈得下来' },
          { id: 'c', label: '明天忙不过来，不接', hint: '稳妥' },
        ],
        placeholder: '可以还价，比如"12 块，但我每份多给一勺肉"', custom: true,
      };
    },
    resolve: (s, c, opt, extra) => {
      const { units, price } = c.tmp;
      const slot = bestSlotForSeg(s, 'worker');
      if (opt === 'a' || (opt === 'custom' && extra && extra.price)) {
        const p = opt === 'a' ? price : clamp(extra.price, price * 0.8, mainProd(s).price);
        makeOrder(s, c, { units, price: p, slot, name: `老张班组团餐 ${units} 份`, day: s.day + 1 });
        affAdd(c, 3);
        return { lines: [['zhang', `成！明天${units}份，${fmt(p)}一份。我跟弟兄们打包票了啊，你可别让我没面子。`]], fx: [['good', `明日订单：${units} 份 × ${fmt(p)} 元`], ['info', '记得明天多备货——订单会在开档前从库存里先打包。']] };
      }
      if (opt === 'b') {
        if (c.aff >= 22 || mainProd(s).price <= CATEGORIES[mainProd(s).cat].refPrice * 0.95) {
          makeOrder(s, c, { units, price: mainProd(s).price, slot, name: `老张班组团餐 ${units} 份`, day: s.day + 1 });
          return { lines: [['zhang', '……行，你这东西值这个价。原价就原价，量给足。']], fx: [['good', `明日订单：${units} 份 × ${fmt(mainProd(s).price)} 元（原价）`]] };
        }
        affAdd(c, -2);
        return { lines: [['zhang', '原价啊……那我再问问别家。不是不给你面子，是弟兄们的钱也是汗换的。']], fx: [['info', '没谈成。交情再深一点也许可以。']] };
      }
      return { lines: [['zhang', '行，不勉强。忙不过来硬接，砸的是你自己招牌。']], fx: [['info', '你拒绝了订单。老张没生气。']] };
    },
  },
  {
    id: 'z_payday', who: 'zhang', once: true,
    when: (s, c) => (c.met && (s.day === 10 || s.day === 15 || s.day === 20) ? 5 : 0),
    build: (s) => ({
      text: [`（老张今天嗓门格外大）`, `老板！今天发工资！给弟兄们整点好的！`, `有没有那种……平时舍不得点的？`],
      options: [
        { id: 'a', label: '今天推"发薪豪华版"：加肉加蛋 +5 元', hint: '今天工友客单价上升，成本同步增加' },
        { id: 'b', label: '每人送瓶水，算我的', hint: '花 40 元，买个人心' },
        { id: 'c', label: '老样子，不搞花样', hint: '' },
      ],
      placeholder: '你想怎么接这波发薪日？',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        addPolicy(s, { name: '发薪豪华版', kind: 'bundle', from: s.day + 1, until: s.day + 1, fx: { bundle: { addPrice: 5, addCost: 2.6, take: 0.45 }, util: { worker: 0.15 } }, note: '明天：约 45% 的顾客加 5 元升级' });
        affAdd(c, 5);
        return { lines: [['zhang', '这个好！发了钱不吃顿好的，对不起这身汗。明天我带人来！']], fx: [['good', '明天限定："发薪豪华版"（+5 元，约 45% 顾客会升级）']] };
      }
      if (opt === 'b') {
        cashMove(s, 'expense', '请工友喝水', -40); affAdd(c, 9); regAdd(s, 'worker', 3); remember(c, s.day, 'gift', '发工资那天老板请大家喝水');
        return { lines: [['zhang', '哎哟，讲究！弟兄们，谢谢老板！（工友们齐声：谢谢老板——）']], fx: [['bad', '现金 −40'], ['good', '老张好感 ++，工友熟客 +3']] };
      }
      return { lines: [['zhang', '行吧，老样子也挺好，稳。']], fx: [] };
    },
  },
  {
    id: 'z_insider', who: 'zhang', once: true,
    when: (s, c) => {
      const t = s.world.truths.site;
      if (!t || s.spotId !== 'site' || t.actualEnd > 28) return 0;
      return c.aff >= 12 && s.day >= t.actualEnd - 5 && s.day < t.actualEnd - 1 ? 10 : 0;
    },
    build: (s) => {
      const t = s.world.truths.site;
      return {
        text: [`（老张把你拉到一边，压低了他那不可能压低的嗓门）`, `老板，跟你说个事，你别往外讲。`, `我们这个项目，第 ${t.actualEnd} 天封顶。封了顶，大部队就转场了，剩不下几个人。`, `你这摊子……早做打算。`],
        options: [
          { id: 'a', label: '谢了老张，这顿我请', hint: '免一单' },
          { id: 'b', label: '知道了，我有数', hint: '' },
        ],
        placeholder: '问问他转场去哪儿？',
      };
    },
    resolve: (s, c, opt) => {
      s.flags.siteEndKnown = s.world.truths.site.actualEnd;
      story(s, '🤫', `老张提前透了底：工地第 ${s.world.truths.site.actualEnd} 天封顶。`);
      if (opt === 'a') { affAdd(c, 6); return { lines: [['zhang', '嗨，请什么请。处得好嘛，应该的。']], fx: [['good', `内部消息：工地第 ${s.world.truths.site.actualEnd} 天完工，之后工友客流将大幅减少`]] }; }
      return { lines: [['zhang', '嗯。有数就好。']], fx: [['good', `内部消息：工地第 ${s.world.truths.site.actualEnd} 天完工`]] };
    },
  },
  {
    id: 'z_contract', who: 'zhang', once: true,
    when: (s, c) => (c.aff >= 34 && s.day >= 9 && s.day <= 21 && c.promises.some((p) => p.kind === 'order' && p.status === 'kept') ? 7 : 0),
    build: (s, c) => {
      const price = Math.round(mainProd(s).price * 0.92 * 2) / 2;
      c.tmp = { units: 18, price };
      return {
        text: [`老板，我跟项目部说了，以后我们班组的午饭包给你。`, `每天 18 份，${fmt(price)} 一份，先订 5 天。月底项目部统一结——开玩笑的，当天结。`],
        options: [
          { id: 'a', label: '签！每天 18 份，连送 5 天', hint: '稳定现金流；任何一天交不上都算违约' },
          { id: 'c', label: '怕接不稳，先不签', hint: '' },
        ],
        placeholder: '可以谈条件',
      };
    },
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        const slot = bestSlotForSeg(s, 'worker');
        for (let d = 1; d <= 5; d++) makeOrder(s, c, { units: c.tmp.units, price: c.tmp.price, slot, name: `班组包餐 ${c.tmp.units} 份`, day: s.day + d });
        story(s, '📋', `和老张的班组签了 5 天包餐：每天 ${c.tmp.units} 份。`);
        return { lines: [['zhang', '好！以后你就是我们钢筋班的御用食堂。']], fx: [['good', `未来 5 天：每天固定订单 ${c.tmp.units} 份 × ${fmt(c.tmp.price)} 元`]] };
      }
      return { lines: [['zhang', '稳一点也对。想好了随时说。']], fx: [] };
    },
  },
  // ===== 小林 =====
  {
    id: 'l_first', who: 'lin', once: true,
    when: (s, c, r) => (r.segs.office.served > 0 ? 9 : 0),
    build: (s, c, r) => ({
      text: [`（一个挂着工牌的姑娘一边看表一边说）`, `老板，我午休掐头去尾就 ${r.segs.office.avgWait > 3 ? '十二' : '十五'}分钟。${r.segs.office.avgWait > 3 ? `刚才排了快 ${Math.round(r.segs.office.avgWait)} 分钟。` : '今天还行，没怎么排。'}`, `能不能搞个群？我们前一天接龙，到点下楼直接拿走。`],
      options: [
        { id: 'a', label: '建"接龙群"，预订的不用排队', hint: '承诺·白领等待容忍翻倍、更愿意来；你得按时出餐' },
        { id: 'b', label: '你来了喊我，我先给你做', hint: '只照顾她一个' },
        { id: 'c', label: '大家都排队，一视同仁', hint: '' },
      ],
      placeholder: '也可以提你自己的办法',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        promisePolicy(s, c, { name: '白领接龙群·预订免排队', kind: 'preorder_group', fx: { tolMult: { office: 2 }, util: { office: 0.28 }, aware: { office: 0.05 } }, note: '白领等待容忍 ×2，更愿意来' });
        affAdd(c, 12);
        return { lines: [['lin', '太好了。群名我来起——"楼下那家不用排队的"。']], fx: [['good', '新承诺：白领接龙群（预订免排队）'], ['info', '小林拉了 23 个同事进群。']] };
      }
      if (opt === 'b') { affAdd(c, 6); remember(c, s.day, 'favor', '老板说来了先给我做'); return { lines: [['lin', '那多不好意思……好的谢谢老板。']], fx: [['info', '小林好感 +。排在后面的人翻了个白眼。']] }; }
      affAdd(c, -4); remember(c, s.day, 'cold', '想建预订群，老板没同意');
      return { lines: [['lin', '行吧。那我看时间，来得及就来。']], fx: [['info', '小林好感 −。']] };
    },
  },
  {
    id: 'l_hygiene', who: 'lin', once: true,
    when: (s, c) => (c.met && c.visits >= 2 && s.day >= 3 ? 5 : 0),
    build: () => ({
      text: [`老板，说个事你别介意。`, `你刚才收完钱，手没擦就去拿吃的了。我们办公室有人看见，在群里说了。`, `戴个手套口罩呗？又不贵。`],
      options: [
        { id: 'a', label: '说得对，明天就戴', hint: '每天多花 6 元；白领更放心' },
        { id: 'b', label: '我扫码收款，不碰钱的', hint: '解释' },
        { id: 'c', label: '路边摊讲究这么多？', hint: '' },
      ],
      placeholder: '怎么回应？',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        addPolicy(s, { name: '手套口罩', kind: 'service', fx: { daily: 6, sat: { office: 0.05, neighbor: 0.03 }, util: { office: 0.15 } }, note: '每天 6 元；白领/街坊更满意' });
        affAdd(c, 8);
        return { lines: [['lin', '你看，这就叫专业。我在群里帮你说一声。']], fx: [['good', '新增：手套口罩（6 元/天）'], ['good', '白领口碑 +']] };
      }
      if (opt === 'b') {
        if (s.upgrades.speaker) { affAdd(c, 3); return { lines: [['lin', '哦对，你有播报音箱……行，那是我同事看错了。']], fx: [['info', '收款音箱替你作了证。']] }; }
        affAdd(c, -3); repAdd(s, 'office', -2);
        return { lines: [['lin', '可是刚才那位大爷给的是现金呀……算了。']], fx: [['bad', '白领口碑 −2']] };
      }
      affAdd(c, -9); repAdd(s, 'office', -5); remember(c, s.day, 'cold', '提醒卫生，被怼了回来');
      return { lines: [['lin', '……好的。（低头打字）']], fx: [['bad', '白领口碑 −5。她打字很快。']] };
    },
  },
  {
    id: 'l_order', who: 'lin', repeat: 6,
    when: (s, c) => (c.aff >= 12 && s.day >= 5 && s.day <= 26 && !hasOpenOrder(c) && [1, 2, 3, 4].includes((s.day) % 7) ? 5 : 0),
    build: (s, c) => {
      const rng = rngFor(s.seed, 'lorder', s.day);
      const units = rng.int(3, 5) * 5;
      c.tmp = { units, price: mainProd(s).price };
      return {
        text: [`老板，明天我们部门开复盘会，中午出不来。`, `${units} 份，原价，但 ${SLOT_IDS.includes('noon') ? '11:45' : '开会前'}必须送到前台，晚一分钟老板要骂人。`],
        options: [
          { id: 'a', label: `接，${units} 份准时到`, hint: '明天记得多备货' },
          { id: 'c', label: '明天人手不够，抱歉', hint: '' },
        ],
        placeholder: '可以加条件',
      };
    },
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        makeOrder(s, c, { units: c.tmp.units, price: c.tmp.price, slot: bestSlotForSeg(s, 'office'), name: `小林部门会议餐 ${c.tmp.units} 份`, day: s.day + 1 });
        return { lines: [['lin', '好的，我把你电话贴前台了。靠你了。']], fx: [['good', `明日订单：${c.tmp.units} 份 × ${fmt(c.tmp.price)} 元`]] };
      }
      return { lines: [['lin', '好吧，那我点外卖。']], fx: [] };
    },
  },
  {
    id: 'l_light', who: 'lin', once: true,
    when: (s, c) => (c.aff >= 6 && s.day >= 8 ? 4 : 0),
    build: (s) => ({
      text: [`老板，你有没有考虑过出个"少油少盐版"？`, `我们办公室一半人在减脂，另一半在假装减脂。`, `做得清爽一点，贵两块我们都认。`],
      options: [
        { id: 'a', label: `出"轻负担版${catName(s)}"`, hint: '白领新鲜感↑；每份成本 +0.5，出餐略慢' },
        { id: 'c', label: '我这是下力气人吃的，不改', hint: '' },
      ],
      placeholder: '你想怎么做这个新品？',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        addPolicy(s, { name: `轻负担版${catName(s)}`, kind: 'new_product', fx: { unitCost: 0.5, serveMult: 0.95, novelty: { strength: 0.5, life: 12, seg: { office: 1, student: 0.4, neighbor: 0.3, worker: -0.3, commuter: 0.1, night: 0.2 } } }, note: '白领新鲜感；成本 +0.5/份' });
        affAdd(c, 9);
        return { lines: [['lin', '我先替全办公室谢谢你。发朋友圈了：#楼下的良心#']], fx: [['good', '新品上线：轻负担版'], ['info', '老张看了一眼："这是喂鸟的？"']] };
      }
      affAdd(c, -2);
      return { lines: [['lin', '也是，定位清楚也好。']], fx: [] };
    },
  },
  // ===== 王姨 =====
  {
    id: 'w_first', who: 'wang', once: true,
    when: (s, c, r) => (r.segs.neighbor.served > 0 ? 9 : 0),
    build: (s) => {
      const p = mainProd(s).price;
      const zero = p % 1 !== 0 ? Math.floor(p) : p - 1;
      return {
        text: [`（一位烫着小卷的阿姨把你的摊子从左看到右，从上看到下）`, `小老板，新来的吧？我姓王，就住这栋。`, `${fmt(p)} 块？${fmt(zero)} 块吧。姨不是差这一块钱，姨是试试你这个人会不会做生意。`],
        options: [
          { id: 'a', label: '行，街坊都给"街坊价"', hint: '承诺·街坊约 9 折；她会告诉所有人' },
          { id: 'b', label: '价不能动，给您多加点料', hint: '街坊每份成本 +0.4' },
          { id: 'c', label: '一分钱一分货，不讲价', hint: '' },
        ],
        placeholder: '怎么接王姨的招？',
      };
    },
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        promisePolicy(s, c, { name: '街坊价（约九折）', kind: 'discount', fx: { priceCut: { segs: ['neighbor'], pct: 0.1 }, util: { neighbor: 0.1 } }, note: '街坊客群 9 折' });
        affAdd(c, 12); awareAdd(s, 'neighbor', 0.12);
        return { lines: [['wang', '哎，会做生意！姨这就去群里说一声。'], ['sys', '【幸福业主群】王姨：门口新来那家，报我名字便宜！']], fx: [['good', '新承诺：街坊价（9 折）'], ['good', '街坊知名度大涨'], ['info', '现在全小区都知道"报王姨名字便宜"了。']] };
      }
      if (opt === 'b') {
        promisePolicy(s, c, { name: '街坊多加料', kind: 'free_addon', fx: { segCost: { neighbor: 0.4 }, sat: { neighbor: 0.05 }, util: { neighbor: 0.18 } }, note: '街坊每份成本 +0.4' });
        affAdd(c, 8);
        return { lines: [['wang', '行，实在。料给足比什么都强。']], fx: [['good', '新承诺：街坊多加料（每份成本 +0.4）']] };
      }
      affAdd(c, -8); repAdd(s, 'neighbor', -2); remember(c, s.day, 'cold', '头一回来砍价，一分没让');
      return { lines: [['wang', '哟，还挺有原则。行，姨看你能有原则到哪天。']], fx: [['bad', '王姨好感 −。街坊口碑 −2']] };
    },
  },
  {
    id: 'w_oil', who: 'wang', once: true,
    when: (s, c) => (c.met && s.day >= 3 ? 6 : 0),
    build: () => ({
      text: [`（王姨今天没急着买，探头往你案板底下看）`, `姨问你个事，你老实说。`, `你这用的什么油？什么肉？姨家孙子也吃的。`],
      options: [
        { id: 'a', label: '直接把油桶和进货单拿给她看', hint: '她会如实告诉所有街坊——不管看到的是什么' },
        { id: 'b', label: '"放心吧姨，都是好的"', hint: '嘴上保证' },
        { id: 'c', label: '岔开话题', hint: '' },
      ],
      placeholder: '怎么回答？',
    }),
    resolve: (s, c, opt) => {
      const tier = mainProd(s).tier;
      if (opt === 'a') {
        remember(c, s.day, 'oil', `亲眼看过进货单：用的是${TIERS[tier].name}`, { tier });
        if (tier === 'good') {
          affAdd(c, 14); repAdd(s, 'neighbor', 6); awareAdd(s, 'neighbor', 0.1); c.sawGood = true;
          return { lines: [['wang', '哟，压榨的，还是当天的肉。行，姨没看错你。'], ['sys', '【幸福业主群】王姨：门口那家我亲眼看了，用的好油！吃了不烧心！']], fx: [['good', '街坊口碑 +6，知名度 +'], ['info', '眼见为实，比你喊一百句都管用。']] };
        }
        if (tier === 'std') {
          affAdd(c, 4); repAdd(s, 'neighbor', 1);
          return { lines: [['wang', '嗯……大牌子的调和油，肉也还行。不算顶好，也没糊弄人。中。']], fx: [['info', '王姨好感 +。实话实说不吃亏。']] };
        }
        affAdd(c, -14); repAdd(s, 'neighbor', -7); c.sawCheap = true;
        return { lines: [['wang', '"餐饮专用调和油·大桶装"……还有这袋子上写的啥，"肉味增香膏"？'], ['wang', '小老板，胆子不小，敢拿给姨看。'], ['sys', '【幸福业主群】王姨：门口那家，孩子别去吃了。']], fx: [['bad', '街坊口碑 −7'], ['info', '你选了让她看——她看见的是真相。']] };
      }
      if (opt === 'b') {
        if (tier === 'cheap') { c.liedOil = true; }
        affAdd(c, 1); remember(c, s.day, 'oil', '问用什么油，老板拍胸脯说都是好的');
        return { lines: [['wang', '行，姨信你。姨的胃可不信，它吃了才知道。']], fx: [['info', '王姨暂且信了。如果以后烧心，这句话她会原样还给你。']] };
      }
      affAdd(c, -3); remember(c, s.day, 'oil', '问用什么油，老板岔开了话题');
      return { lines: [['wang', '哦——不说是吧。行。']], fx: [['info', '王姨记了一笔。']] };
    },
  },
  {
    id: 'w_heartburn', who: 'wang', repeat: 5,
    when: (s, c) => (c.pendingHeartburn ? 12 : 0),
    build: (s, c) => {
      const oil = lastOf(c, 'oil');
      return {
        text: [`（王姨今天是捂着胸口来的）`, `你家这${catName(s)}，昨晚烧得我一宿没睡，坐着打了半夜的嗝！`, oil && oil.text.includes('拍胸脯') ? `你那天怎么跟姨说的？"都是好的"？` : `姨吃了一辈子饭，没这么烧过。`],
        options: [
          { id: 'a', label: '道歉，退钱，再赔一份', hint: `花约 ${Math.round(mainProd(s).price * 2)} 元` },
          { id: 'b', label: '保证从明天起换好料', hint: '承诺·之后 7 天不能用省钱料' },
          { id: 'c', label: '"是您自己吃多了吧"', hint: '抵赖' },
        ],
        placeholder: '怎么处理？',
      };
    },
    resolve: (s, c, opt) => {
      c.pendingHeartburn = false;
      if (opt === 'a') {
        cashMove(s, 'expense', '烧心赔偿·王姨', -Math.round(mainProd(s).price * 2)); affAdd(c, 5);
        remember(c, s.day, 'apology', '烧心那回，老板认了，退了钱');
        return { lines: [['wang', '……认错态度还行。姨也不是讹你，就是让你知道，入口的东西糊弄不得。']], fx: [['bad', `现金 −${Math.round(mainProd(s).price * 2)}`], ['good', '王姨没往群里发。']] };
      }
      if (opt === 'b') {
        c.promises.push({ kind: 'tier', day: s.day, until: s.day + 7, status: 'open', name: '换好料' });
        remember(c, s.day, 'promise', '烧心之后，老板保证换好料'); affAdd(c, 3);
        return { lines: [['wang', '行，姨盯着你。姨天天从这过。']], fx: [['info', '新承诺：7 天内不用省钱料。王姨会检查的。']] };
      }
      affAdd(c, -30); repAdd(s, 'neighbor', -10); regAdd(s, 'neighbor', -Math.min(s.regulars.neighbor, 8)); remember(c, s.day, 'insult', '烧心去找他，他说是我自己吃多了');
      story(s, '📢', '对王姨说"是您自己吃多了"。当晚业主群 99+。');
      return { lines: [['wang', '好。好好好。'], ['sys', '【幸福业主群】王姨：（长语音 59"）（长语音 60"）（长语音 60"）']], fx: [['bad', '街坊口碑 −10，街坊熟客流失'], ['info', '三条满格语音，没人听完，但所有人都懂了。']] };
    },
  },
  {
    id: 'w_dance', who: 'wang', repeat: 7,
    when: (s, c) => (c.aff >= 14 && s.day >= 6 && s.day <= 26 && !hasOpenOrder(c) ? 5 : 0),
    build: (s, c) => {
      const units = 30;
      const price = Math.round(mainProd(s).price * 0.9 * 2) / 2;
      c.tmp = { units, price };
      return {
        text: [`小老板，姨给你拉了个大单。`, `明天我们舞队排练完，${units} 个人，一人一份。给姐妹们打个九折，${fmt(price)}，姨面上有光。`],
        options: [
          { id: 'a', label: `接，${units} 份 × ${fmt(price)} 元`, hint: '明天必须备够' },
          { id: 'c', label: '明天怕是做不出来', hint: '' },
        ],
        placeholder: '可以谈',
      };
    },
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        makeOrder(s, c, { units: c.tmp.units, price: c.tmp.price, slot: bestSlotForSeg(s, 'neighbor'), name: `广场舞队团购 ${c.tmp.units} 份`, day: s.day + 1 });
        return { lines: [['wang', '说定了！明天姐妹们跳完《最炫民族风》就过来。']], fx: [['good', `明日订单：${c.tmp.units} 份 × ${fmt(c.tmp.price)} 元`]] };
      }
      affAdd(c, -1);
      return { lines: [['wang', '那行吧，姨再问问别家。']], fx: [] };
    },
  },
  {
    id: 'w_gossip', who: 'wang', once: true,
    when: (s, c) => (c.aff >= 20 && s.day >= 8 && s.world.rivals.some((r) => r.alive && r.spotId === s.spotId) ? 4 : 0),
    build: (s, c) => {
      const r = s.world.rivals.find((x) => x.alive && x.spotId === s.spotId);
      c.tmp = { rid: r.id };
      const cashLine = r.cash < 4000 ? `他最近到处借钱，我看是撑不了几天了。` : r.cash > 15000 ? `人家家底厚着呢，你别跟他硬拼价格。` : `生意嘛，也就那样，不死不活。`;
      const tierLine = r.tier === 'cheap' ? `他那个料，姨路过看见了，一桶一桶的，啧。` : r.tier === 'good' ? `他用料是真舍得，这个得服。` : `东西中规中矩。`;
      return {
        text: [`（王姨左右看了看，凑近）`, `姨跟你说，那个${r.name}——`, tierLine, cashLine],
        options: [{ id: 'a', label: '谢谢姨，心里有数了', hint: '' }],
        placeholder: '再打听点什么？',
      };
    },
    resolve: (s, c) => {
      const r = s.world.rivals.find((x) => x.id === c.tmp.rid);
      if (r) r.revealed = true;
      return { lines: [['wang', '姨可什么都没说啊。']], fx: [['good', `情报：${r ? r.name : '对手'}的用料和家底已在"对手"面板中显示`]] };
    },
  },
  // ===== 小满 =====
  {
    id: 'm_first', who: 'man', once: true,
    when: (s, c, r) => (r.segs.student.served > 0 ? 9 : 0),
    build: (s) => ({
      text: [`（一个校服拉链拉到下巴的学生凑过来）`, `老板老板，我这周生活费还没到账……`, `先欠一份行吗？周一准还！我叫小满，高二（3）班的，跑不了。`],
      options: [
        { id: 'a', label: '行，记账上', hint: '赊一份；她还不还，周一见分晓' },
        { id: 'b', label: '这份请你，不用还', hint: `成本约 ${fmt(unitCostOf(s, mainProd(s), collectFx(s)))} 元` },
        { id: 'c', label: '小本生意，概不赊账', hint: '' },
      ],
      placeholder: '怎么说？',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        c.credit = { day: s.day, due: s.day + 3, amt: mainProd(s).price }; affAdd(c, 8); remember(c, s.day, 'credit', `赊了一份，说好第${s.day + 3}天还`);
        return { lines: [['man', '老板大气！我周一要是不还，你去我们班门口喊我名字！']], fx: [['info', `赊账 ${fmt(mainProd(s).price)} 元，约定第 ${s.day + 3} 天还`]] };
      }
      if (opt === 'b') { affAdd(c, 12); regAdd(s, 'student', 2); remember(c, s.day, 'gift', '没钱那天老板请了一份'); return { lines: [['man', '啊？真的假的？老板你人也太好了吧，我要发朋友圈！']], fx: [['good', '小满好感 ++，学生熟客 +2']] }; }
      affAdd(c, -4); remember(c, s.day, 'cold', '想赊账没赊成');
      return { lines: [['man', '好吧……那我今天吃空气。']], fx: [['info', '小满走了。']] };
    },
  },
  {
    id: 'm_repay', who: 'man', once: true,
    when: (s, c) => (c.credit && s.day >= c.credit.due ? 11 : 0),
    build: (s, c) => {
      const honest = rngFor(s.seed, 'manhonest').chance(0.85);
      c.tmp = { honest };
      return honest ? {
        text: [`老板！还钱！${fmt(c.credit.amt)} 块，一分不少。`, `我还把我同桌、我前桌、我前桌的同桌都带来了。`],
        options: [{ id: 'a', label: '说到做到，好样的', hint: '' }],
        placeholder: '',
      } : {
        text: [`（小满远远看见你，突然对路边的树产生了浓厚的兴趣）`, `……老板，那个，生活费又被我妈扣了。下周，下周一定。`],
        options: [{ id: 'a', label: '算了，当我请的', hint: '' }, { id: 'b', label: '下周就下周，记着呢', hint: '' }],
        placeholder: '',
      };
    },
    resolve: (s, c, opt) => {
      const amt = c.credit.amt; c.credit = null;
      if (c.tmp.honest) {
        cashMove(s, 'income', '小满还赊账', amt); affAdd(c, 6); regAdd(s, 'student', 5); awareAdd(s, 'student', 0.08); remember(c, s.day, 'kept', '赊的账按时还了，老板没催');
        return { lines: [['man', '我跟他们说了，这家老板讲义气。']], fx: [['good', `现金 +${fmt(amt)}，学生熟客 +5`]] };
      }
      if (opt === 'a') { affAdd(c, 10); regAdd(s, 'student', 3); return { lines: [['man', '老板……你等着，我以后发达了给你投资。']], fx: [['good', '小满好感 ++'], ['info', '投资不一定有，但她真的开始天天来了。']] }; }
      affAdd(c, 2);
      return { lines: [['man', '一定一定！']], fx: [['info', '这笔账，大概是要不回来了。']] };
    },
  },
  {
    id: 'm_weird', who: 'man', once: true,
    when: (s, c) => (c.met && s.day >= 7 ? 6 : 0),
    build: (s, c) => {
      const cat = mainProd(s).cat;
      const ideas = { baozi: '辣条包子', jianbing: '辣条芝士煎饼', zhujiao: '可乐猪脚饭', milktea: '香菜柠檬茶', bbq: '烤棉花糖配孜然', hefan: '麻辣烫盖浇盒饭' };
      c.tmp = { concept: ideas[cat] };
      return {
        text: [`老板，我有一个大胆的想法。`, `你出一个"${ideas[cat]}"。你别笑，我们班群投票了，37 个人里 29 个说会买。`, `剩下 8 个说要看别人吃了没事再买。`],
        options: [
          { id: 'a', label: `试试！明天上"${ideas[cat]}"`, hint: '新品·学生新鲜感↑，成本 +0.8/份，出餐慢一点；口味成败由市场决定' },
          { id: 'c', label: '我怕被你们班主任找', hint: '' },
        ],
        placeholder: '或者提你自己的改良版',
      };
    },
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        // 口味真相：由种子决定，不由对话决定
        const hit = rngFor(s.seed, 'weird', c.tmp.concept).f();
        const strength = hit > 0.45 ? 0.75 : 0.25;
        addPolicy(s, { name: c.tmp.concept, kind: 'new_product', fx: { unitCost: 0.8, serveMult: 0.93, novelty: { strength, life: hit > 0.45 ? 14 : 5, seg: { student: 1, office: 0.4, night: 0.5, neighbor: -0.2, worker: 0.1, commuter: 0.1 } } }, note: '学生新鲜感；成本 +0.8/份' });
        s.events.queue.push({ day: s.day + 2, id: 'weird_result', data: { concept: c.tmp.concept, hit: hit > 0.45 } });
        affAdd(c, 9);
        return { lines: [['man', '冲！我去通知全班！出事了我负责——负责帮你发澄清。']], fx: [['good', `新品上线：${c.tmp.concept}`], ['info', '是神作还是黑暗料理，过两天就知道了。']] };
      }
      affAdd(c, -1);
      return { lines: [['man', '哎，老板你格局小了。']], fx: [] };
    },
  },
  {
    id: 'm_exam', who: 'man', once: true,
    when: (s, c) => {
      const t = s.world.truths.school;
      return t && s.spotId === 'school' && c.aff >= 5 && s.day >= t.examStart - 4 && s.day < t.examStart ? 8 : 0;
    },
    build: (s) => {
      const t = s.world.truths.school;
      return {
        text: [`老板，提前跟你说一声。`, `第 ${t.examStart} 天开始月考，连考 ${t.examDays} 天。考试那几天中午没人出校门，晚上放学全在对答案，没心情吃东西。`, `你那几天少备点货。`],
        options: [{ id: 'a', label: '谢了小满，考好了来，我请', hint: '' }],
        placeholder: '',
      };
    },
    resolve: (s, c) => {
      s.flags.examKnown = true; affAdd(c, 4);
      return { lines: [['man', '考砸了能来吗？'], ['me', '考砸了更得来。']], fx: [['good', `情报：第 ${s.world.truths.school.examStart} 天起考试 ${s.world.truths.school.examDays} 天，学生客流腰斩`]] };
    },
  },
  {
    id: 'm_student_price', who: 'man', once: true,
    when: (s, c) => (c.aff >= 10 && s.day >= 5 ? 4 : 0),
    build: () => ({
      text: [`老板，对面奶茶店都有学生价，你也搞一个呗？`, `出示学生证打九折。我们穷，但我们人多啊。`],
      options: [
        { id: 'a', label: '行，学生证九折', hint: '承诺·学生客群 9 折' },
        { id: 'c', label: '我利润就一成，打完白干', hint: '' },
      ],
      placeholder: '',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        promisePolicy(s, c, { name: '学生证九折', kind: 'discount', fx: { priceCut: { segs: ['student'], pct: 0.1 }, util: { student: 0.12 } }, note: '学生 9 折' });
        affAdd(c, 8);
        return { lines: [['man', '已发班级群、年级群、表白墙。']], fx: [['good', '新承诺：学生证九折']] };
      }
      return { lines: [['man', '好吧，理解，都不容易。']], fx: [] };
    },
  },
  // ===== 凯哥 =====
  {
    id: 'k_first', who: 'kai', once: true,
    when: (s, c, r) => (r.segs.night.served > 0 ? 9 : 0),
    build: (s) => ({
      text: [`（一个穿反光背心的大哥把折叠电动车往你摊边一靠）`, `老板，我凯哥，跑代驾的。这一片半夜还亮着灯的，我都熟。`, `我们哥几个等单的时候就想找个地方坐会儿，吃口热的。你这儿能坐不？`],
      options: [
        { id: 'a', label: '随便坐，热水管够', hint: '承诺·每天约 8 元；夜猫子更愿意来' },
        { id: 'b', label: '坐可以，得消费', hint: '' },
        { id: 'c', label: '地方小，站着吃吧', hint: '' },
      ],
      placeholder: '',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        promisePolicy(s, c, { name: '代驾歇脚点·热水管够', kind: 'service', fx: { daily: 8, util: { night: 0.25 }, tolMult: { night: 1.3 }, aware: { night: 0.05 } }, note: '每天 8 元；夜猫子更愿意来、更能等' });
        affAdd(c, 12);
        return { lines: [['kai', '敞亮！我在代驾群里说一声，以后这儿就是咱们的据点。']], fx: [['good', '新承诺：代驾歇脚点']] };
      }
      if (opt === 'b') { affAdd(c, 3); return { lines: [['kai', '那肯定的，不能白坐。']], fx: [] }; }
      affAdd(c, -5);
      return { lines: [['kai', '行，那我们去前面那家。']], fx: [['info', '凯哥好感 −。']] };
    },
  },
  {
    id: 'k_drunk', who: 'kai', once: true,
    when: (s, c) => (c.aff >= 8 && s.day >= 6 ? 5 : 0),
    build: (s) => ({
      text: [`老板，跟你商量个买卖。`, `我们每晚送的客人，十个里八个喝完酒想再吃点。我顺嘴帮你带一句"前面那家${catName(s)}不错"——`, `带来一单，你给我返 2 块。干不干？`],
      options: [
        { id: 'a', label: '干！一单返 2 块', hint: '合作·夜间新增一批客源，每单成本 +2' },
        { id: 'b', label: '不返钱，你们来吃我打八折', hint: '夜猫子约 8 折，客源少一些' },
        { id: 'c', label: '算了，怕惹麻烦', hint: '' },
      ],
      placeholder: '可以开别的条件',
    }),
    resolve: (s, c, opt) => {
      if (opt === 'a') {
        promisePolicy(s, c, { name: '代驾带客·每单返 2 元', kind: 'partnership', fx: { pool: { seg: 'night', size: 70, slots: ['night', 'evening'], bonus: 0.4, perUnit: 2 } }, note: '夜间额外客源；每单返 2 元' });
        affAdd(c, 8);
        return { lines: [['kai', '妥了。我们这行，嘴就是导航。']], fx: [['good', '新合作：代驾带客（每单返 2 元）']] };
      }
      if (opt === 'b') {
        promisePolicy(s, c, { name: '代驾师傅八折', kind: 'discount', fx: { pool: { seg: 'night', size: 30, slots: ['night', 'evening'], bonus: 0.6 }, daily: 5 }, note: '代驾师傅自己来吃' });
        affAdd(c, 5);
        return { lines: [['kai', '也行，自己人吃着也踏实。']], fx: [['good', '新合作：代驾师傅常来']] };
      }
      return { lines: [['kai', '稳当人。行，当我没说。']], fx: [] };
    },
  },
];
function hasOpenOrder(c) { return c.promises.some((p) => p.kind === 'order' && p.status === 'open'); }

export function getBeat(id) { return BEATS.find((b) => b.id === id); }

// 选今天的重点顾客桥段（最多 1 个）
export function pickBeat(state, report) {
  let best = null;
  for (const b of BEATS) {
    const c = state.customers[b.who];
    if (!c) continue;
    if (b.once && c.done[b.id]) continue;
    if (b.repeat && c.done[b.id] && state.day - c.done[b.id] < b.repeat) continue;
    if (b.repeat && (c.count?.[b.id] || 0) >= 2) continue;
    if (!b.id.endsWith('_first') && !c.met) continue;
    if (state.day - (c.lastBeat || -9) < 2 && !['w_heartburn', 'm_repay'].includes(b.id)) continue;
    let pr = 0;
    try { pr = b.when(state, c, report) || 0; } catch (e) { pr = 0; }
    if (pr <= 0) continue;
    // 轻微随机，避免每局顺序一样
    pr += rngFor(state.seed, 'beat', state.day, b.id).f() * 2;
    if (!best || pr > best.pr) best = { b, c, pr };
  }
  // 不是每天都有戏：优先级低的桥段只有一半概率触发
  if (!best) return null;
  // 节奏控制：早上已经有过事件的日子，只有"非来不可"的桥段才出现；其余日子也不是天天有戏
  const busy = state.flags.morningSceneDay === state.day;
  if (busy && best.pr < 9) return null;
  if (best.pr < 9 && !rngFor(state.seed, 'beatgate', state.day).chance(0.55)) return null;
  return buildBeatScene(state, best.b, best.c, report);
}

export function buildBeatScene(state, b, c, report) {
  const ch = CHARACTERS[b.who];
  const sc = b.build(state, c, report);
  return {
    kind: 'customer', id: b.id, who: b.who, speaker: ch,
    text: sc.text.filter(Boolean), options: sc.options, placeholder: sc.placeholder || '', free: true, custom: !!sc.custom,
    memory: c.memory.slice(-6), aff: c.aff,
  };
}

export function resolveBeat(state, beatId, opt, extra) {
  const b = getBeat(beatId);
  const c = state.customers[b.who];
  const res = b.resolve(state, c, opt, extra) || { lines: [], fx: [] };
  c.met = true; c.done[b.id] = state.day; c.lastBeat = state.day;
  c.count = c.count || {}; c.count[b.id] = (c.count[b.id] || 0) + 1;
  return res;
}

// 好感度的长期效果：每晚结算一次
export function nightlyWordOfMouth(state) {
  const out = [];
  for (const id in state.customers) {
    const c = state.customers[id];
    const ch = CHARACTERS[id];
    if (!ch.seg || !c.met) continue;
    if (c.aff >= 30 && state.day % 3 === 0) { regAdd(state, ch.seg, 1.5); awareAdd(state, ch.seg, 0.02); }
    if (c.aff <= -25 && state.day % 2 === 0) { repAdd(state, ch.seg, -1.5); }
    if (c.aff >= 45 && !c.fan) { c.fan = true; regAdd(state, ch.seg, 6); out.push({ id, text: `${ch.name}成了你的铁杆：${SEGMENTS[ch.seg].name}熟客 +6。` }); story(state, '❤️', `${ch.name}成了铁杆熟客，逢人就夸。`); }
    if (c.aff <= -45 && !c.hater) { c.hater = true; repAdd(state, ch.seg, -6); out.push({ id, text: `${ch.name}彻底不来了，还劝别人别来：${SEGMENTS[ch.seg].name}口碑 −6。` }); story(state, '💔', `彻底得罪了${ch.name}。`); }
  }
  return out;
}

export function customerSummary(state) {
  return Object.values(state.customers).filter((c) => c.met).map((c) => ({
    id: c.id, name: CHARACTERS[c.id].name, title: CHARACTERS[c.id].title, emoji: CHARACTERS[c.id].emoji, aff: Math.round(c.aff), memory: c.memory.slice(-5),
    promises: c.promises.filter((p) => p.status === 'open').map((p) => p.name || p.kind),
  }));
}
