// 街头气泡台词：全部对应真实发生的事（买了/嫌贵走了/排队走了/卖光了/去了对面/烧心/熟客）。
// 这是"可理解的反馈"的一部分：顾客嘴里说的原因，就是引擎里他离开的原因。
import { rngFor } from './rng.js';
import { SEGMENTS, SEG_IDS, CATEGORIES } from './data.js';
import { whyIgnored } from './insight.js';

const POOL = {
  buy: {
    worker: ['老板快点，下午还要绑钢筋', '来一份，分量给足', '两份，一份给我徒弟', '就这个，别跟我讲故事，上', '照昨天那样来', '先来一份，不够我再回来'],
    office: ['一份，谢谢，我扫你', '麻烦快点，会要开始了', '能开发票吗？……开玩笑的', '帮同事带一份，她在改第八版方案', '快快快，电梯要等十分钟', '一份。今天第一顿，也可能是最后一顿'],
    neighbor: ['给我来一份，我看看怎么样', '先买一份尝尝，好吃再叫老头子来', '孙子点名要吃这个', '你这儿干净不？我看看你的手', '来一份，少放盐，血压高', '我就路过，闻着味儿了'],
    student: ['老板来一份！', '我要那个，对对对', '扫码了哈', '老板我只有这么多，够吗', '给我同桌也带一份，他请', '快，还有七分钟打铃'],
    commuter: ['一份，快', '（边看手机边扫码）', '装袋，谢谢', '（指了指，扫码，全程没说话）', '车还有两分钟到，来得及吗'],
    night: ['来一份，不急', '老板，来点你拿手的', '饿了，整点', '刚下班，随便来点热的', '给代驾的兄弟也来一份'],
  },
  // 品类专属的点单话（{c} 不需要，直接写死才像真的）
  buyCat: {
    baozi: ['两个肉的一个菜的，快', '烫不烫？烫的才要', '拿个袋子套上，我路上吃', '皮薄的那屉还有吗', '肉包里有肉吧？我就确认一下'],
    jianbing: ['加俩蛋，不要葱，多放脆的', '加根肠，辣椒少少的', '薄脆来两片，我爱听那声儿', '摊圆点儿，上回那个像地图', '酱多刷一遍，我口重'],
    zhujiao: ['多浇点卤汁，饭我能再吃一碗', '肥瘦各一半，谢谢', '挑个大的，今天发工资', '加个卤蛋，酸菜多来点', '饭压实点，别跟我客气'],
    milktea: ['三分糖，去冰，加珍珠', '全糖！今天不想活得太清醒', '大杯少冰，吸管要粗的', '半糖……算了全糖吧，周一嘛', '跟上次一样，上次是啥来着'],
    bbq: ['二十串肉，十串腰子，多放辣', '烤老一点，焦的香', '先来十串垫垫，不够再加', '鸡翅刷蜜，别告诉我老婆', '辣椒面另放，我朋友不能吃辣——他装的'],
    hefan: ['两荤一素，饭多打点', '红烧肉那格……手别抖，别抖！', '汤是免费的吧？来两碗', '素的换成荤的行不行？我加钱——加一块', '饭盒盖不上才叫实在'],
  },
  happy: {
    worker: ['嚯，这量可以！', '实在！明天还来', '这才对得起我这身汗', '行，这家不糊弄人', '吃完能再扛两袋水泥'],
    office: ['咦，比外卖好吃', '可以，拉进午饭白名单', '干净，味道也在线', '发到部门群了，别谢我', '今天的 KPI 是它给的'],
    neighbor: ['嗯！是那个味儿', '不错不错，回头跟楼上说一声', '用料看着就放心', '比我儿媳妇做的强——这话你别外传', '明天我带保温桶来'],
    student: ['绝了！发班群！', '好吃到想写进作文', '明天带同桌来', '这比食堂强出一个学区房', '我宣布这是本周最佳'],
    commuter: ['哎，还挺好吃', '这家可以，记一下', '（边走边吃，回头看了一眼招牌）'],
    night: ['舒服了', '老板手艺可以啊', '下回带朋友来', '就是这口，一天没白熬'],
  },
  unhappy: {
    worker: ['就这点？塞牙缝呢', '这价钱这个量……', '不如工地食堂', '吃完更饿了你信吗'],
    office: ['一般，有点腻', '性价比不太行', '等这么久就这？', '下午要犯困了', '拍照挺好看，就是拍照挺好看'],
    neighbor: ['没有我自己做的好吃', '这个价，啧', '油有点重啊', '我回去得喝两杯茶压一压'],
    student: ['emmm 就那样', '踩雷了', '我的生活费在哭', '不如泡面，泡面还有汤'],
    commuter: ['凑合吧', '下次不买了', '（皱了下眉，继续赶路）'],
    night: ['一般般', '没什么锅气', '这口不值得我绕路'],
  },
  regular: {
    worker: ['老板，老样子！', '今天给我多留点', '我又来了，位子给我占着', '班组都知道我在你这儿办了"月卡"', '闻着味儿我就知道你出摊了'],
    office: ['老板，老规矩', '又是我，今天加个蛋', '群里说今天有货我就下来了', '我工位上现在全是你家的袋子', '我一周来五天，比打卡还准'],
    neighbor: ['还是这家吃着踏实', '给我留了没？', '吃了半个月了，没烧过心', '昨天你没来，我转了两圈', '我跟一单元的都说了'],
    student: ['老板！今天还有吗！', '我带了三个同学', '放学第一件事', '老板你认得我吧？我是常来的那个', '我们班一半人都吃过你家了'],
    commuter: ['又是这个点，又是我', '（熟练地扫码，熟练地接袋子）', '赶车也得先来你这儿'],
    night: ['老板，夜里就指着你了', '老位置', '收工了，来一口', '今晚还是你这儿亮着灯'],
  },
  balk: {
    worker: ['排这么长，午休都排没了', '算了，去食堂', '我排队的工夫能砌半堵墙', '这队比发工资的还长'],
    office: ['排队？我只有十分钟', '前面这么多人……点外卖吧', '我的午休不是用来罚站的', '（看表）来不及了，啃面包吧', '排到我，会都开完了', '我们组长说排队超过五分钟算旷工', '这队伍，够开个站会了', '算了，楼下便利店的饭团在等我'],
    neighbor: ['人多，一会儿再来', '排啥队，回家下面条', '哎哟这么多人，我腿不行'],
    student: ['要上课了，等不了', '队太长，下次', '再排就要被班主任抓了'],
    commuter: ['排队？不存在的', '（看了一眼队伍，没减速）', '要迟到了要迟到了', '有这工夫我都到公司了', '下一班车四分钟，你这队八分钟', '（小跑着经过，闻了一下，没舍得停）'],
    night: ['人挺多啊，换一家', '等太久，酒都醒了', '排队是白天的事'],
  },
  soldout: ['啊？卖完了？', '我特意过来的……', '又没了？下次得早点', '白跑一趟', '老板你倒是多做点啊', '我在楼上就闻见了，下来没了？', '你这是饥饿营销吧', '明天给我留一份，我先扫你'],
  price: {
    worker: ['多少？！抢钱啊', '贵了，吃不起', '这价钱我能吃两顿', '你这是按钢筋的价卖的吧'],
    office: ['这个价不如点外卖', '有点小贵', '再加几块我都能吃食堂小炒了', '（看了眼价格牌，默默把手机收了回去）'],
    neighbor: ['这么贵？菜市场才几块', '涨价了吧？以前不这样', '姨自己做才几毛钱成本', '你当我不知道行情？'],
    student: ['买不起，告辞', '一份顶我半天饭钱', '老板你知道我一个月生活费多少吗', '看看就好，看看不要钱'],
    commuter: ['算了', '贵', '（扫了一眼价格，脚步都没停）'],
    night: ['有点贵啊老板', '这价我去店里坐着吃不香吗'],
  },
  rival: {
    worker: ['对面便宜两块，走', '那边量大，去那边', '{r}那儿饭能续，走了'],
    office: ['对面那家评价好像更高', '去对面看看', '同事说{r}家不错，我去试试', '{r}那边不用排', '今天换换口味，去{r}那儿', '{r}家在群里发券了', '我不是不爱你，是{r}那边快'],
    neighbor: ['对面{r}便宜，先吃他家', '{r}那儿我吃惯了', '我跟{r}都处出感情了'],
    student: ['对面在搞活动！', '{r}家今天打折，冲', '{r}家能拍照，去那边'],
    commuter: ['哪家近去哪家', '（顺脚拐进了{r}那边）'],
    night: ['去{r}那儿坐坐', '{r}那边人多，热闹'],
  },
  back: ['对面那个吃完烧心，还是回来了', '贵是贵点，但吃了不烧心', '便宜的吃了两天，胃先投降了', '兜了一圈，还是你家踏实', '我承认我出过轨，对面的，就一次', '便宜两块，胃药花了二十'],
  heartburn: ['老板，昨天吃完烧心烧到半夜', '你这油是不是有问题？', '胃里跟揣了个暖宝宝似的', '昨晚打嗝打到邻居敲墙', '我昨晚梦见自己是个打火机', '吃完你家的，我把胃药当糖吃', '老板，"不烧心"三个字你敢写招牌上不'],
  orderOk: ['团餐装车！', '订的货齐了，走', '点过数了，一份不少'],
  orderFail: ['不够数啊老板？', '说好的份数呢', '我回去怎么跟领导交代'],
  clearance: ['收摊价？那来两份', '打折了！给我包起来', '我就等你这个点呢', '明天的午饭也有了'],
  cheapSus: ['这么便宜……能吃吗？', '便宜得我有点慌', '这价格，你是来做慈善还是来清库存的'],
  // 想吃东西、但压根没往你这儿看的人。{c}=品类名
  noslot: {
    morning: ['大早上吃{c}？胃还没醒呢', '早饭吃{c}，我这是要去扛水泥吗', '早上哪有工夫吃{c}', '{c}当早饭？我血糖先替我拒绝了'],
    noon: ['中午就吃个{c}？下午顶不住', '午饭得是正经饭，{c}不算', '{c}当午饭？两点就饿了', '中午吃{c}，三点我就得去茶水间偷饼干'],
    evening: ['晚上吃{c}？回家还有饭呢', '晚饭吃{c}，总觉得差点意思', '这个点吃{c}，我妈要骂的', '晚饭想吃口热乎正经的'],
    night: ['大半夜吃{c}？', '夜里谁吃{c}啊，来点下酒的才对', '{c}是白天的东西', '这个点了，{c}压不住酒'],
  },
  notaste: {
    worker: ['{c}？吃不饱，干活的要硬菜', '{c}不顶事，两口就没了', '我们班组没人吃{c}', '{c}是给坐办公室的吃的'],
    office: ['{c}太油了，下午还要开会', '吃{c}一身味儿，回工位要被嫌弃', '{c}……今天想吃清爽点', '我在减脂，{c}会出现在我的噩梦里'],
    neighbor: ['{c}啊，我自己在家做才几块钱', '家里老头子不爱吃{c}', '{c}吃多了不消化', '{c}我做了三十年，还用买？'],
    student: ['{c}？我妈天天做', '{c}太普通了，想吃点新鲜的', '吃{c}发不了朋友圈', '{c}没有灵魂，我要有灵魂的'],
    commuter: ['{c}拿着没法挤地铁', '{c}边走边吃不方便', '（看了一眼{c}，没停）', '{c}在地铁里吃会被拍下来的'],
    night: ['夜里吃{c}没气氛', '{c}配不了酒', '来点烤的才对，{c}算了', '{c}太乖了，夜里要吃点不乖的'],
  },
  unaware: ['咦，这儿什么时候多了个摊？', '（低头看手机，从你摊前走过去了）', '这摊是新来的吧，没见过', '（戴着耳机，目不斜视）', '刚才那儿是不是有个摊？算了'],
};

// 每个台词池按"种子定起点、每天往后挪、当天依次取"的顺序轮转：同一句话要过很多天才会再出现
const useCount = new Map();
export function lineFor(seed, day, i, kind, seg, extra = {}) {
  let pool = POOL[kind]; let key = kind;
  if (pool && !Array.isArray(pool)) { key = `${kind}/${pool[seg] ? seg : 'commuter'}`; pool = pool[seg] || pool.commuter; }
  if (kind === 'buy' && extra.catId && POOL.buyCat[extra.catId] && rngFor(seed, 'buycat', day, i).chance(0.5)) { pool = POOL.buyCat[extra.catId]; key = `buyCat/${extra.catId}`; }
  if (!pool) return '';
  const ck = `${seed}|${day}|${key}`;
  const n = useCount.get(ck) || 0; useCount.set(ck, n + 1);
  if (useCount.size > 4000) useCount.clear();
  const base = rngFor(seed, 'linebase', key).int(0, pool.length - 1);
  const step = pool.length > 4 ? 3 : 1;
  return pool[(base + day * step + n) % pool.length].replace('{r}', extra.rival || '对面').replace(/\{c\}/g, extra.cat || '这个');
}

// 把一天的报告变成一串用于动画的"瞬间"（带台词），按时段和 tick 排序
export function buildBubbles(state, report, max = 26) {
  const out = [];
  const seed = state.seed; const day = report.day;
  let i = 0;
  const rng = rngFor(seed, 'bubbles', day);
  for (const k of [...useCount.keys()]) if (k.startsWith(`${seed}|${day}|`)) useCount.delete(k);
  const catId = report.products[0] ? report.products[0].cat : null;
  const rivalName = report.rivals.find((r) => r.here)?.name;
  // 真实瞬间（来自排队模拟）
  const picks = rng.shuffle(report.moments).slice(0, 60);
  for (const m of picks) {
    if (m.kind === 'buy' && rng.chance(0.55)) continue;
    const text = lineFor(seed, day, i++, m.kind, m.seg, { catId });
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
