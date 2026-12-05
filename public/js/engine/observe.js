// "镜头转一圈"：玩家花一次观察机会，看某个点位某个时段的街景。
// 看到的是带噪声的真实世界（人群构成、对手、线索），不是系统直接给的推荐。
// 线索读的是 world.truths —— 开局就定死的事实；但"公告上的工期"不等于"实际工期"。
import { rngFor } from './rng.js';
import { SEG_IDS, SEGMENTS, SLOT_IDS, SLOTS, CATEGORIES, ENTITY_TYPES, WEEKDAY_NAMES, slotIndex, isWeekend } from './data.js';

export const OBSERVE_BUDGET = 6;

function crowdWord(n) {
  if (n <= 0) return '没人';
  if (n < 60) return '零零星星';
  if (n < 200) return '三三两两';
  if (n < 500) return '人来人往';
  if (n < 1200) return '熙熙攘攘';
  return '人山人海';
}

// 一次观察的结果（确定性：同一种子、同一点位时段，看到的一样）
export function lookAt(state, spotId, slotId) {
  const spot = state.world.spots[spotId];
  const si = slotIndex(slotId);
  const rng = rngFor(state.seed, 'look', spotId, slotId);
  const closed = spot.closedSlots.includes(slotId);
  const crowd = []; let total = 0;
  for (const g of SEG_IDS) {
    const real = closed ? 0 : (spot.traffic[g][si] || 0);
    const seen = Math.round(real * (1 + rng.range(-0.18, 0.18)) / 10) * 10; // 目测误差 ±18%
    if (seen > 0) crowd.push({ seg: g, n: seen, eating: Math.round(seen * SEGMENTS[g].appetite[si] / 5) * 5 });
    total += seen;
  }
  crowd.sort((a, b) => b.n - a.n);
  const rivals = state.world.rivals.filter((r) => r.alive && r.spotId === spotId).map((r) => ({
    id: r.id, name: r.name, title: r.title, emoji: r.emoji, cat: r.cat, catName: CATEGORIES[r.cat].name, catEmoji: CATEGORIES[r.cat].emoji,
    price: r.price, open: r.slots.includes(slotId),
  }));
  return { spotId, slotId, closed, crowd, total, word: crowdWord(total), rivals, fee: spot.fee[si], clues: cluesFor(state, spotId, slotId, rng) };
}

// 线索：每个点位每个时段 2~3 个可点的"热点"
function cluesFor(state, spotId, slotId, rng) {
  const spot = state.world.spots[spotId];
  const t = state.world.truths;
  const si = slotIndex(slotId);
  const out = [];
  const add = (id, icon, title, text) => out.push({ id: spotId + ':' + id, icon, title, text });

  // 对手的摊子（在营业才看得到队伍）
  for (const r of state.world.rivals) {
    if (!r.alive || r.spotId !== spotId) continue;
    const C = CATEGORIES[r.cat];
    if (r.slots.includes(slotId)) {
      const q = { juanwang: '队伍不短，都是冲着便宜来的', chef: '人不多，但排队的没一个催的', wanghong: '一半人在排队，一半人在拍照', chain: '取餐叫号声就没停过', shuren: '没人排队——老主顾直接喊一声就拿走了', kuozhang: '摊主在打电话谈"融资"，客人自己找零' }[r.type];
      add('rival_' + r.id, r.emoji, `${r.name}的${C.name}摊`, `招牌写着"${C.name} ${r.price} 元"。${q}。${r.intro}`);
    } else {
      add('rival_' + r.id, '🛺', '一辆锁着的三轮车', `车上喷着"${C.name}"。这个点不出摊，看样子做的是${r.slots.map((s) => SLOTS[slotIndex(s)].name).join('、')}。`);
    }
  }
  // 摊位费 & 管理
  if (spot.closedSlots.includes(slotId)) {
    add('closed', '🚧', '空荡荡的停车场', '这地方白天是停车场，傍晚才清场摆摊。现在来只能喂蚊子。');
  } else {
    add('fee', '🧾', '电线杆上的收费通知', `"本时段摊位管理费 ${spot.fee[si]} 元"。旁边手写了一行："小本生意，概不赊账——刘姐"。`);
  }
  // 巡查线索
  if (spot.patrolDays.length) {
    const days = spot.patrolDays.map((d) => WEEKDAY_NAMES[d]).join('、');
    if (slotId === 'morning' || slotId === 'noon') add('patrol', '👀', '卖菜阿姨的忠告', `"新来的？记住啊，${days}早上别把车停路牙子外面。别问我怎么知道的。"`);
  } else if (slotId === 'noon' && spot.chengguan < 0.1) {
    add('patrol', '😌', '树荫下打盹的保安', '"这儿？没人管。只要别堵门。"');
  }
  // 点位专属真相
  if (spotId === 'site' && t.site) {
    if (slotId === 'noon' || slotId === 'morning') {
      add('site_board', '📋', '工程公示牌', t.site.plannedEnd > 28 ? '"计划工期：还有一年多"。塔吊下面钢筋堆得像小山，才刚出地面。' : `"主体结构计划于开工后第 ${t.site.plannedEnd} 天封顶"——按这块牌子，大概是你开张后第 ${t.site.plannedEnd} 天。不过，工地的计划嘛……`);
    } else {
      add('site_dorm', '🛏️', '工棚里的灯光', '晚上工棚亮着一排灯，有人在水池边洗安全帽。门口没有一家卖热乎饭的。');
    }
  }
  if (spotId === 'school' && t.school) {
    if (slotId === 'evening' || slotId === 'noon') add('school_board', '📅', '校门口的电子屏', `滚动播放："……月考安排另行通知……周末及考试期间校门口禁止聚集……"。看来这里的客流跟着课表走。`);
    else add('school_gate', '🔔', '门卫大爷', '"上课时间你在这儿卖给谁？卖给我啊？"');
  }
  if (spotId === 'office') {
    if (slotId === 'noon') add('office_lift', '🛗', '电梯口的人潮', '十二点整，电梯门一开涌出来一群人，一半直奔便利店，一半低头看外卖。十二点四十，人就没了。');
    else add('office_week', '🗓️', '大堂的值班表', '周六周日只有保安和加班的倒霉蛋。这栋楼周末基本是空的。');
  }
  if (spotId === 'metro') {
    if (slotId === 'morning' || slotId === 'evening') add('metro_flow', '⏱️', '掐表数人', '一分钟过去四十多个人——没有一个抬头。走得最慢的那个是在看手机导航。');
    else add('metro_shop', '🏪', '出口的便利店', '饭团、包子、关东煮、咖啡，24 小时。你的对手不止是摆摊的。');
  }
  if (spotId === 'resid') {
    if (slotId === 'evening') add('resid_dance', '💃', '广场舞方阵', '音响一开，三十来号阿姨整整齐齐。领舞的那位边跳边指挥，气场两米八。');
    else add('resid_board', '📌', '小区公告栏', '"业主群二维码""团购接龙""谁家的狗没拴"。这个小区的消息，传得比电梯快。');
  }
  if (spotId === 'nightmkt' && !spot.closedSlots.includes(slotId)) {
    add('nm_rent', '💸', '隔壁摊主的牢骚', `"${slotId === 'night' ? '夜宵档' : '晚市'}摊位费 ${spot.fee[si]}，下雨不退。我上周淋了三天，白给刘姐打工。"`);
  }
  // 合作点
  spot.entities.forEach((e, i) => {
    const E = ENTITY_TYPES[e];
    if ((i + si) % 2 === 0 || E.slot === slotId) add('ent_' + e, E.emoji, E.name, `大约 ${Math.round(E.pool / 10) * 10} 号人，${SLOTS[slotIndex(E.slot)].name}最热闹。他们惦记的是：${E.like.join('、')}。——也许以后能谈点合作。`);
  });
  // 招租 & 加盟广告
  if (slotId === 'noon' || slotId === 'evening') add('rent', '🏠', '卷帘门上的招租', `"旺铺转让，日租约 ${spot.shopRent} 元，押金装修另算（约 ${Math.round(spot.shopUpfront / 1000)} 千起）"。玻璃上还留着上一家的"开业大吉"。`);
  if (rng.chance(0.5)) add('franchise_ad', '📣', '电线杆小广告', `"${t.franchise.brand}诚招加盟！${t.franchise.fee} 元开店，总部扶持，躺着回本！"下面的电话被人用马克笔划了一道。`);
  // 外部选项强度
  const o = spot.outside[si];
  if (o < 1.0) add('out', '🍽️', '附近的吃饭选择', '方圆三百米没几家吃的。这个点肚子饿的人，没什么可挑。');
  else if (o > 1.8) add('out', '🍽️', '附近的吃饭选择', '食堂、便利店、外卖柜、回家吃……这个点，人们的选择多得很。想从他们嘴里抢一口，得有个理由。');
  return rng.shuffle(out).slice(0, 4);
}

// 花一次观察机会。返回 view；若已看过则不扣次数。
export function observe(state, spotId, slotId) {
  const key = spotId + ':' + slotId;
  const ob = state.observe;
  ob.seen = ob.seen || {};
  if (!ob.seen[key]) {
    if (ob.left <= 0) return null;
    ob.left -= 1; ob.seen[key] = true;
  }
  return lookAt(state, spotId, slotId);
}

export function noteClue(state, clue) {
  const ob = state.observe;
  if (ob.notes.some((n) => n.id === clue.id)) return false;
  ob.notes.push({ id: clue.id, icon: clue.icon, title: clue.title, text: clue.text, day: state.day });
  return true;
}

// 把已看过的视图汇总成"我的笔记"：每个点位每个时段的人群估计
export function observedSummary(state) {
  const out = [];
  const seen = state.observe.seen || {};
  for (const key of Object.keys(seen)) {
    const [spotId, slotId] = key.split(':');
    if (!state.world.spots[spotId]) continue;
    out.push(lookAt(state, spotId, slotId));
  }
  return out;
}

// 每天给 1 次"溜达"机会（开局之后），用来踩点搬迁
export function dailyLook(state) {
  const ob = state.observe;
  if (ob.lookDay !== state.day) { ob.lookDay = state.day; ob.left = Math.max(ob.left, 1); }
}

export { isWeekend, SLOT_IDS };
