// 静态数据表：客群、时段、品类、食材档次、点位原型、升级。
// 数值为游戏化估算（见 docs/ECONOMY.md 与 docs/RESEARCH.md 的可信度说明），不是统计数据。

export const DAYS_TOTAL = 28;
export const START_CASH = 10000;

export const SLOTS = [
  { id: 'morning', name: '早市', time: '6:00–9:00', ticks: 18, icon: '🌅' },
  { id: 'noon', name: '午市', time: '11:00–13:30', ticks: 15, icon: '☀️' },
  { id: 'evening', name: '晚市', time: '17:00–20:00', ticks: 18, icon: '🌇' },
  { id: 'night', name: '夜宵', time: '21:00–24:00', ticks: 18, icon: '🌙' },
];
export const SLOT_IDS = SLOTS.map((s) => s.id);
export const slotIndex = (id) => SLOT_IDS.indexOf(id);

// 新摊在一个地方的起始知名度，以及头几天的"新摊尝鲜"效应
export const START_AWARE = 0.4;
export const OPENING = { boost: 0.35, life: 5 };
// 老板自己也要吃饭交房租：每天都扣，出不出摊都一样。很多小店"赚钱"只是因为没给自己算工资
export const LIVING_COST = 90;

// 客群：效用与满意度的权重
export const SEGMENTS = {
  worker: {
    id: 'worker', name: '工友', emoji: '👷', color: '#f5a623',
    budgetAdj: 0.95, pW: 1.35, repW: 0.35, portW: 0.55, tol: 8,
    visit: 0.62, conv: 0.104, wom: 0.5, alpha: 0.16, novelty: 0.1,
    qSat: 0.35, valueSat: 0.5, portSat: 0.12,
    appetite: [0.55, 0.8, 0.6, 0.2],
    desc: '要实惠、要量大、要吃饱。认准了天天来，一个带一班组。',
  },
  office: {
    id: 'office', name: '白领', emoji: '👩‍💼', color: '#4a90e2',
    budgetAdj: 1.25, pW: 0.75, repW: 0.85, portW: 0.05, tol: 4.5,
    visit: 0.45, conv: 0.072, wom: 0.8, alpha: 0.18, novelty: 0.5,
    qSat: 0.6, valueSat: 0.25, portSat: 0.02,
    appetite: [0.35, 0.55, 0.2, 0.1],
    desc: '午休只有一小时。愿意多花钱，但不愿意多等，更不愿意拉肚子。',
  },
  neighbor: {
    id: 'neighbor', name: '街坊', emoji: '👵', color: '#d0021b',
    budgetAdj: 0.9, pW: 1.5, repW: 0.9, portW: 0.25, tol: 12,
    visit: 0.55, conv: 0.104, wom: 1.0, alpha: 0.22, novelty: 0.15,
    qSat: 0.55, valueSat: 0.55, portSat: 0.06,
    appetite: [0.32, 0.15, 0.3, 0.08],
    desc: '一毛钱都要算。但吃好了会在业主群里替你喊三天，吃坏了喊三十天。',
  },
  student: {
    id: 'student', name: '学生', emoji: '🎒', color: '#7ed321',
    budgetAdj: 0.9, pW: 1.3, repW: 0.6, portW: 0.3, tol: 10,
    visit: 0.45, conv: 0.064, wom: 0.8, alpha: 0.18, novelty: 0.9,
    qSat: 0.4, valueSat: 0.5, portSat: 0.08,
    appetite: [0.4, 0.45, 0.5, 0.12],
    desc: '生活费有限，好奇心无限。什么新鲜都想试，试完发班级群。',
  },
  commuter: {
    id: 'commuter', name: '赶路人', emoji: '🏃', color: '#9b9b9b',
    budgetAdj: 1.0, pW: 1.0, repW: 0.25, portW: 0.0, tol: 2.5,
    visit: 0.3, conv: 0.024, wom: 0.1, alpha: 0.05, novelty: 0.2,
    qSat: 0.3, valueSat: 0.3, portSat: 0.02,
    appetite: [0.2, 0.1, 0.13, 0.06],
    desc: '人很多，脚很快。排队超过三个人就当你不存在，吃完也记不住你是谁。',
  },
  night: {
    id: 'night', name: '夜猫子', emoji: '🦉', color: '#9013fe',
    budgetAdj: 1.1, pW: 0.7, repW: 0.7, portW: 0.2, tol: 15,
    visit: 0.22, conv: 0.048, wom: 0.5, alpha: 0.13, novelty: 0.5,
    qSat: 0.5, valueSat: 0.2, portSat: 0.05,
    appetite: [0.02, 0.05, 0.2, 0.45],
    desc: '不差钱，不赶时间，图个气氛。下雨就不出门。',
  },
};
export const SEG_IDS = Object.keys(SEGMENTS);

// 食材档次
export const TIERS = {
  cheap: { id: 'cheap', name: '省钱料', tag: '冻品+大桶油', costMult: 0.72, quality: 40, heartburn: 0.07 },
  std: { id: 'std', name: '标准料', tag: '中规中矩', costMult: 1.0, quality: 60, heartburn: 0.015 },
  good: { id: 'good', name: '良心料', tag: '吃了不烧心', costMult: 1.32, quality: 84, heartburn: 0 },
};
export const PORTIONS = {
  small: { id: 'small', name: '小份', v: -1, costMult: 0.86 },
  std: { id: 'std', name: '标准', v: 0, costMult: 1.0 },
  big: { id: 'big', name: '加量', v: 1, costMult: 1.16 },
};

// 品类。一"份"= 一位顾客的一单。
// serveRate: 一个人每小时能出多少份；spoil: 当天卖不完的报废比例；salvage: 报废品每份残值（处理价）
// overnightPenalty: 隔夜货对品质的扣分；setup: 设备投入（资产，转让按 50% 折价）
export const CATEGORIES = {
  baozi: {
    id: 'baozi', name: '包子', emoji: '🥟', unit: '份(包子+豆浆)', refPrice: 7, baseCost: 2.6,
    serveRate: 150, style: 'batch', spoil: 1.0, salvage: 0.6, overnightPenalty: 0, setup: 800,
    slotFit: [1.0, 0.3, 0.35, 0.1],
    segFit: { worker: 1.0, office: 0.95, neighbor: 1.1, student: 1.0, commuter: 1.35, night: 0.3 },
    weather: { rain: 1.0, hot: 0.92, cold: 1.12 }, effort: 1,
    blurb: '拿了就走，出餐飞快。但蒸多了就是喂猪——当天卖不完全部报废。',
  },
  jianbing: {
    id: 'jianbing', name: '煎饼果子', emoji: '🫓', unit: '套', refPrice: 8, baseCost: 2.8,
    serveRate: 54, style: 'order', spoil: 0.15, salvage: 0, overnightPenalty: 0, setup: 1200,
    slotFit: [1.0, 0.4, 0.6, 0.55],
    segFit: { worker: 0.8, office: 1.1, neighbor: 0.85, student: 1.15, commuter: 1.0, night: 0.8 },
    weather: { rain: 1.0, hot: 0.95, cold: 1.08 }, effort: 1,
    blurb: '现摊现卖，面糊鸡蛋放得住，几乎不浪费。但一个一个摊，人一多就排长队。',
  },
  zhujiao: {
    id: 'zhujiao', name: '猪脚饭', emoji: '🍖', unit: '份', refPrice: 18, baseCost: 9.7,
    serveRate: 90, style: 'batch', spoil: 0.45, salvage: 1.5, overnightPenalty: 12, setup: 2500,
    slotFit: [0.05, 1.0, 0.8, 0.35],
    segFit: { worker: 1.2, office: 1.0, neighbor: 0.7, student: 0.7, commuter: 0.5, night: 0.8 },
    weather: { rain: 1.0, hot: 0.9, cold: 1.1 }, effort: 1,
    blurb: '客单价高，打饭快。食材贵，卤多了隔夜回锅，味道就打折。',
  },
  milktea: {
    id: 'milktea', name: '奶茶', emoji: '🧋', unit: '杯', refPrice: 10, baseCost: 3.1,
    serveRate: 60, style: 'order', spoil: 0.1, salvage: 0, overnightPenalty: 0, setup: 3000,
    slotFit: [0.2, 0.7, 0.9, 0.6],
    segFit: { worker: 0.3, office: 1.2, neighbor: 0.4, student: 1.3, commuter: 0.6, night: 0.8 },
    weather: { rain: 0.9, hot: 1.3, cold: 0.78 }, effort: 1,
    blurb: '毛利最高，原料放得住。看天吃饭，客群挑剔，而且隔壁很可能有连锁。',
  },
  bbq: {
    id: 'bbq', name: '烧烤', emoji: '🍢', unit: '单', refPrice: 34, baseCost: 18.0,
    serveRate: 20, style: 'order', spoil: 0.3, salvage: 0, overnightPenalty: 6, setup: 3500,
    slotFit: [0.0, 0.05, 0.5, 1.0],
    segFit: { worker: 0.9, office: 0.75, neighbor: 0.6, student: 0.8, commuter: 0.4, night: 1.3 },
    weather: { rain: 0.75, hot: 1.1, cold: 0.9 }, effort: 2,
    blurb: '一单顶别人六单。烤得慢，下午要穿串（占一个时段的精力），下雨直接歇菜。',
  },
  hefan: {
    id: 'hefan', name: '盒饭', emoji: '🍱', unit: '份', refPrice: 13, baseCost: 6.1,
    serveRate: 160, style: 'batch', spoil: 1.0, salvage: 1.5, overnightPenalty: 0, setup: 1500,
    slotFit: [0.02, 1.0, 0.7, 0.15],
    segFit: { worker: 1.4, office: 0.6, neighbor: 0.6, student: 0.8, commuter: 0.4, night: 0.4 },
    weather: { rain: 1.0, hot: 0.95, cold: 1.05 }, effort: 1,
    blurb: '两荤一素一勺搞定，走量之王。毛利薄，剩了全倒，命根子拴在工地上。',
  },
};
export const CAT_IDS = Object.keys(CATEGORIES);

// 点位原型。traffic[seg] = [早,午,晚,夜] 路过人数（工作日基准）
// outside: 外部选项吸引力（便利店、食堂、回家吃、其他小摊），越大越难抢
// fee: 每时段摊位费；shopRent: 开小店的日租；weekend: 周末客群倍率
export const SPOT_TYPES = {
  metro: {
    id: 'metro', name: '地铁口', emoji: '🚇', dir: '',
    look: '人潮像开闸放水，早晚各一波。',
    traffic: {
      commuter: [2600, 700, 2300, 500], office: [350, 200, 300, 60], student: [150, 60, 150, 30],
      neighbor: [80, 60, 100, 20], worker: [60, 20, 60, 10], night: [0, 0, 60, 200],
    },
    fee: [70, 40, 70, 40], outside: [1.0, 1.4, 1.4, 1.1], shopRent: 460, shopUpfront: 26000,
    weekend: { commuter: 0.45, office: 0.3, student: 0.9, neighbor: 1.1, worker: 0.9, night: 1.3 },
    chengguan: 0.2,
    entities: ['courier', 'bikehub', 'internetbar'],
  },
  office: {
    id: 'office', name: '写字楼下', emoji: '🏢', dir: '',
    look: '玻璃幕墙，工牌晃眼。中午十二点电梯口像春运。',
    traffic: {
      office: [650, 950, 380, 80], commuter: [500, 250, 450, 80], worker: [30, 40, 30, 0],
      student: [20, 30, 30, 10], neighbor: [40, 40, 50, 10], night: [0, 0, 40, 90],
    },
    fee: [50, 70, 40, 20], outside: [0.75, 1.6, 1.15, 0.75], shopRent: 400, shopUpfront: 24000,
    weekend: { office: 0.12, commuter: 0.4, student: 1.0, neighbor: 1.0, worker: 1.0, night: 1.0 },
    chengguan: 0.14,
    entities: ['gym', 'frontdesk', 'cowork'],
  },
  site: {
    id: 'site', name: '工地门口', emoji: '🏗️', dir: '',
    look: '塔吊转个不停，围挡上刷着"大干一百天"。',
    traffic: {
      worker: [260, 320, 280, 60], commuter: [80, 60, 80, 20], neighbor: [40, 30, 50, 10],
      office: [10, 15, 10, 0], student: [10, 10, 15, 5], night: [0, 0, 15, 30],
    },
    fee: [20, 25, 20, 10], outside: [0.15, 1.15, 0.85, 0.45], shopRent: 160, shopUpfront: 12000,
    weekend: { worker: 0.85, commuter: 0.6, neighbor: 1.1, office: 1, student: 1, night: 1 },
    chengguan: 0.05,
    entities: ['projectdept', 'dorm', 'hardware'],
  },
  resid: {
    id: 'resid', name: '小区门口', emoji: '🏘️', dir: '',
    look: '遛狗的、接娃的、取快递的。人不多，但天天是这些人。',
    traffic: {
      neighbor: [520, 220, 600, 120], student: [120, 40, 160, 30], office: [150, 30, 160, 40],
      commuter: [200, 60, 180, 30], worker: [30, 20, 40, 10], night: [0, 0, 50, 110],
    },
    fee: [30, 20, 35, 20], outside: [0.95, 1.55, 1.45, 0.95], shopRent: 230, shopUpfront: 16000,
    weekend: { neighbor: 1.25, student: 1.3, office: 0.9, commuter: 0.5, worker: 1, night: 1.3 },
    chengguan: 0.08,
    entities: ['squaredance', 'drivingschool', 'mahjong', 'courier'],
  },
  school: {
    id: 'school', name: '学校旁', emoji: '🏫', dir: '',
    look: '放学铃一响，校服的海洋。上课时间鬼都没有。',
    traffic: {
      student: [700, 600, 900, 150], neighbor: [120, 60, 150, 30], commuter: [100, 60, 100, 20],
      office: [40, 40, 40, 10], worker: [10, 10, 10, 0], night: [0, 0, 20, 40],
    },
    fee: [40, 40, 50, 15], outside: [0.75, 1.65, 1.05, 0.85], shopRent: 270, shopUpfront: 18000,
    weekend: { student: 0.25, neighbor: 1.1, commuter: 0.7, office: 0.5, worker: 1, night: 1.2 },
    chengguan: 0.12,
    entities: ['club', 'internetbar', 'cramschool'],
  },
  nightmkt: {
    id: 'nightmkt', name: '夜市', emoji: '🏮', dir: '',
    look: '白天是停车场，晚上是江湖。烟火、彩灯、音响对轰。',
    traffic: {
      night: [0, 0, 350, 900], student: [0, 0, 200, 250], office: [0, 0, 250, 200],
      neighbor: [0, 0, 200, 150], worker: [0, 0, 120, 150], commuter: [0, 0, 150, 80],
    },
    fee: [0, 0, 70, 150], outside: [9.0, 9.0, 1.85, 1.95], shopRent: 360, shopUpfront: 22000,
    weekend: { night: 1.45, student: 1.5, office: 1.3, neighbor: 1.3, worker: 1.1, commuter: 0.8 },
    chengguan: 0.03, closedSlots: ['morning', 'noon'],
    entities: ['internetbar', 'ktv', 'driverhub'],
  },
};
export const SPOT_TYPE_IDS = Object.keys(SPOT_TYPES);

// 商圈里的"合作点"——联名、团餐、地推的对象。是否存在由世界种子决定。
export const ENTITY_TYPES = {
  gym: { id: 'gym', name: '健身房', emoji: '🏋️', seg: 'office', pool: 120, slot: 'evening', like: ['高蛋白', '低脂', '轻食', '鸡胸'] },
  frontdesk: { id: 'frontdesk', name: '写字楼物业前台', emoji: '🛎️', seg: 'office', pool: 200, slot: 'noon', like: ['团餐', '会议', '加班'] },
  cowork: { id: 'cowork', name: '联合办公空间', emoji: '💻', seg: 'office', pool: 90, slot: 'noon', like: ['咖啡', '下午茶', '加班'] },
  projectdept: { id: 'projectdept', name: '工地项目部', emoji: '📋', seg: 'worker', pool: 150, slot: 'noon', like: ['团餐', '盒饭', '量大'] },
  dorm: { id: 'dorm', name: '工人宿舍', emoji: '🛏️', seg: 'worker', pool: 100, slot: 'evening', like: ['夜宵', '啤酒', '量大'] },
  hardware: { id: 'hardware', name: '五金劳保店', emoji: '🔧', seg: 'worker', pool: 40, slot: 'morning', like: ['早餐'] },
  squaredance: { id: 'squaredance', name: '广场舞队', emoji: '💃', seg: 'neighbor', pool: 60, slot: 'evening', like: ['团购', '养生', '清淡'] },
  drivingschool: { id: 'drivingschool', name: '驾校', emoji: '🚗', seg: 'student', pool: 70, slot: 'noon', like: ['盒饭', '快'] },
  mahjong: { id: 'mahjong', name: '棋牌室', emoji: '🀄', seg: 'neighbor', pool: 50, slot: 'night', like: ['夜宵', '送餐'] },
  courier: { id: 'courier', name: '快递驿站', emoji: '📦', seg: 'worker', pool: 45, slot: 'noon', like: ['快', '量大', '团餐'] },
  bikehub: { id: 'bikehub', name: '网约车司机休息点', emoji: '🚕', seg: 'worker', pool: 60, slot: 'night', like: ['夜宵', '快'] },
  internetbar: { id: 'internetbar', name: '网吧', emoji: '🖥️', seg: 'student', pool: 80, slot: 'night', like: ['夜宵', '送餐', '奶茶'] },
  club: { id: 'club', name: '学生社团', emoji: '🎸', seg: 'student', pool: 110, slot: 'evening', like: ['联名', '打卡', '新品'] },
  cramschool: { id: 'cramschool', name: '培训班', emoji: '📚', seg: 'student', pool: 90, slot: 'evening', like: ['快', '晚餐'] },
  ktv: { id: 'ktv', name: 'KTV', emoji: '🎤', seg: 'night', pool: 100, slot: 'night', like: ['夜宵', '送餐', '烧烤'] },
  driverhub: { id: 'driverhub', name: '代驾驿站', emoji: '🛵', seg: 'night', pool: 50, slot: 'night', like: ['夜宵', '快'] },
};

export const WEATHERS = {
  sunny: { id: 'sunny', name: '晴', icon: '☀️', traffic: 1.0, kind: null },
  cloudy: { id: 'cloudy', name: '多云', icon: '⛅', traffic: 1.0, kind: null },
  rain: { id: 'rain', name: '小雨', icon: '🌧️', traffic: 0.68, kind: 'rain' },
  storm: { id: 'storm', name: '暴雨', icon: '⛈️', traffic: 0.36, kind: 'rain' },
  hot: { id: 'hot', name: '高温', icon: '🥵', traffic: 0.93, kind: 'hot' },
  cold: { id: 'cold', name: '降温', icon: '🥶', traffic: 0.95, kind: 'cold' },
};

// 升级（资产）。resale: 转让折价率
export const UPGRADES = {
  sign: { id: 'sign', name: '灯箱招牌', emoji: '💡', cost: 600, desc: '路人更容易注意到你（知名度涨得更快）。', resale: 0.3 },
  canopy: { id: 'canopy', name: '遮雨棚', emoji: '⛱️', cost: 500, desc: '雨天客流损失减半。', resale: 0.4 },
  cooler: { id: 'cooler', name: '保温箱+小冰柜', emoji: '🧊', cost: 900, desc: '剩货报废比例减半，隔夜掉味减半。', resale: 0.5 },
  stove: { id: 'stove', name: '双灶/大蒸笼', emoji: '🔥', cost: 1500, desc: '出餐速度 +35%。', resale: 0.5 },
  seats: { id: 'seats', name: '折叠桌凳', emoji: '🪑', cost: 400, desc: '顾客更愿意等（等待容忍 +30%）。', resale: 0.3 },
  speaker: { id: 'speaker', name: '收款播报音箱', emoji: '🔊', cost: 120, desc: '"微信收款——六元"。防逃单、防贴码。', resale: 0.3 },
};
export const HELPER_WAGE = 160;

export const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const weekdayOf = (day) => (day - 1) % 7; // 第 1 天是周一
export const isWeekend = (day) => weekdayOf(day) >= 5;
