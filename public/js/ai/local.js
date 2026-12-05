// 本地模拟模式（无 API 时使用）。这不是 AI：是关键词/规则解析器 + 模板台词。
// 界面上所有来自这里的内容都会标注"⚙️本地模拟"，不冒充模型。
import { ENTITY_TYPES, SEG_IDS, SEGMENTS } from '../engine/data.js';
import { rngFor } from '../engine/rng.js';

const SEG_WORDS = {
  worker: /工人|工友|民工|工地|师傅|班组|干活的|骑手|快递/,
  office: /白领|上班族|写字楼|打工人|同事|办公室|公司|加班/,
  neighbor: /街坊|邻居|大妈|阿姨|小区|业主|老人|大爷|居民|广场舞/,
  student: /学生|同学|校园|学校|孩子|班级|年轻人|社团/,
  commuter: /路人|赶路|通勤|地铁|过路/,
  night: /夜|代驾|喝酒|夜猫|熬夜|下夜班|宵夜/,
};
const ENTITY_WORDS = {
  gym: /健身|撸铁|私教|瑜伽/, frontdesk: /前台|物业|行政|写字楼/, cowork: /联合办公|共享办公|创业园/, projectdept: /项目部|工地食堂|包工头|工程/,
  dorm: /宿舍|工棚/, hardware: /五金|劳保/, squaredance: /广场舞|舞队|跳舞/, drivingschool: /驾校|学车|教练/, mahjong: /棋牌|麻将|牌友/,
  courier: /快递|驿站/, bikehub: /网约车|司机|出租|滴滴/, internetbar: /网吧|网咖|电竞/, club: /社团|学生会|乐队/, cramschool: /培训班|补习|辅导/, ktv: /KTV|ktv|唱歌|量贩/, driverhub: /代驾/,
};

const num = (re, text) => { const m = text.match(re); return m ? Number(m[1]) : null; };
export function parseNumbers(text) {
  const zh = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5 };
  const t = text.replace(/([一二两三四五六七八九十半])(?=[折块元份天倍成])/g, (m, c) => String(zh[c]));
  const out = {};
  out.price = num(/(\d+(?:\.\d+)?)\s*(?:块|元|¥)/, t);
  const tu = t.replace(/(块|元|¥)\s*(?:1|每)\s*(?:份|个|杯|套)/g, '$1').replace(/(?:1|每)\s*(?:份|个|杯|套)\s*\d/g, ' ');
  out.units = num(/(\d+)\s*(?:份|单|个|套|杯|人份)/, tu);
  out.days = num(/(\d+)\s*天/, t);
  out.mult = num(/(\d+)\s*倍/, t);
  const zhe = num(/(\d+(?:\.\d+)?)\s*折/, t);
  if (zhe != null) out.pct = Math.round((1 - (zhe > 10 ? zhe / 100 : zhe / 10)) * 100);
  const pc = num(/(\d+)\s*(?:%|％|个点)/, t);
  if (pc != null) out.pct = out.pct ?? pc;
  if (/半价/.test(t)) out.pct = 50;
  if (/第[二2][份杯个件碗]半价/.test(t)) out.pct = 25;
  const cz = t.match(/充\s*(\d+)\s*(?:块|元)?\s*送\s*(\d+)/);
  if (cz) { out.topup = Number(cz[1]); out.bonusPct = Math.round(Number(cz[2]) / Math.max(1, Number(cz[1])) * 100); }
  return out;
}
function segsIn(text) { return SEG_IDS.filter((g) => SEG_WORDS[g].test(text)); }
function slotsIn(text) {
  const s = [];
  if (/早上|早市|早餐|清晨/.test(text)) s.push('morning');
  if (/中午|午市|午餐|午休/.test(text)) s.push('noon');
  if (/傍晚|晚市|晚餐|下班|放学|下午/.test(text)) s.push('evening');
  if (/夜宵|深夜|半夜|夜里|夜间|晚上九点|收摊后/.test(text)) s.push('night');
  return s;
}

// ---------- 自由经营点子 ----------
export function localIdeaParse({ text, ctx }) {
  const t = String(text || '').trim();
  if (t.length < 3) return { clarify: '点子太短了。说说：对谁？做什么？打算花多少？' };
  const n = parseNumbers(t);
  const segs = segsIn(t);
  const slots = slotsIn(t);
  const parts = [];
  const ent = (ctx.entities || []).find((e) => ENTITY_WORDS[e.id] && ENTITY_WORDS[e.id].test(t));
  const anyEnt = Object.keys(ENTITY_WORDS).find((id) => ENTITY_WORDS[id].test(t));
  const fitFor = (e) => {
    if (!e) return 0.45;
    const likes = ENTITY_TYPES[e.id || e].like;
    const hit = likes.filter((w) => t.includes(w)).length;
    return Math.min(1, 0.4 + hit * 0.25);
  };

  // 这些其实不需要"点子"，直接操作即可
  if (/^(涨价|降价|调价)/.test(t) || /把?价格?(调|改|涨|降)到/.test(t)) return { redirect: '改价格不用点子——在备货界面直接点价格的 +/− 就行。' };
  if (/雇|招人|请个?帮手|招个?工/.test(t) && !/临时/.test(t)) return { redirect: '雇人在"升级"面板里。' };
  if (/搬|换个?地方|换位置/.test(t) && !/送/.test(t)) return { redirect: '搬摊在"升级"面板里。' };
  if (/装修|开店|盘个?店|租铺/.test(t)) return { redirect: '开店在"升级"面板里，那里有押金、装修和日租的报价。' };
  if (/借钱|贷款/.test(t)) return { redirect: '借钱在"升级"面板的借贷区。' };

  if (/联名|合作|异业|进驻|摆到|驻点|团建/.test(t) || (anyEnt && /套餐|专供|特供|定制/.test(t))) {
    if (anyEnt && !ent) return { clarify: `这片商圈没有${ENTITY_TYPES[anyEnt].name}。附近有：${(ctx.entities || []).map((e) => e.name).join('、')}。要不要换个合作对象？` };
    if (ent) parts.push({ prim: 'partnership', params: { entity: ent.id, offer: t.slice(0, 14), sharePct: n.pct && n.pct <= 20 ? n.pct : 10 }, fit: fitFor(ent) });
    else if ((ctx.entities || []).length) return { clarify: `想和谁合作？附近有：${ctx.entities.map((e) => e.name).join('、')}。` };
  }
  if (/团餐|包餐|包月|长期订|订餐|工作餐|食堂/.test(t)) {
    const e = ent || (ctx.entities || [])[0];
    if (anyEnt && !ent) return { clarify: `这片商圈没有${ENTITY_TYPES[anyEnt].name}。附近有：${(ctx.entities || []).map((x) => x.name).join('、')}。` };
    if (e) parts.push({ prim: 'catering', params: { entity: e.id, units: n.units || 20, discountPct: n.pct && n.pct <= 25 ? n.pct : 10 }, fit: fitFor(e) });
  }
  if (/外卖|配送|送餐|送上门|跑腿|上平台|美团|饿了么|送.{0,6}上楼|送到(楼|工位|宿舍|家|门口|办公室)|送货上门/.test(t)) parts.push({ prim: 'delivery', params: { mode: /自己送|帮手送|我送|亲自|上楼|送到/.test(t) && !/平台|美团|饿了么/.test(t) ? 'self' : 'platform' } });
  if (/储值|充值|会员卡|办卡|预存|充\d+送/.test(t)) parts.push({ prim: 'membership', params: { amount: n.topup || n.price || 50, bonusPct: n.bonusPct || n.pct || 10 } });
  if (/收摊前|关门前|清货|尾货|晚上打折|卖不完.*(折|便宜)|临期/.test(t)) parts.push({ prim: 'clearance', params: { pct: n.pct || 40 } });
  else if (/打折|折扣|优惠|特价|便宜|减价|半价|学生价|工友价|街坊价|第二[份杯]|满减|立减|\d折/.test(t)) parts.push({ prim: 'discount', params: { segs: segs.length ? segs : 'all', slots: slots.length ? slots : null, pct: n.pct || 10, days: n.days || (/(长期|永久|一直)/.test(t) ? null : 5) } });
  if (/免费(续|加|送)|续饭|续杯|加饭|加面|加量|管饱|送(小菜|豆浆|姜汤|例汤|汤|饮料|卤蛋|水|咸菜|小食|水果|酸梅汤|绿豆汤)|买.{0,4}送|不限量/.test(t) && !/充\s*\d+/.test(t)) {
    const what = (t.match(/(续饭|续杯|加饭|加面|小菜|豆浆|姜汤|酸梅汤|绿豆汤|例汤|汤|饮料|卤蛋|咸菜|水果|矿泉水|水)/) || [])[1];
    parts.push({ prim: 'free_addon', params: { segs: segs.length ? segs : 'all', level: /不限量|管饱|随便/.test(t) ? 3 : /多|大/.test(t) ? 2 : 1, what: what ? `免费${what.replace(/^续|^加/, (m) => m)}` : '' } });
  }
  if (/套餐|加购|搭配|组合|加\d+(块|元)|豪华版|升级版|加个?(蛋|肉|肠|料)/.test(t) && !parts.some((p) => p.prim === 'partnership')) parts.push({ prim: 'bundle', params: { what: (t.match(/加个?(蛋|肉|肠|饮料|汤|小菜|料)/) || [])[1] || '', addPrice: n.price && n.price <= 12 ? n.price : null, days: n.days } });
  if (/接龙|预订|预约|订餐群|微信群|取号|叫号|排号|拉群/.test(t)) parts.push({ prim: 'preorder_group', params: { seg: segs[0] || 'office' } });
  if (/包赔|赔\d+倍|假一赔|不好吃(退|不要)钱|无效退款|烧心.*赔|承诺/.test(t)) parts.push({ prim: 'guarantee', params: { payoutMult: n.mult || 3 } });
  else if (/公示|透明|明厨|亮灶|进货单|直播后厨|看得见|溯源/.test(t)) parts.push({ prim: 'quality_show', params: {} });
  if (/传单|地推|发单|横幅|喇叭|抖音|短视频|小红书|投流|推广|宣传|试吃|朋友圈|打广告|拍视频|网红|探店|直播带货|招牌|灯箱|海报/.test(t) && !/直播后厨/.test(t)) {
    const ch = /试吃/.test(t) ? 'tasting' : /抖音|短视频|小红书|投流|拍视频|网红|探店|直播带货/.test(t) ? 'video' : /横幅|喇叭/.test(t) ? 'banner' : 'flyer';
    parts.push({ prim: 'marketing', params: { channel: ch, budget: n.price && n.price >= 50 ? n.price : 200, segs: segs.length ? segs : 'all' } });
  }
  if (/新品|新口味|限定|联名款|特色|招牌(?!.{0,3}(挂|换|做|灯))|秘制|改良|出个|推出|研发|高蛋白|低脂|轻食|减脂|养生|儿童|加辣|爆辣|芝士|榴莲/.test(t) && !parts.some((p) => p.prim === 'bundle')) {
    const name = (t.match(/[“"「『《]([^”"」』》]{2,12})[”"」』》]/) || [])[1] || (t.match(/(高蛋白|低脂|轻食|减脂|养生|儿童|爆辣|芝士|榴莲)[一-龥]{0,6}/) || [])[0] || '特色新品';
    const wantSegs = segs.length ? segs : /高蛋白|低脂|轻食|减脂/.test(t) ? ['office'] : /儿童/.test(t) ? ['neighbor'] : /爆辣|芝士|榴莲/.test(t) ? ['student'] : 'all';
    const sensible = /高蛋白|低脂|轻食|减脂|养生|儿童|秘制|招牌|改良/.test(t) ? 0.7 : 0.5;
    parts.push({ prim: 'new_product', params: { name: name.slice(0, 12), complexity: /复杂|现做|手工/.test(t) ? 3 : 2, segs: wantSegs }, fit: sensible });
  }
  if (/座位|板凳|桌椅|热水|雨伞|送伞|借伞|充电|手套|口罩|围裙|纸巾|遮阳|风扇|暖|wifi|WiFi|歇脚|休息/.test(t)) {
    const what = (t.match(/(座位|板凳|桌椅|热水|雨伞|伞|充电|手套|口罩|纸巾|遮阳|风扇|歇脚)/) || [])[1] || '服务升级';
    parts.push({ prim: 'service', params: { what: `提供${what}`, segs: segs.length ? segs : 'all', dailyCost: n.price && n.price <= 40 ? n.price : 8 } });
  }
  let vague = false;
  if (!parts.length) {
    if (/抽奖|集章|打卡|活动|比赛|表演|唱歌|直播|游戏|猜|挑战|节日|庆|周年/.test(t)) {
      parts.push({ prim: 'custom', params: { what: t.slice(0, 16), segs: segs.length ? segs : 'all', upfront: n.price && n.price >= 50 ? n.price : 150, daily: 0, days: n.days || 5 }, fit: 0.45 });
    } else if (t.length >= 6 && /玩偶|跳舞|揽客|吆喝|叫卖|扮|穿|摆|挂|贴|画|写|唱|送|请|办|搞|做|发|拍|讲|喊|演|弄|开/.test(t)) {
      // 关键词没对上，但看得出是"想搞点动静"：按一次性小活动估价，并在说明里讲清楚这是粗估
      vague = true;
      parts.push({ prim: 'custom', params: { what: t.slice(0, 16), segs: segs.length ? segs : 'all', upfront: n.price && n.price >= 50 ? n.price : 120, daily: 0, days: n.days || 4 }, fit: 0.35 });
    } else {
      return { clarify: '（本地模拟没完全听懂）能再具体点吗？比如"给工友免费加饭""和驾校搞联名套餐""收摊前五折清货""充 50 送 10"。' };
    }
  }
  const pitch = vague ? '本地模拟没完全听懂细节，先按“一次性小活动”粗估；契合度按偏低算。接上真实模型后能理解得更细。' : `本地模拟把你的话拆成了 ${Math.min(3, parts.length)} 个动作，成本与效果由规则引擎计算。`;
  return { title: '', pitch, parts: parts.slice(0, 3) };
}

// ---------- 场景里的自由回复 ----------
function bigrams(s) { const out = new Set(); const t = String(s).replace(/[\s，。！？、,.!?：:（）()"“”]/g, ''); for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2)); return out; }
function sim(a, b) { const A = bigrams(a), B = bigrams(b); if (!A.size || !B.size) return 0; let hit = 0; for (const x of A) if (B.has(x)) hit++; return hit / Math.sqrt(A.size * B.size); }

const REPLY = {
  rude: ['嘿，有话好好说。', '你这脾气，比我锅里的油还冲。', '行行行，你嗓门大你有理。'],
  lost: ['啊？你这话我没太听明白。行还是不行，给个准话。', '你绕了一圈，我还是不知道你答没答应。', '说人话：干，还是不干？'],
  ask: ['你先别问我，你自己拿个主意。', '价钱和条件都摆在这儿了，你给句痛快话。', '问来问去的——行不行，一句话。'],
  warm: ['行，你这人说话中听。', '嗐，客气啥。', '就冲你这句话，这事好商量。'],
  ok: ['嗯，明白你的意思了。', '行，我听懂了。', '成，你这么说我心里有数了。', '好嘞。'],
};

export function localSceneReply({ scene, text, seed }) {
  const t = String(text || '').trim();
  const opts = (scene.options || []).filter((o) => !o.disabled);
  if (!opts.length) return { choose: null, reply: '……', tone: 'neutral' };
  // "行不行/好不好/能不能……"是在问，不是在答
  const asking = /行不行|好不好|成不成|可不可以|能不能|可以吗|行吗|好吗|[吗呢？?]\s*$/.test(t);
  const core = t.replace(/行不行|好不好|成不成|可不可以|能不能/g, '');
  const neg = /不行|不要|不用|不了|不接|不签|不干|不买|不给|算了|没空|做不了|拒绝|免了|别来|没钱|太贵|再说吧|不赔|没门/.test(core);
  const pos = !asking && /^(行|好|可以|成|中|干|签|接|来|要|嗯)|没问题|同意|答应|成交|安排|说定|就这么|听你的|冲|好的|可以的|愿意/.test(core) && !neg;
  const rude = /滚|傻|蠢|骗子|去死|有病|神经|垃圾|闭嘴/.test(t);
  const warm = /谢谢|辛苦|麻烦您|不好意思|对不起|抱歉|请|您/.test(t);
  let best = null;
  opts.forEach((o, i) => {
    const A = bigrams(t), B = bigrams(o.label + (o.hint || ''));
    let hit = 0; for (const x of A) if (B.has(x)) hit++;
    const raw = A.size && B.size ? hit / Math.sqrt(A.size * B.size) : 0;
    // 只撞上一个词（比如"便宜"）不算听懂：要么两个词以上对得上，要么整体很像
    let sc = hit >= 2 || raw >= 0.34 ? raw * 3 : 0;
    if (pos && i === 0) sc += 1;
    if (neg && i === opts.length - 1) sc += 1;
    if (!best || sc > best.s) best = { o, s: sc };
  });
  const n = parseNumbers(t);
  const out = { choose: best.s >= 0.25 ? best.o.id : null, tone: rude ? 'rude' : warm ? 'warm' : 'neutral' };
  if (n.price) out.price = n.price;
  if (n.units) out.units = n.units;
  const name = scene.speaker && scene.speaker.name ? scene.speaker.name : '对方';
  const rng = rngFor(seed || 1, 'reply', t.length, t.charCodeAt(0) || 0, name);
  const haggling = scene.custom && (n.price || n.units);
  if (rude) out.reply = rng.pick(REPLY.rude);
  else if (haggling) out.reply = '你开的这个条件，我掂量掂量。';
  else if (out.choose == null) out.reply = rng.pick(asking ? REPLY.ask : REPLY.lost);
  else if (warm) out.reply = rng.pick(REPLY.warm);
  else out.reply = rng.pick(REPLY.ok);
  out.understood = out.choose != null ? best.o.label : null;
  out.speaker = name;
  return out;
}

// ---------- 今日街谈巷议（群聊摘要）----------
// 每条都对应当天真实发生的一件事；优先说"最该让老板知道的"，再补一条闲话。
export function localChatter({ facts }) {
  const f = facts; const hot = []; const mild = [];
  const rng = rngFor(f.seed || 1, 'chatter', f.day);
  const n0 = f.names[0], n1 = f.names[1], n2 = f.names[2];
  const P = (list, cond, who, ...texts) => { if (cond) list.push({ who, text: rng.pick(texts) }); };
  // —— 出了事的 ——
  P(hot, f.soldout >= 8, n0 || '跑空的小陈', `今天去晚了，${f.cat}又卖光了`, `${f.soldout} 个人没买到吧今天，老板能不能多做点`, `我就晚下来五分钟，${f.cat}没了。五分钟！`);
  P(hot, f.balk >= 10, '打工人小刘', '楼下那家排队排到怀疑人生', '看了一眼队伍，转身点了外卖', `那家${f.cat}好吃是好吃，就是队伍比我的待办还长`, '建议老板雇个人，我排队排得腿都细了');
  const hbBad = f.hb >= Math.max(2, f.units * 0.03);
  P(hot, hbBad, n1 || '三单元老李', `有没有人吃了那家${f.cat}烧心的？我一个人这样吗`, '昨晚胃里烧得慌，不知道是不是那家的油', `吃完那家${f.cat}，我半夜起来找胃药，找了三个抽屉`);
  P(hot, hbBad && f.ingredients === '省钱料', '养生的芳姐', '我说什么来着，便宜油吃不得', '烧心的举个手，我统计一下');
  P(hot, f.priceLost >= 12, '精打细算王', `${f.price} 块一份？我还是自己带饭吧`, `那家${f.cat}是好吃，就是 ${f.price} 有点下不去手`, `${f.price} 块，我在心里算了一下，等于我两趟地铁`);
  P(hot, f.sat != null && f.sat < 0.45 && f.units >= 20, '挑剔的阿伟', `那家${f.cat}也就那样吧`, '吃完没有任何记忆点', `${f.cat}我吃了，我的评价是：吃了`);
  P(hot, f.rivalPromo, '羊毛党小美', `${f.rivalName}那边搞活动！姐妹们冲`, `${f.rivalName}打折了，今天吃他家`, `${f.rivalName}发券了，对不起了新老板，我是有原则的人——谁便宜吃谁`);
  P(hot, f.orderFail, '订餐的', '说好的份数没给够，以后不找他了', '团餐少了数，我被领导当众问"饭呢"');
  P(hot, f.orderOk, n0 || '订餐的', '今天订的那批准时到了，靠谱', '团餐一份没少，还是热的。这老板能处');
  P(hot, f.waste >= 12, '收摊时路过的', `看见老板收摊，剩了得有 ${f.waste} 份，怪可惜的`, '那家今天备多了吧，收摊的时候盒子还摞着');
  P(hot, f.unaware >= 60 && f.day >= 2 && f.day <= 4 && rng.chance(0.6), '住对面楼的', `${f.spot}新来了个卖${f.cat}的？我怎么不知道`, `楼下多了个${f.cat}摊，有人吃过吗，求评价`);
  // —— 夸的 ——
  P(hot, f.sat >= 0.7 && f.units >= 30, n0 || '吃货阿珍', `安利一下${f.spot}那家${f.cat}，吃了不烧心`, `今天那家${f.cat}可以的，明天还去`, `${f.spot}那家${f.cat}，我给个好评，不是托`);
  P(hot, f.record && f.units >= 60 && f.day >= 4, '爱凑热闹的老周头', `今天${f.spot}那家摊子人是真多`, '那个摊今天火了，我数了一下，队伍拐了个弯');
  P(hot, f.regulars >= 30, n2 || '老主顾', '吃了半个月了，老板都认识我了', '这家我天天去，稳', '老板现在看见我就开始装袋，我还没开口呢');
  // —— 闲话（没大事的日子至少有两句可看）——
  P(hot, f.firstDay, '群主', `${f.spot}新来了个卖${f.cat}的，哪位勇士先去试毒`, `欢迎新摊主。本群规矩：好吃我们夸，烧心我们骂`);
  P(mild, f.weather === 'storm' || f.weather === 'rain', '住得近的小赵', '这天气居然还出摊，敬业', '下雨天有口热的，感动', '下这么大还摆，这老板是真缺钱还是真热爱');
  P(mild, f.weather === 'hot', '怕热的胖虎', `这么热的天吃${f.cat}，我先流汗为敬`, '三十八度，老板站在锅边上，我看着都中暑');
  P(mild, f.weekend, '周末不想做饭的', '周末了，谁家摊还开着？报一下', `周末${f.spot}那边没什么人吧`);
  P(mild, f.profit < 0, '路过的大爷', '那摊子今天没什么人啊', '看着怪冷清的', '新来的那个小老板，今天坐在三轮车上数了半天手指头');
  P(mild, f.topSeg && f.units >= 20 && rng.chance(0.4), '观察家老秦', `我看去那家买${f.cat}的，多半是${f.topSeg}`, `那家${f.cat}，${f.topSeg}吃得多`);
  P(mild, f.units >= 20 && f.sat != null && f.sat >= 0.5 && f.sat < 0.7 && rng.chance(0.45), '中庸的老何', `那家${f.cat}，不难吃，也说不上多好吃`, `${f.cat}还行吧，${f.price} 块，值个 ${f.price} 块`, `那家${f.cat}，属于吃完不会发朋友圈、但也不会骂街的水平`, `及格。${f.cat}嘛，能及格的也不多`);
  P(mild, f.ingredients === '良心料' && f.units >= 15, '懂行的梅姨', '那家用的油我看了，是好油', '他家料是真材实料，我在后面看他拆的包装');
  P(mild, f.ingredients === '省钱料' && f.units >= 15, '懂行的梅姨', '他家那个桶装油，我认得，便宜货', '便宜是便宜，你们看看他用的什么料');
  P(mild, f.rivalName && !f.rivalPromo && rng.chance(0.35), '两边都吃的老好人', `${f.rivalName}和新来的，我都吃，谁也不得罪`, `新摊和${f.rivalName}挨着，有好戏看了`);
  P(mild, true, rng.pick(['只关心吃啥的', '潜水三年的', '刚加群的', '群里最饿的']), '今天吃啥好呢', '明天吃啥，现在就开始愁', `有没有人拼单${f.cat}`, '（发了一张自己做的饭的照片，没人回）', '谁知道哪儿修电动车', '@全体 谁的电动车挡着三单元门了', `说起来，${f.spot}那个新老板，天天几点收摊啊`);
  const msgs = rng.shuffle(hot).slice(0, 3);
  for (const m of rng.shuffle(mild)) { if (msgs.length >= (hot.length ? 3 : 2) + (hot.length >= 3 ? 1 : 0)) break; if (!msgs.some((x) => x.who === m.who)) msgs.push(m); }
  return { msgs: msgs.slice(0, 4) };
}
