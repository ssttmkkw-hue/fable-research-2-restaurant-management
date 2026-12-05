// 街头气泡台词：全部对应真实发生的事（买了/嫌贵走了/排队走了/卖光了/去了对面/烧心/熟客）。
// 这是"可理解的反馈"的一部分：顾客嘴里说的原因，就是引擎里他离开的原因。
import { rngFor } from './rng.js';
import { SEGMENTS, SEG_IDS, CATEGORIES } from './data.js';
import { whyIgnored } from './insight.js';

const POOL = {
  buy: {
    worker: ['来一份，饭压实点', '老板快点，下午还要绑钢筋', '就这个，多浇点汁'],
    office: ['一份，谢谢，我扫你', '麻烦快点，会要开始了', '打包，不要香菜'],
    neighbor: ['给我来一份，我看看怎么样', '先买一份尝尝', '孙子点名要吃这个'],
    student: ['老板来一份！', '我要那个，对对对', '扫码了哈'],
    commuter: ['一份，快', '（边看手机边扫码）', '装袋，谢谢'],
    night: ['来一份，不急', '老板，来点你拿手的', '饿了，整点'],
  },
  happy: {
    worker: ['嚯，这量可以！', '实在！明天还来', '这才叫干活人吃的饭'],
    office: ['咦，比外卖好吃', '可以，拉进午饭白名单', '干净，味道也在线'],
    neighbor: ['嗯！是那个味儿', '不错不错，回头跟楼上说一声', '用料看着就放心'],
    student: ['绝了！发班群！', '好吃到想写进作文', '明天带同桌来'],
    commuter: ['哎，还挺好吃', '这家可以，记一下'],
    night: ['舒服了', '老板手艺可以啊', '下回带朋友来'],
  },
  unhappy: {
    worker: ['就这点？塞牙缝呢', '这价钱这个量……', '不如工地食堂'],
    office: ['一般，有点腻', '性价比不太行', '等这么久就这？'],
    neighbor: ['没有我自己做的好吃', '这个价，啧', '油有点重啊'],
    student: ['emmm 就那样', '踩雷了', '我的生活费在哭'],
    commuter: ['凑合吧', '下次不买了'],
    night: ['一般般', '没什么锅气'],
  },
  regular: {
    worker: ['老板，老样子！', '今天给我多留点肥的', '我又来了，位子给我占着'],
    office: ['老板，老规矩，微辣', '又是我，今天加个蛋', '群里说今天有货我就下来了'],
    neighbor: ['还是这家吃着踏实', '给我留了没？', '吃了半个月了，没烧过心'],
    student: ['老板！今天还有吗！', '我带了三个同学', '放学第一件事'],
    commuter: ['这家……是新开的吗？', '咦，这摊什么时候有的？', '好像在哪吃过'],
    night: ['老板，夜里就指着你了', '老位置', '收工了，来一口'],
  },
  balk: {
    worker: ['排这么长，午休都排没了', '算了，去食堂'],
    office: ['排队？我只有十分钟', '前面七个人……点外卖吧'],
    neighbor: ['人多，一会儿再来', '排啥队，回家下面条'],
    student: ['要上课了，等不了', '队太长，下次'],
    commuter: ['排队？不存在的', '（看了一眼队伍，没减速）', '要迟到了要迟到了'],
    night: ['人挺多啊，换一家', '等太久，酒都醒了'],
  },
  soldout: ['啊？卖完了？', '我特意过来的……', '又没了？下次得早点', '白跑一趟', '老板你倒是多做点啊'],
  price: {
    worker: ['多少？！抢钱啊', '贵了，吃不起', '这价钱我能吃两顿'],
    office: ['这个价不如点外卖', '有点小贵'],
    neighbor: ['这么贵？菜市场才几块', '涨价了吧？以前不这样', '姨自己做才几毛钱成本'],
    student: ['买不起，告辞', '一份顶我半天饭钱'],
    commuter: ['算了', '贵'],
    night: ['有点贵啊老板'],
  },
  rival: {
    worker: ['对面便宜两块，走', '那边量大，去那边'],
    office: ['对面那家评价好像更高', '去对面看看'],
    neighbor: ['对面{r}便宜，先吃他家', '{r}那儿我吃惯了'],
    student: ['对面在搞活动！', '{r}家今天打折，冲'],
    commuter: ['哪家近去哪家'],
    night: ['去{r}那儿坐坐'],
  },
  back: ['对面那个吃完烧心，还是回来了', '贵是贵点，但吃了不烧心', '便宜的吃了两天，胃先投降了', '兜了一圈，还是你家踏实'],
  heartburn: ['老板，昨天吃完烧心烧到半夜', '你这油是不是有问题？', '胃里跟揣了个暖宝宝似的', '昨晚打嗝打到邻居敲墙'],
  orderOk: ['团餐装车！', '订的货齐了，走'],
  orderFail: ['不够数啊老板？', '说好的份数呢'],
  clearance: ['收摊价？那来两份', '打折了！给我包起来'],
  cheapSus: ['这么便宜……能吃吗？', '便宜得我有点慌'],
  // 想吃东西、但压根没往你这儿看的人。{c}=品类名
  noslot: {
    morning: ['大早上吃{c}？胃还没醒呢', '早饭吃{c}，我这是要去扛水泥吗', '早上哪有工夫吃{c}'],
    noon: ['中午就吃个{c}？下午顶不住', '午饭得是正经饭，{c}不算', '{c}当午饭？两点就饿了'],
    evening: ['晚上吃{c}？回家还有饭呢', '晚饭吃{c}，总觉得差点意思', '这个点吃{c}，我妈要骂的'],
    night: ['大半夜吃{c}？', '夜里谁吃{c}啊，来点下酒的才对', '{c}是白天的东西'],
  },
  notaste: {
    worker: ['{c}？吃不饱，干活的要硬菜', '{c}不顶事，两口就没了', '我们班组没人吃{c}'],
    office: ['{c}太油了，下午还要开会', '吃{c}一身味儿，回工位要被嫌弃', '{c}……今天想吃清爽点'],
    neighbor: ['{c}啊，我自己在家做才几块钱', '家里老头子不爱吃{c}', '{c}吃多了不消化'],
    student: ['{c}？我妈天天做', '{c}太普通了，想吃点新鲜的', '吃{c}发不了朋友圈'],
    commuter: ['{c}拿着没法挤地铁', '{c}边走边吃不方便', '（看了一眼{c}，没停）'],
    night: ['夜里吃{c}没气氛', '{c}配不了酒', '来点烤的才对，{c}算了'],
  },
  unaware: ['咦，这儿什么时候多了个摊？', '（低头看手机，从你摊前走过去了）', '这摊是新来的吧，没见过'],
};

export function lineFor(seed, day, i, kind, seg, extra = {}) {
  const rng = rngFor(seed, 'line', day, i, kind);
  let pool = POOL[kind];
  if (pool && !Array.isArray(pool)) pool = pool[seg] || pool.commuter;
  if (!pool) return '';
  return rng.pick(pool).replace('{r}', extra.rival || '对面').replace(/\{c\}/g, extra.cat || '这个');
}

// 把一天的报告变成一串用于动画的"瞬间"（带台词），按时段和 tick 排序
export function buildBubbles(state, report, max = 26) {
  const out = [];
  const seed = state.seed; const day = report.day;
  let i = 0;
  const rng = rngFor(seed, 'bubbles', day);
  const rivalName = report.rivals.find((r) => r.here)?.name;
  // 真实瞬间（来自排队模拟）
  const picks = rng.shuffle(report.moments).slice(0, 60);
  for (const m of picks) {
    if (m.kind === 'buy' && rng.chance(0.55)) continue;
    const text = lineFor(seed, day, i++, m.kind, m.seg);
    if (!text) continue;
    out.push({ slot: m.slot, tick: m.tick, kind: m.kind, seg: m.seg, text });
  }
  // 聚合原因：嫌贵、去对面、回流、烧心
  const slotIds = report.slots;
  const any = () => ({ slot: rng.pick(slotIds), tick: rng.int(2, 13) });
  for (const g of SEG_IDS) {
    const s = report.segs[g];
    const n1 = Math.min(3, Math.round(s.priceLost / 8));
    for (let k = 0; k < n1; k++) out.push({ ...any(), kind: 'price', seg: g, text: lineFor(seed, day, i++, 'price', g) });
    const n2 = Math.min(3, Math.round(s.toRival / 10));
    if (rivalName) for (let k = 0; k < n2; k++) out.push({ ...any(), kind: 'rival', seg: g, text: lineFor(seed, day, i++, 'rival', g, { rival: rivalName }) });
  }
  // 压根没考虑你的人：时段不对 / 口味不对 / 没注意到（原因来自 insight.js，与结算页的解释一致）
  if (slotIds.length) {
    const catName = report.products[0] ? CATEGORIES[report.products[0].cat].name : '这个';
    for (const w of whyIgnored(state, report, 3)) {
      const n = Math.min(2, 1 + Math.floor(w.missed / 60));
      for (let k = 0; k < n; k++) {
        const at = any();
        if (w.reason === 'slot') out.push({ ...at, kind: 'nofit', seg: w.seg, text: lineFor(seed, day, i++, 'noslot', at.slot, { cat: catName }) });
        else if (w.reason === 'taste') out.push({ ...at, kind: 'nofit', seg: w.seg, text: lineFor(seed, day, i++, 'notaste', w.seg, { cat: catName }) });
      }
    }
    if (report.unaware >= 15) out.push({ ...any(), kind: 'unaware', seg: 'commuter', text: lineFor(seed, day, i++, 'unaware') });
  }
  if (report.hbYesterday > 0 && slotIds.length) for (let k = 0; k < Math.min(2, report.hbYesterday); k++) out.push({ slot: slotIds[0], tick: 1 + k * 2, kind: 'heartburn', seg: 'neighbor', text: lineFor(seed, day, i++, 'heartburn') });
  if (report.backflow > 2 && slotIds.length) out.push({ ...any(), kind: 'back', seg: 'neighbor', text: lineFor(seed, day, i++, 'back') });
  const prod = report.products[0];
  if (prod && prod.price < CATEGORIES[prod.cat].refPrice * 0.68 && slotIds.length) out.push({ ...any(), kind: 'cheapSus', seg: 'office', text: lineFor(seed, day, i++, 'cheapSus') });
  // 排序 + 截断（优先保留"有信息量"的）
  const weight = { nofit: 5, unaware: 3, soldout: 5, balk: 4, price: 4, rival: 4, heartburn: 6, back: 6, happy: 3, unhappy: 4, regular: 3, buy: 1, orderOk: 5, orderFail: 6, clearance: 3, cheapSus: 4 };
  const slotOrder = (s) => ['morning', 'noon', 'evening', 'night'].indexOf(s);
  let arr = out.filter((b) => slotIds.includes(b.slot));
  if (arr.length > max) {
    arr = rng.shuffle(arr).sort((a, b) => (weight[b.kind] || 1) - (weight[a.kind] || 1)).slice(0, max);
  }
  // 同类台词去重
  const seen = new Set();
  arr = arr.filter((b) => { if (seen.has(b.text)) return false; seen.add(b.text); return true; });
  arr.sort((a, b) => slotOrder(a.slot) - slotOrder(b.slot) || a.tick - b.tick);
  return arr;
}
