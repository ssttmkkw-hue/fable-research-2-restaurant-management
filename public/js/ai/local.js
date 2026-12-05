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
  out.units = num(/(\d+)\s*(?:份|单|个|套|杯|人份)/, t);
  out.days = num(/(\d+)\s*天/, t);
  out.mult = num(/(\d+)\s*倍/, t);
  const zhe = num(/(\d+(?:\.\d+)?)\s*折/, t);
  if (zhe != null) out.pct = Math.round((1 - (zhe > 10 ? zhe / 100 : zhe / 10)) * 100);
  const pc = num(/(\d+)\s*(?:%|％|个点)/, t);
  if (pc != null) out.pct = out.pct ?? pc;
  if (/半价/.test(t)) out.pct = 50;
  if (/第二[份杯个件]半价/.test(t)) out.pct = 25;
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
  if (/外卖|配送|送餐|送上门|跑腿|上平台|美团|饿了么/.test(t)) parts.push({ prim: 'delivery', params: { mode: /自己送|帮手送|我送|亲自/.test(t) ? 'self' : 'platform' } });
  if (/储值|充值|会员卡|办卡|预存|充\d+送/.test(t)) parts.push({ prim: 'membership', params: { amount: n.price || 50, bonusPct: n.pct || 10 } });
  if (/收摊前|关门前|清货|尾货|晚上打折|卖不完.*(折|便宜)|临期/.test(t)) parts.push({ prim: 'clearance', params: { pct: n.pct || 40 } });
  else if (/打折|折扣|优惠|特价|便宜|减价|半价|学生价|工友价|街坊价|第二[份杯]|满减|立减|\d折/.test(t)) parts.push({ prim: 'discount', params: { segs: segs.length ? segs : 'all', slots: slots.length ? slots : null, pct: n.pct || 10, days: n.days || (/(长期|永久|一直)/.test(t) ? null : 5) } });
  if (/免费(续|加|送)|续饭|续杯|加饭|加面|加量|管饱|送(小菜|豆浆|汤|饮料|卤蛋|水|咸菜|小食)|不限量/.test(t)) {
    const what = (t.match(/(续饭|续杯|加饭|加面|小菜|豆浆|例汤|汤|饮料|卤蛋|咸菜|矿泉水|水)/) || [])[1];
    parts.push({ prim: 'free_addon', params: { segs: segs.length ? segs : 'all', level: /不限量|管饱|随便/.test(t) ? 3 : /多|大/.test(t) ? 2 : 1, what: what ? `免费${what.replace(/^续|^加/, (m) => m)}` : '' } });
  }
  if (/套餐|加购|搭配|组合|加\d+(块|元)|豪华版|升级版|加个?(蛋|肉|肠|料)/.test(t) && !parts.some((p) => p.prim === 'partnership')) parts.push({ prim: 'bundle', params: { what: (t.match(/加个?(蛋|肉|肠|饮料|汤|小菜|料)/) || [])[1] || '', addPrice: n.price && n.price <= 12 ? n.price : null, days: n.days } });
  if (/接龙|预订|预约|订餐群|微信群|取号|叫号|排号|拉群/.test(t)) parts.push({ prim: 'preorder_group', params: { seg: segs[0] || 'office' } });
  if (/包赔|赔\d+倍|假一赔|不好吃(退|不要)钱|无效退款|烧心.*赔|承诺/.test(t)) parts.push({ prim: 'guarantee', params: { payoutMult: n.mult || 3 } });
  else if (/公示|透明|明厨|亮灶|进货单|直播后厨|看得见|溯源/.test(t)) parts.push({ prim: 'quality_show', params: {} });
  if (/传单|地推|发单|横幅|喇叭|抖音|短视频|小红书|投流|推广|宣传|试吃|朋友圈|打广告|拍视频/.test(t)) {
    const ch = /试吃/.test(t) ? 'tasting' : /抖音|短视频|小红书|投流|拍视频/.test(t) ? 'video' : /横幅|喇叭/.test(t) ? 'banner' : 'flyer';
    parts.push({ prim: 'marketing', params: { channel: ch, budget: n.price && n.price >= 50 ? n.price : 200, segs: segs.length ? segs : 'all' } });
  }
  if (/新品|新口味|限定|联名款|特色|招牌|秘制|改良|出个|推出|研发|高蛋白|低脂|轻食|减脂|养生|儿童|加辣|爆辣|芝士|榴莲/.test(t) && !parts.some((p) => p.prim === 'bundle')) {
    const name = (t.match(/[“"「『《]([^”"」』》]{2,12})[”"」』》]/) || [])[1] || (t.match(/(高蛋白|低脂|轻食|减脂|养生|儿童|爆辣|芝士|榴莲)[一-龥]{0,6}/) || [])[0] || '特色新品';
    const wantSegs = segs.length ? segs : /高蛋白|低脂|轻食|减脂/.test(t) ? ['office'] : /儿童/.test(t) ? ['neighbor'] : /爆辣|芝士|榴莲/.test(t) ? ['student'] : 'all';
    const sensible = /高蛋白|低脂|轻食|减脂|养生|儿童|秘制|招牌|改良/.test(t) ? 0.7 : 0.5;
    parts.push({ prim: 'new_product', params: { name: name.slice(0, 12), complexity: /复杂|现做|手工/.test(t) ? 3 : 2, segs: wantSegs }, fit: sensible });
  }
  if (/座位|板凳|桌椅|热水|雨伞|充电|手套|口罩|围裙|纸巾|遮阳|风扇|暖|wifi|WiFi|歇脚|休息/.test(t)) {
    const what = (t.match(/(座位|板凳|桌椅|热水|雨伞|充电|手套|口罩|纸巾|遮阳|风扇|歇脚)/) || [])[1] || '服务升级';
    parts.push({ prim: 'service', params: { what: `提供${what}`, segs: segs.length ? segs : 'all', dailyCost: n.price && n.price <= 40 ? n.price : 8 } });
  }
  if (!parts.length) {
    if (/抽奖|集章|打卡|活动|比赛|表演|唱歌|直播|游戏|猜|挑战|节日|庆|周年/.test(t)) {
      parts.push({ prim: 'custom', params: { what: t.slice(0, 16), segs: segs.length ? segs : 'all', upfront: n.price && n.price >= 50 ? n.price : 150, daily: 0, days: n.days || 5 }, fit: 0.45 });
    } else {
      return { clarify: '（本地模拟没完全听懂）能再具体点吗？比如"给工友免费加饭""和驾校搞联名套餐""收摊前五折清货""充 50 送 10"。' };
    }
  }
  const title = parts.length > 1 ? '组合点子' : '';
  return { title, pitch: `本地模拟把你的话拆成了 ${parts.length} 个动作，成本与效果由规则引擎计算。`, parts: parts.slice(0, 3) };
}

// ---------- 场景里的自由回复 ----------
function bigrams(s) { const out = new Set(); const t = String(s).replace(/[\s，。！？、,.!?：:（）()"“”]/g, ''); for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2)); return out; }
function sim(a, b) { const A = bigrams(a), B = bigrams(b); if (!A.size || !B.size) return 0; let hit = 0; for (const x of A) if (B.has(x)) hit++; return hit / Math.sqrt(A.size * B.size); }

export function localSceneReply({ scene, text }) {
  const t = String(text || '').trim();
  const opts = (scene.options || []).filter((o) => !o.disabled);
  if (!opts.length) return { choose: null, reply: '……', tone: 'neutral' };
  const neg = /不行|不要|不用|不了|不接|不签|不干|不买|不给|算了|没空|做不了|拒绝|免了|别来|没钱|太贵|再说吧|考虑考虑|不赔|没门/.test(t);
  const pos = /^(行|好|可以|成|中|干|签|接|来|要|嗯)|没问题|同意|答应|成交|安排|说定|就这么|听你的|冲|好的|可以的|愿意/.test(t) && !neg;
  const rude = /滚|傻|蠢|骗子|去死|有病|神经|垃圾|闭嘴/.test(t);
  const warm = /谢谢|辛苦|麻烦您|不好意思|对不起|抱歉|请|您/.test(t);
  let best = null;
  opts.forEach((o, i) => {
    let s = sim(t, o.label + (o.hint || '')) * 3;
    if (pos && i === 0) s += 1;
    if (neg && i === opts.length - 1) s += 1;
    if (!best || s > best.s) best = { o, s };
  });
  const n = parseNumbers(t);
  const out = { choose: best.s >= 0.25 || pos || neg ? best.o.id : null, tone: rude ? 'rude' : warm ? 'warm' : 'neutral' };
  if (n.price) out.price = n.price;
  if (n.units) out.units = n.units;
  const name = scene.speaker && scene.speaker.name ? scene.speaker.name : '对方';
  if (rude) out.reply = '嘿，有话好好说。';
  else if (out.choose == null) out.reply = '啊？你这话我没太听明白。行还是不行，给个准话。';
  else if (warm) out.reply = '行，你这人说话中听。';
  else out.reply = '嗯，明白你的意思了。';
  out.understood = out.choose != null ? best.o.label : null;
  out.speaker = name;
  return out;
}

// ---------- 今日街谈巷议（群聊摘要）----------
export function localChatter({ facts }) {
  const f = facts; const msgs = [];
  const rng = rngFor(f.seed || 1, 'chatter', f.day);
  const P = (cond, who, ...texts) => { if (cond) msgs.push({ who, text: rng.pick(texts) }); };
  P(f.soldout >= 8, f.names[0] || '路人甲', `今天去晚了，${f.cat}又卖光了`, `${f.soldout} 个人没买到吧今天，老板能不能多做点`);
  P(f.balk >= 10, '打工人小刘', `楼下那家排队排到怀疑人生`, `看了一眼队伍，转身点了外卖`);
  P(f.hb >= 2, f.names[1] || '三单元老李', `有没有人吃了那家${f.cat}烧心的？我一个人这样吗`, '昨晚胃里烧得慌，不知道是不是那家的油');
  P(f.priceLost >= 12, '精打细算王', `${f.price} 块一份？我还是自己带饭吧`, `那家${f.cat}是好吃，就是 ${f.price} 有点下不去手`);
  P(f.sat >= 0.7 && f.units >= 30, f.names[0] || '吃货阿珍', `安利一下${f.spot}那家${f.cat}，吃了不烧心`, `今天那家${f.cat}可以的，明天还去`);
  P(f.sat != null && f.sat < 0.45 && f.units >= 20, '挑剔的阿伟', `那家${f.cat}也就那样吧`, '吃完没有任何记忆点');
  P(f.rivalPromo, '羊毛党小美', `${f.rivalName}那边搞活动！姐妹们冲`, `${f.rivalName}打折了，今天吃他家`);
  P(f.weather === 'storm' || f.weather === 'rain', '住得近的小赵', '这天气居然还出摊，敬业', '下雨天有口热的，感动');
  P(f.regulars >= 30, f.names[2] || '老主顾', `吃了半个月了，老板都认识我了`, '这家我天天去，稳');
  P(f.profit < 0, '路过的大爷', '那摊子今天没什么人啊', '看着怪冷清的');
  P(f.orderOk, f.names[0] || '订餐的', '今天订的那批准时到了，靠谱');
  P(f.orderFail, '订餐的', '说好的份数没给够，以后不找他了');
  if (!msgs.length) msgs.push({ who: '街坊', text: rng.pick([`${f.spot}那家${f.cat}，还行`, '今天吃啥好呢', '新来的那个摊，改天试试']) });
  return { msgs: rng.shuffle(msgs).slice(0, 4) };
}
