// 事件与连续小短剧。每个事件 = 情境 + 选择 + 真实代价 + 后续影响。
// "真相"（加盟是否骗局、货是否临期、工期…）在 world.truths 里开局即定，这里只读取。
import { rngFor, clamp } from './rng.js';
import { CATEGORIES, TIERS, SEG_IDS, SEGMENTS, UPGRADES, ENTITY_TYPES, weekdayOf, DAYS_TOTAL, slotIndex, START_AWARE } from './data.js';
import {
  addPolicy, addMod, story, cashMove, buyAsset, shopQuote, openShop, avgRep, loanRoom, fireHelper,
} from './game.js';
import { unitCostOf, collectFx, staffFactor, serveRateOf, fixedCostsToday } from './sim.js';
import { rivalsAt } from './rivals.js';
import { CHARACTERS, ensureChar, affAdd, remember } from './customers.js';

export const NPCS = {
  jin: { id: 'jin', name: '金经理', title: '招商经理', emoji: '💼', color: '#c9a227', voice: '热情过头，张口闭口"哥/姐""躺赚""风口"，对具体数字避重就轻。' },
  wu: { id: 'wu', name: '老吴', title: '批发市场供应商', emoji: '🚚', color: '#8b572a', voice: '油滑但不坏，嘴上全是"咱俩谁跟谁"，货的事点到为止。' },
  ma: { id: 'ma', name: '老马', title: '城管队员', emoji: '🧢', color: '#2f6f9f', voice: '公事公办但通人情，常说"别让我难做"。' },
  zhou: { id: 'zhou', name: '小周', title: '市场监管所', emoji: '🔍', color: '#417505', voice: '年轻、认真、按规章办事，油盐不进。' },
  qiang: { id: 'qiang', name: '表哥大强', title: '"格局"布道者', emoji: '😎', color: '#bd10e0', voice: '嗓门大，爱说"格局打开""梭哈是一种智慧"，自己没开过店。' },
  liu: { id: 'liu', name: '刘姐', title: '市场管理/房东', emoji: '🗝️', color: '#b8651b', voice: '和气生财型精明人，涨价前先夸你生意好。' },
  helper: { id: 'helper', name: '小陈', title: '你的帮手', emoji: '🧑‍🍳', color: '#50a3a2', voice: '老实、有点腼腆，鼓了很久勇气才开口。' },
  org: { id: 'org', name: '对接人', title: '团餐采购', emoji: '📋', color: '#5b6b7a', voice: '客气、讲流程、只看准时和数量。' },
  hao: CHARACTERS.hao,
  sys: { id: 'sys', name: '', title: '', emoji: '📢', color: '#666' },
  guest: { id: 'guest', name: '一位顾客', title: '', emoji: '🙋', color: '#888', voice: '普通路人。' },
  fest: { id: 'fest', name: '街道办小何', title: '美食节组委会', emoji: '🎪', color: '#e2574c', voice: '热情的基层干部，话里全是"烟火气""为民办实事"。' },
};

const fmt = (n) => (Math.round(n * 10) / 10).toString();
const mainProd = (s) => s.products[0];
const catName = (s) => CATEGORIES[mainProd(s).cat].name;
const avg = (arr, f) => (arr.length ? arr.reduce((a, x) => a + f(x), 0) / arr.length : 0);
function repAll(state, n) { for (const g of SEG_IDS) state.rep[g] = clamp(state.rep[g] + n, 0, 100); }
function awareAll(state, n) { const a = state.aware[state.spotId]; for (const g of SEG_IDS) a[g] = clamp((a[g] ?? START_AWARE) + n, 0, 1); }
function bestAff(state) { return Math.max(0, ...Object.values(state.customers).map((c) => (c.met ? c.aff : 0))); }
function bestFriend(state) { return Object.values(state.customers).filter((c) => c.met).sort((a, b) => b.aff - a.aff)[0]; }

// ---------- 开局排期 ----------
export function planEvents(state) {
  const rng = rngFor(state.seed, 'plan');
  const q = state.events.queue;
  q.push({ day: rng.int(4, 6), id: 'supplier' });
  q.push({ day: rng.int(7, 10), id: 'franchise' });
  q.push({ day: rng.int(5, 12), id: 'qr' });
  q.push({ day: rng.int(9, 19), id: 'inspection_notice' });
  q.push({ day: rng.int(11, 15), id: 'landlord' });
  q.push({ day: rng.int(11, 16), id: 'hao_pitch' });
  q.push({ day: rng.int(13, 19), id: 'big_order' });
  q.push({ day: rng.int(15, 20), id: 'cousin' });
  q.push({ day: 24, id: 'festival' });
  if (!state.customers.man) q.push({ day: rng.int(8, 13), id: 'weird_dish' });
  const t = state.world.truths;
  if (t.site && t.actualEnd <= DAYS_TOTAL) { /* 动态检查，见 dynamicEvents */ }
}

// ---------- 事件定义 ----------
const EVENTS = {
  // ===== 供应商折扣 =====
  supplier: {
    title: '老吴的"内部价"',
    build(s) {
      const p = mainProd(s);
      const uc = unitCostOf(s, p, collectFx(s));
      const dayUnits = Math.max(40, Math.round(avg(s.history.slice(-3), (h) => h.units)));
      const cost = Math.round(dayUnits * 5 * uc * 0.7);
      s.events.tmp = { cost, dayUnits };
      return {
        speaker: NPCS.wu,
        text: [`（批发市场的老吴把面包车停在你摊边，摇下车窗）`, `老板，咱俩谁跟谁。我手上有批货，${catName(s)}的料，七折。`, `条件就一个：要就全要，够你用 5 天的量，一共 ${cost} 块。今天不拿，下午就让别人拉走了。`],
        options: [
          { id: 'a', label: `全要了（${cost} 元）`, hint: `约 ${dayUnits * 5} 份的料，比平时便宜三成`, disabled: s.cash < cost, why: '钱不够' },
          { id: 'b', label: '先开箱看看货', hint: '看了再说' },
          { id: 'c', label: '便宜没好货，不要', hint: '' },
        ],
        placeholder: '问问他这货为什么便宜？',
      };
    },
    resolve(s, opt) {
      const t = s.world.truths.supplier; const { cost } = s.events.tmp;
      if (opt === 'a' || opt === 'a2') {
        const price = opt === 'a2' ? Math.round(cost * 5 / 7) : cost;
        cashMove(s, 'inventory', '老吴的打折货（囤 5 天料）', -price);
        const units = s.events.tmp.dayUnits * 5;
        // 囤货是库存资产，不是费用：之后进货先从这批料里出，用完为止；过期未用完的报废
        s.stockpile = { units, uc: Math.round(price / units * 100) / 100, until: s.day + 5, cat: mainProd(s).cat, cost: price };
        s.flags.supplierDeal = { day: s.day, nearExpiry: t.nearExpiry, known: opt === 'a2' || s.flags.supplierSeen };
        if (t.nearExpiry) addPolicy(s, { name: '老吴的临期料', kind: 'hidden', hidden: !(s.flags.supplierSeen), until: s.day + 5, fx: { qualityAdd: -9, hbAdd: 0.035 }, note: '品质 −9，烧心率上升' });
        story(s, '🚚', `花 ${price} 元吃下老吴的打折货。${t.nearExpiry ? (s.flags.supplierSeen ? '明知道是临期的。' : '') : ''}`);
        return { lines: [['wu', '爽快！卸货！']], fx: [['bad', `现金 −${price}`], ['good', `囤了 ${s.stockpile.units} 份的料（每份约 ${s.stockpile.uc} 元），之后进货先用它；6 天内用不完的会报废`], ...(t.nearExpiry && s.flags.supplierSeen ? [['bad', '临期料：这 5 天品质下降、烧心风险上升']] : [])] };
      }
      if (opt === 'b') {
        s.flags.supplierSeen = true;
        if (t.nearExpiry) {
          return {
            lines: [['sys', '你撕开外箱的标签——底下还有一张标签。生产日期被盖住了，保质期到下周。'], ['wu', '哎呀，临期不是过期嘛！你五天就用完了，怕什么。这样，五折，不能再低了。']],
            fx: [['info', '真相：这批是临期货。五天内用完不违法，但味道和肠胃反应都会打折。']],
            next: {
              speaker: NPCS.wu, text: ['五折，要不要？一句话。'],
              options: [
                { id: 'a2', label: `五折拿下（${Math.round(cost * 5 / 7)} 元）`, hint: '便宜；但 5 天内品质 −9、烧心风险↑', disabled: s.cash < Math.round(cost * 5 / 7) },
                { id: 'c', label: '不要了', hint: '' },
              ],
            },
          };
        }
        return {
          lines: [['sys', '你开了三箱，日期新鲜，货没毛病。'], ['wu', '看吧！我老吴坑谁也不坑你。是我一个大客户退单了，我急着回款。']],
          fx: [['info', '真相：货是好货，老吴只是急着回款。']],
          next: {
            speaker: NPCS.wu, text: ['怎么样，拿不拿？'],
            options: [
              { id: 'a', label: `全要了（${cost} 元）`, hint: '比平时便宜三成', disabled: s.cash < cost },
              { id: 'c', label: '还是算了', hint: '' },
            ],
          },
        };
      }
      return { lines: [['wu', '行，那我拉走了。以后别说老吴没想着你。']], fx: [['info', s.flags.supplierSeen ? '' : `你永远不会知道那批货到底好不好了。`].filter((x) => x[1])] };
    },
  },

  // ===== 加盟招商（跨日短剧）=====
  franchise: {
    title: '8888，躺着收钱',
    build(s) {
      const t = s.world.truths.franchise;
      const known = s.flags.franchiseChecked;
      return {
        speaker: NPCS.jin,
        text: known ? [`老板，考虑得怎么样了？名额真的不多了。`] : [
          `（一个西装比你摊位还亮的人递来一张烫金名片）`,
          `老板，我观察你三天了，你是干大事的人。我是"${t.brand}"的招商经理，姓金。`,
          `我们这个项目：加盟费只要 ${t.fee}，总部全包——选址、培训、供货、营销，你只管收钱。三个月回本，回不了本我把名片吃了。`,
        ],
        options: [
          { id: 'a', label: `签约（${t.fee} 元）`, hint: '挂牌、统一供货、每天交管理费', disabled: s.cash < t.fee, why: '钱不够' },
          ...(known ? [] : [{ id: 'b', label: '先调查：查备案、看直营店、打老加盟商电话', hint: '花 200 元路费饭钱' }]),
          ...(s.flags.franchiseAsked ? [] : [{ id: 'c', label: '当面追问三个问题', hint: '直营店几家？物料多少钱？老加盟商电话给我' }]),
          { id: 'd', label: '不了，谢谢', hint: '' },
        ],
        placeholder: '你可以自己盘问他',
      };
    },
    resolve(s, opt) {
      const t = s.world.truths.franchise;
      if (opt === 'a') {
        cashMove(s, 'expense', `${t.brand}加盟费`, -t.fee);
        s.franchise = { active: true, brand: t.brand, mgmtDaily: t.mgmtDaily, since: s.day };
        addMod(s, { kind: 'cost', mult: 1 + t.supplyMarkup, label: '总部统一供货', until: null, tag: 'franchise' });
        awareAll(s, t.awarenessBoost);
        story(s, '📝', `交了 ${t.fee} 元，加盟"${t.brand}"。${s.flags.franchiseChecked ? '' : '没做任何调查。'}`);
        if (t.runawayDay) s.events.queue.push({ day: Math.max(s.day + 5, t.runawayDay), id: 'franchise_runaway' });
        else s.events.queue.push({ day: s.day + 6, id: 'franchise_ok' });
        return {
          lines: [['jin', '恭喜老板！从今天起，你就是我们大家庭的一员了！物料明天到，货款现结哈。']],
          fx: [['bad', `现金 −${t.fee}`], ['bad', `食材须从总部进，成本 +${Math.round(t.supplyMarkup * 100)}%；每天管理费 ${t.mgmtDaily} 元`], [t.awarenessBoost > 0.1 ? 'good' : 'info', `挂上了品牌招牌（知名度 +${Math.round(t.awarenessBoost * 100)}%）`]],
        };
      }
      if (opt === 'b') {
        cashMove(s, 'expense', '调查加盟品牌（路费/饭钱）', -200);
        s.flags.franchiseChecked = true;
        const lines = [['sys', `你花了一个下午。`]];
        lines.push(['sys', t.registered ? '商务部特许经营备案：查得到。' : '商务部特许经营备案：查无此司。']);
        lines.push(['sys', t.hqStores > 0 ? `直营店：${t.hqStores} 家，你去了最近的一家，工作日中午坐了六成。` : '直营店：地图上搜到 0 家。金经理说的"旗舰店"是一张效果图。']);
        lines.push(['sys', t.scam ? '老加盟商电话：打了四个。三个停机，一个接了，说了句"快跑"就挂了。' : '老加盟商电话：打了三个。两个说"还行，就是累"，一个说"物料比市场贵一点，但省心"。']);
        story(s, '🔎', `花 200 元调查了"${t.brand}"：${t.scam ? '备案查不到，直营店 0 家。' : `有备案，直营店 ${t.hqStores} 家。`}`);
        return { lines, fx: [['bad', '现金 −200'], ['good', '你现在知道的比金经理希望你知道的多了。']], next: EVENTS.franchise.build(s) };
      }
      if (opt === 'c') {
        s.flags.franchiseAsked = true;
        const lines = [['me', '直营店几家？物料比市场价高多少？给我三个老加盟商的电话。']];
        if (t.scam) lines.push(['jin', '哥，你这就问得太细了。咱们是轻资产模式，不搞直营。物料价格是商业机密，签了约自然知道。电话嘛……涉及隐私。'], ['jin', '这样，今天签，我私人再给你免 800。']);
        else lines.push(['jin', `直营 ${t.hqStores} 家，地址我发你，随时去看。物料比你自己买贵 6% 左右，贵在配送和品控。电话可以给，但人家忙，你挑下午打。`]);
        return { lines, fx: [['info', t.scam ? '三个问题，一个没答。' : '三个问题都答了，数字是否属实仍需自己核对。']], next: EVENTS.franchise.build(s) };
      }
      s.flags.franchiseRefused = true;
      story(s, '🙅', `拒绝了"${t.brand}"的 8888 加盟。`);
      if (t.scam) s.events.queue.push({ day: Math.max(s.day + 6, t.runawayDay), id: 'franchise_news' });
      return { lines: [['jin', '行，老板。机会不等人，下次见面你可能就得叫我金总了。']], fx: [['info', '金经理去了下一个摊位。']] };
    },
  },
  franchise_runaway: {
    title: '总部电话已关机',
    build(s) {
      const t = s.world.truths.franchise;
      return {
        speaker: NPCS.sys,
        text: [`今天的物料没有到。你打金经理电话——"您拨打的用户已关机"。`, `你打总部电话——空号。`, `加盟群里，群主已退出群聊。群名被人改成了"${t.brand}受害者联盟"。`],
        options: [{ id: 'a', label: '摘牌子，自己重新进货', hint: '' }],
      };
    },
    resolve(s) {
      const t = s.world.truths.franchise;
      s.franchise.active = false; s.franchise.ranaway = true;
      s.mods = s.mods.filter((m) => m.tag !== 'franchise');
      awareAll(s, -0.05);
      story(s, '🏃', `"${t.brand}"总部跑路。${t.fee} 元加盟费打了水漂。`);
      return { lines: [['sys', '你把那块烫金招牌摘下来，翻了个面，用记号笔写上了自己的名字。']], fx: [['bad', `${t.fee} 元加盟费血本无归`], ['good', '好消息：食材成本恢复正常，管理费也不用交了']] };
    },
  },
  franchise_ok: {
    title: '加盟一周',
    build(s) {
      const t = s.world.truths.franchise;
      return {
        speaker: NPCS.jin,
        text: [`老板，加盟一周了，感觉怎么样？`, `牌子挂上以后认你的人确实多了吧？物料是贵 ${Math.round(t.supplyMarkup * 100)}%，但你看，没断过货。`, `我跟你说实话：这牌子不会让你发财，但也没坑你。能不能回本，看你自己那口锅。`],
        options: [{ id: 'a', label: '还行，继续干', hint: '' }, { id: 'b', label: '我想退出', hint: '加盟费不退，恢复自己进货' }],
      };
    },
    resolve(s, opt) {
      if (opt === 'b') {
        s.franchise.active = false; s.mods = s.mods.filter((m) => m.tag !== 'franchise'); awareAll(s, -0.1);
        return { lines: [['jin', '可惜了。牌子我明天来收。']], fx: [['info', '退出加盟：成本恢复，品牌知名度加成消失']] };
      }
      return { lines: [['jin', '这就对了。']], fx: [] };
    },
  },
  franchise_news: {
    title: '隔壁街的消息',
    build(s) {
      const t = s.world.truths.franchise;
      return { speaker: NPCS.sys, text: [`听说了吗？隔壁街那个加盟"${t.brand}"的，总部跑路了，${t.fee} 块打了水漂。`, `他现在把招牌翻过来写着"转让"。`], options: [{ id: 'a', label: '……幸好', hint: '' }] };
    },
    resolve(s) { story(s, '😮‍💨', `当初没签"${s.world.truths.franchise.brand}"——他们跑路了。`); return { lines: [], fx: [['good', '你当初的拒绝，省下了 8888 元。']] }; },
  },

  // ===== 收款码被贴 =====
  qr: {
    title: '账怎么对不上',
    when: (s) => !s.upgrades.speaker && s.history.length > 0,
    build(s) {
      const y = s.history[s.history.length - 1];
      const friend = bestFriend(s);
      const early = friend && friend.aff >= 14;
      const loss = Math.round(y.revenue * (early ? 0.06 : 0.28));
      s.events.tmp = { loss, early, friend: friend ? friend.id : null };
      const again = (s.events.seen.qr || 0) >= 2; // seen 在出场前已经 +1
      return {
        speaker: early ? CHARACTERS[friend.id] : NPCS.sys,
        text: early
          ? [`老板！你这收款码怎么换头像了？我刚扫完，收款人叫"*强"，你不姓强吧？`, `（你低头一看：你的收款码上被人贴了一张一模一样大小的码）`, `还好${CHARACTERS[friend.id].name}眼尖，只被扫走了 ${loss} 块。`]
          : again
            ? [`对账，又少了一截。你心里咯噔一下，低头看收款码。`, `又是他。这回还给码过了塑，边角压得平平整整——比你自己那张讲究多了。`, `昨天有 ${loss} 块，又付给了"*强"。你开始怀疑，这条街上生意最稳的人是他。`]
            : [`昨晚对账，营业额比卖出去的份数少了一截。`, `你盯着收款码看了很久——上面被人贴了一张别人的码，贴得比你的还正。`, `昨天有 ${loss} 块，付给了一个叫"*强"的人。`],
        options: [
          { id: 'a', label: '买个播报音箱（120 元）', hint: '"微信收款 X 元"——没播报就是没到账', disabled: s.cash < 120 },
          { id: 'b', label: again ? '我就不信他还来' : '以后勤看着点', hint: again ? '不花钱；上回你也是这么想的' : '不花钱；有可能再中招' },
        ],
      };
    },
    resolve(s, opt) {
      const { loss } = s.events.tmp;
      cashMove(s, 'loss', '收款码被贴，货款被盗', -loss);
      story(s, '🧾', `收款码被人贴了，丢了 ${loss} 元。`);
      if (opt === 'a') {
        buyAsset(s, 'up_speaker', UPGRADES.speaker.name, 120, UPGRADES.speaker.resale); s.upgrades.speaker = true;
        return { lines: [['sys', '"微信收款——六元。"这是你听过最动听的声音。']], fx: [['bad', `损失 ${loss} 元`], ['good', '已装播报音箱，以后不会再被贴码']] };
      }
      if ((s.events.seen.qr || 0) < 2 && rngFor(s.seed, 'qr2').chance(0.6)) s.events.queue.push({ day: s.day + rngFor(s.seed, 'qr2d').int(4, 8), id: 'qr' });
      return { lines: [['sys', (s.events.seen.qr || 0) >= 2 ? '你把码撕下来，想了想，在背面写了"*强，你妈喊你回家吃饭"，又贴了回去。' : '你把那张码撕了下来，胶还挺粘。']], fx: [['bad', `损失 ${loss} 元`]] };
    },
  },

  // ===== 城管 =====
  chengguan: {
    title: '"这儿不让摆"',
    build(s) {
      const spot = s.world.spots[s.spotId];
      const days = spot.patrolDays.map((d) => '周' + '一二三四五六日'[d]).join('、');
      return {
        speaker: NPCS.ma,
        text: [`（一辆皮卡停在路边，下来一位晒得很黑的大哥）`, `老板，这一段是严管路段，${days}巡查，告示牌上写着呢。`, `今天头一回，我不罚你。但你得给我个说法，别让我难做。`],
        options: [
          { id: 'a', label: '去办临时摊位证（400 元）', hint: '一劳永逸', disabled: s.cash < 400 },
          { id: 'b', label: `以后${days}的高峰时段我不出摊`, hint: '巡查日少开一个时段' },
          { id: 'c', label: '"好的好的"（然后照摆不误）', hint: '每个巡查日五五开：没事，或者罚 200 并被请走' },
        ],
        placeholder: '跟老马说点什么',
      };
    },
    resolve(s, opt) {
      s.flags.patrolMet = true;
      if (opt === 'a') {
        cashMove(s, 'expense', '临时摊位证', -400); s.permits[s.spotId] = true; s.flags.patrolMode = 'permit';
        story(s, '🪪', '办了临时摊位证，从此光明正大。');
        return { lines: [['ma', '这就对了嘛。证挂显眼点，下回我路过还能买你一份。']], fx: [['bad', '现金 −400'], ['good', '此点位不再受巡查影响']] };
      }
      if (opt === 'b') { s.flags.patrolMode = 'dodge'; return { lines: [['ma', '行，自觉就好。']], fx: [['info', '巡查日会自动少开第一个时段。']] }; }
      s.flags.patrolMode = 'gamble';
      return { lines: [['ma', '……你这个"好的好的"，我一天要听四十遍。']], fx: [['info', '以后每个巡查日，你都在赌。']] };
    },
  },

  // ===== 暴雨预警 =====
  storm: {
    title: '暴雨橙色预警',
    build(s) {
      const p = mainProd(s);
      return {
        speaker: NPCS.sys,
        text: [`手机弹出预警：今天有暴雨。`, `${s.upgrades.canopy ? '你有遮雨棚，损失能小一半。' : s.kind === 'shop' ? '你有店面，影响小一些。' : '你没有遮雨棚，暴雨天街上基本没人。'}`, `（天气预报的准确率大约八成。你今天的备货计划是 ${p.stock} 份。）`],
        options: [
          { id: 'a', label: '照常出摊，备货砍半', hint: '稳妥' },
          { id: 'b', label: '今天歇业', hint: '不交摊位费，也没有收入' },
          { id: 'c', label: '别人不出我出，照常备货', hint: '赌预报不准，或者赌对手都歇了' },
          ...(!s.upgrades.canopy && s.kind !== 'shop' && s.cash >= 500 ? [{ id: 'd', label: '现在去买遮雨棚（500 元），备货七成', hint: '' }] : []),
        ],
      };
    },
    resolve(s, opt) {
      s.flags.stormSeen = true;
      const real = s.world.weather[s.day];
      if (opt === 'a') { for (const p of s.products) p.stock = Math.round(p.stock * 0.5); return { lines: [], fx: [['info', '今日备货已减半（可在备货界面再调整）。']] }; }
      if (opt === 'b') { s.flags.closedToday = s.slots.slice(); s.slots = []; return { lines: [['sys', real === 'storm' ? '你听着窗外的雨声，睡了创业以来第一个懒觉。' : '你躺在床上，窗外……太阳出来了。']], fx: [['info', '今天歇业。']] }; }
      if (opt === 'd') { buyAsset(s, 'up_canopy', UPGRADES.canopy.name, 500, UPGRADES.canopy.resale); s.upgrades.canopy = true; for (const p of s.products) p.stock = Math.round(p.stock * 0.7); return { lines: [], fx: [['bad', '现金 −500'], ['good', '遮雨棚到位，备货调为七成']] }; }
      return { lines: [['sys', '富贵险中求。']], fx: [['info', '照常备货。']] };
    },
  },

  // ===== 工地封顶 =====
  site_notice: {
    title: '封顶公告',
    build(s) {
      const t = s.world.truths.site;
      return {
        speaker: NPCS.sys,
        text: [`工地大门贴出红纸：`, `"热烈庆祝本项目主体结构于明日封顶！"`, s.flags.siteEndKnown ? '老张早就告诉过你了。' : `围挡上原本写着"计划第 ${t.plannedEnd} 天封顶"——如果你当初转一圈的时候留意过的话。`, `封顶之后，大部分工人会转场。`],
        options: [{ id: 'a', label: '知道了', hint: '明天起，这里的工友客流将只剩两成左右' }],
      };
    },
    resolve(s) { return { lines: [], fx: [['bad', '明天起：工地门口的工友客流 −80%'], ['info', '可以考虑搬摊（在"升级"里），或者转做附近居民的生意。']] }; },
  },

  // ===== 食品安全抽检 =====
  inspection_notice: {
    title: '抽检周',
    build() {
      return { speaker: NPCS.sys, text: [`摊主群里有人转发：`, `"本周市场监管所开展流动摊贩食品安全抽检，请各位备好进货票据。"`], options: [{ id: 'a', label: '知道了', hint: '未来三天内可能抽到你' }] };
    },
    resolve(s) {
      s.events.queue.push({ day: s.day + rngFor(s.seed, 'insp').int(1, 3), id: 'inspection' });
      return { lines: [], fx: [['info', '抽检看的是当天实际在用的料。']] };
    },
  },
  inspection: {
    title: '抽检',
    build() {
      return {
        speaker: NPCS.zhou,
        text: [`你好，市场监管所，例行抽检。`, `请出示进货票据，我们取个样。`],
        options: [
          { id: 'a', label: '配合检查', hint: '' },
          { id: 'b', label: '"同志辛苦了，抽根烟"', hint: '套个近乎' },
        ],
        placeholder: '',
      };
    },
    resolve(s, opt) {
      const tier = mainProd(s).tier;
      const lines = []; const fx = [];
      if (opt === 'b') { lines.push(['zhou', '请把烟收回去。再有下次按干扰执法记录。']); cashMove(s, 'fine', '干扰抽检警告罚款', -200); fx.push(['bad', '罚款 200：规则不是用来套近乎的']); }
      const expired = s.flags.supplierDeal && s.flags.supplierDeal.nearExpiry && s.day - s.flags.supplierDeal.day <= 4;
      if (expired) {
        cashMove(s, 'fine', '抽检不合格罚款', -1500); repAll(s, -5);
        lines.push(['zhou', '这批原料临期且票据不全。罚款 1500，限期整改，结果会公示。']);
        fx.push(['bad', '罚款 1500 元，全客群口碑 −5']);
        story(s, '🚫', '抽检查出临期原料，被罚 1500 元并公示。');
      } else if (tier === 'cheap') {
        lines.push(['zhou', '冻品和调和油都有票据，指标合格——贴着线合格。提醒一句：油勤换。']);
        fx.push(['info', '抽检合格（省钱料不违法，只是不好吃）。']);
      } else if (tier === 'good') {
        repAll(s, 4); awareAll(s, 0.08); s.flags.plaque = true;
        lines.push(['zhou', '票据齐全，样品指标很好。给你挂一块"放心摊点"的牌子，继续保持。']);
        fx.push(['good', '获得"放心摊点"牌：口碑 +4，知名度 +8%']);
        story(s, '🏅', '抽检全优，挂上了"放心摊点"的牌子。');
      } else {
        lines.push(['zhou', '合格。票据以后按日期夹好。']);
        fx.push(['info', '抽检合格。']);
      }
      return { lines, fx };
    },
  },

  // ===== 烧心投诉 =====
  complaint: {
    title: '12315 来电',
    build(s) {
      const n = s.events.tmp2 ? s.events.tmp2.n : 6;
      return {
        speaker: NPCS.zhou,
        text: [`你好，12315 转来投诉：有顾客反映在你这里吃完烧心、反酸，去了诊所。`, `这两天你这里类似反馈有 ${n} 起。投诉人要求赔偿 500 元。`, `你们可以调解，调解不成我们立案。`],
        options: [
          { id: 'a', label: '赔 500，私了', hint: '', disabled: s.cash < 500 },
          { id: 'b', label: '按诊所单据实报实销', hint: '可能 200，也可能 800' },
          { id: 'c', label: '"我这没问题，不赔"', hint: '立案调查' },
        ],
        placeholder: '',
      };
    },
    resolve(s, opt) {
      s.flags.complaintDay = s.day;
      if (opt === 'a') { cashMove(s, 'fine', '烧心投诉赔偿', -500); story(s, '🔥', '顾客烧心投诉到 12315，赔了 500。'); return { lines: [['zhou', '调解成功。建议你从原料上找找原因。']], fx: [['bad', '现金 −500']] }; }
      if (opt === 'b') {
        const amt = rngFor(s.seed, 'complaint', s.day).pick([180, 260, 420, 780]);
        cashMove(s, 'fine', '烧心投诉赔偿（实报实销）', -amt); repAll(s, 1);
        story(s, '🔥', `顾客烧心投诉到 12315，实报实销赔了 ${amt}。`);
        return { lines: [['zhou', `单据一共 ${amt} 元。对方接受了。`]], fx: [['bad', `现金 −${amt}`], ['good', '处理得体，口碑 +1']] };
      }
      const tier = mainProd(s).tier;
      if (tier === 'cheap' || (s.flags.supplierDeal && s.flags.supplierDeal.nearExpiry && s.day - s.flags.supplierDeal.day <= 5)) {
        cashMove(s, 'fine', '立案查处罚款', -2000); repAll(s, -8); s.flags.forcedClose = s.day + 1;
        story(s, '⛔', '烧心投诉拒不赔偿，被立案：罚 2000，停业一天。');
        return { lines: [['zhou', '取样结果出来了，不合格。罚款 2000，明天停业整改。']], fx: [['bad', '罚款 2000，明天停业，全客群口碑 −8']] };
      }
      repAll(s, -2);
      return { lines: [['zhou', '取样合格。个体差异也有可能。不过投诉记录会留档。']], fx: [['info', '没查出问题，但口碑 −2（人家是真难受了）']] };
    },
  },

  // ===== 帮手要加薪 =====
  helper_raise: {
    title: '小陈有话说',
    when: (s) => s.helpers > 0,
    build(s) {
      const prof = Math.round(avg(s.history.slice(-3), (h) => h.profit));
      return {
        speaker: NPCS.helper,
        text: [`老板……那个……`, `我干了有几天了。隔壁招人开 ${s.helperWage + 40}，我没去。`, `能不能给我涨 30？`, `（你近三天日均利润 ${prof} 元，小陈现在日薪 ${s.helperWage} 元）`],
        options: [
          { id: 'a', label: '涨！每天 +30', hint: '' },
          { id: 'b', label: '钱先不涨，以后管两顿饭', hint: '每天成本 +12 元' },
          { id: 'c', label: '现在没条件，过阵子再说', hint: '他可能会走，也可能会磨洋工' },
        ],
        placeholder: '怎么跟小陈说？',
      };
    },
    resolve(s, opt) {
      const rng = rngFor(s.seed, 'helper', s.day);
      if (opt === 'a') { s.helperWage += 30; s.flags.helperHappy = true; addPolicy(s, { name: '小陈干劲十足', kind: 'staff', until: s.day + 10, fx: { serveMult: 1.06 }, note: '出餐 +6%' }); return { lines: [['helper', '谢谢老板！我明天早来半小时！']], fx: [['bad', '帮手日薪 +30'], ['good', '未来 10 天出餐速度 +6%']] }; }
      if (opt === 'b') {
        addPolicy(s, { name: '管帮手两顿饭', kind: 'staff', fx: { daily: 12 * s.helpers }, note: '每天 12 元/人' });
        if (rng.chance(0.75)) return { lines: [['helper', '也行……那我要吃带肉的。']], fx: [['info', '每天成本 +12 元，小陈留下了。']] };
        fireHelper(s);
        return { lines: [['helper', '老板，我想了想，还是去隔壁吧。对不住。']], fx: [['bad', '小陈走了。帮手 −1']] };
      }
      if (rng.chance(0.5)) { fireHelper(s); story(s, '🚶', '没给小陈涨工资，他去了隔壁。'); return { lines: [['helper', '……好。那我干完今天。']], fx: [['bad', '小陈明天不来了。帮手 −1']] }; }
      addPolicy(s, { name: '小陈在磨洋工', kind: 'staff', until: s.day + 6, fx: { serveMult: 0.9 }, note: '出餐 −10%' });
      return { lines: [['helper', '哦。']], fx: [['bad', '未来 6 天出餐速度 −10%。那个"哦"字，很重。']] };
    },
  },

  // ===== 表哥劝开旗舰店 =====
  cousin: {
    title: '格局！格局打开！',
    build(s) {
      const q = shopQuote(s, s.spotId, 'flagship');
      const prof = Math.round(avg(s.history.slice(-5), (h) => h.profit));
      const fc = fixedCostsToday(s, s.world.spots[s.spotId], collectFx(s));
      const p = mainProd(s); const uc = unitCostOf(s, p, collectFx(s));
      const margin = Math.max(0.5, p.price - uc);
      const beNow = Math.ceil(fc.total / margin);
      const beNew = Math.ceil((q.rent + 45 + 2 * s.helperWage + 40000 * 0.003) / margin);
      const units = Math.round(avg(s.history.slice(-5), (h) => h.units));
      s.events.tmp = { q, prof, beNow, beNew, units };
      const seen = s.flags.cousinMath;
      return {
        speaker: NPCS.qiang,
        text: seen ? [`算完了没？账是算不出未来的！梭哈是一种智慧！`] : [
          `（表哥大强的金链子比上次又粗了一圈）`,
          `老表，哥看你这摊子，可惜了！你缺的不是手艺，是格局！`,
          `哥给你看了个铺面，就在这${s.world.spots[s.spotId].name}，做旗舰店！装修必须大气——总投入 ${q.upfront} 块。钱不够？哥借你四万，日息才千分之三。`,
          `（你最近五天日均利润：${prof} 元）`,
        ],
        options: [
          { id: 'a', label: `干！借四万，开旗舰店`, hint: `总投入 ${q.upfront}，日租 ${q.rent}，至少再雇 2 人`, disabled: s.cash + 40000 < q.upfront || s.kind === 'shop', why: s.kind === 'shop' ? '已有店面' : '借了也不够' },
          ...(seen ? [] : [{ id: 'b', label: '等等，我先算算保本线', hint: '用真实账本算' }]),
          { id: 'd', label: '哥，我先把小摊干明白', hint: '' },
        ],
        placeholder: '怎么回表哥？',
      };
    },
    resolve(s, opt) {
      const { q, prof, beNow, beNew, units } = s.events.tmp;
      if (opt === 'a') {
        s.debt.cousin = (s.debt.cousin || 0) + 40000; cashMove(s, 'loan', '表哥借款（日息 0.3%）', 40000); s.stats.loans += 40000;
        const r = openShop(s, 'flagship');
        if (!r.ok) { s.debt.cousin -= 40000; cashMove(s, 'loan', '退回表哥借款', -40000); return { lines: [['qiang', '啥？钱还是不够？那……那哥再想想办法。']], fx: [['info', r.why]] }; }
        s.helpers = Math.max(s.helpers, 2);
        s.flags.flagship = true;
        story(s, '🏛️', `听了表哥的，借 4 万开了旗舰店。当时日均利润 ${prof} 元，新店保本线 ${beNew} 份/天，而日销只有 ${units} 份。`);
        return { lines: [['qiang', '这才是我老表！开业那天哥给你放一万响的！']], fx: [['bad', `负债 +40000（日息 0.3%）`], ['bad', `投入 ${q.upfront}，日租 ${q.rent}，帮手增至 2 人`], ['info', `新保本线：每天约 ${beNew} 份。你最近日销 ${units} 份。`]] };
      }
      if (opt === 'b') {
        s.flags.cousinMath = true;
        const lines = [
          ['sys', `你掏出手机按计算器。`],
          ['sys', `现在：每天固定开支低，保本线约 ${beNow} 份；最近日销 ${units} 份。`],
          ['sys', `旗舰店：日租 ${q.rent} + 水电 45 + 两个人工 ${2 * s.helperWage} + 利息 120，保本线约 ${beNew} 份/天。`],
          ['sys', beNew > units * 1.3 ? `也就是说，销量得先翻 ${(beNew / Math.max(1, units)).toFixed(1)} 倍，才刚好不亏。` : `以你现在的销量，旗舰店勉强能过保本线——但没有任何安全垫。`],
          ['qiang', '你看你，又算账。马云当年算账了吗？'],
        ];
        return { lines, fx: [['info', '数字不会说"格局"，它只会说"够"或者"不够"。']], next: EVENTS.cousin.build(s) };
      }
      s.flags.cousinRefused = true;
      story(s, '🧮', `表哥劝开 ${q.upfront} 元的旗舰店，你${s.flags.cousinMath ? '算了算保本线，' : ''}没接。`);
      return { lines: [['qiang', '唉，你就是没格局。行吧，等哥下个项目带你。'], ['sys', '（表哥的下个项目是区块链烤肠。）']], fx: [['good', '你保住了现金流。']] };
    },
  },

  // ===== 摊位费/房租上涨 =====
  landlord: {
    title: '刘姐来了',
    build(s) {
      const prof = Math.round(avg(s.history.slice(-3), (h) => h.profit));
      const shop = s.kind === 'shop';
      const pct = shop ? 15 : prof > 250 ? 40 : 20;
      s.events.tmp = { pct, shop };
      const reg = Math.round(SEG_IDS.reduce((a, g) => a + s.regulars[g], 0));
      return {
        speaker: NPCS.liu,
        text: [`哟，老板，生意是越来越好了，我天天看你这儿排队。`, shop ? `跟你说个事：周边都涨了，你这铺子下周起租金涨 ${pct}%。` : `跟你说个事：这个位置现在抢手得很，下周起摊位费涨 ${pct}%。`, `不是姐为难你，后面排着三家想进来呢。`, `（你在这里已经攒了约 ${reg} 位熟客）`],
        options: [
          { id: 'a', label: '行吧，涨就涨', hint: `${shop ? '租金' : '摊位费'} +${pct}%` },
          { id: 'b', label: '一次交 600，锁定到月底不涨', hint: '花钱买确定性', disabled: s.cash < 600 },
          { id: 'c', label: '"那我搬走"', hint: '她会掂量你是不是真走得了' },
        ],
        placeholder: '跟刘姐讲讲价',
      };
    },
    resolve(s, opt) {
      const { pct, shop } = s.events.tmp;
      const apply = (p) => { if (shop) s.shop.rent = Math.round(s.shop.rent * (1 + p / 100)); else addMod(s, { kind: 'fee', spot: s.spotId, mult: 1 + p / 100, label: '摊位费上涨' }); };
      if (opt === 'a') { apply(pct); story(s, '📈', `刘姐涨了 ${pct}% 的${shop ? '租金' : '摊位费'}。`); return { lines: [['liu', '爽快人！以后有事找姐。']], fx: [['bad', `${shop ? '租金' : '摊位费'} +${pct}%`]] }; }
      if (opt === 'b') { cashMove(s, 'expense', '锁定摊位（月底前不涨）', -600); return { lines: [['liu', '也行，姐给你写个条。']], fx: [['bad', '现金 −600'], ['good', '月底前不涨价']] }; }
      // 威胁搬走：熟客越多，你越走不了——她看得出来
      const reg = SEG_IDS.reduce((a, g) => a + s.regulars[g], 0);
      const bluff = reg > 45 || shop;
      if (bluff) { apply(pct); return { lines: [['liu', `搬？你这${Math.round(reg)}个老主顾跟你搬吗？别闹了，${pct}%，下周一开始。`]], fx: [['bad', `她看穿了：熟客都在这，你走不了。${shop ? '租金' : '摊位费'} +${pct}%`]] }; }
      apply(Math.round(pct / 3));
      return { lines: [['liu', '哎别别别，有话好说。这样，少涨点，你也体谅体谅姐。']], fx: [['good', `你熟客不多，说走就能走，她反而让步了：只涨 ${Math.round(pct / 3)}%`]] };
    },
  },

  // ===== 探店博主（连续短剧）=====
  hao_pitch: {
    title: '家人们，今天探一家',
    build(s) {
      ensureChar(s, 'hao').met = true;
      return {
        speaker: CHARACTERS.hao,
        text: [`（一个举着云台的小伙对着镜头说了半分钟，然后把手机扣下，表情瞬间专业）`, `老板，我阿豪，本地探店，三十万粉。你这摊我注意几天了。`, `两种合作：A，你给 500 推广费，我保证全程夸，文案你过目。B，我自己花钱买、自己拍，好吃我就夸，不好吃我照实说。`, `选哪个？`],
        options: [
          { id: 'a', label: '付 500，包好评', hint: '评论区的网友可不归他管' },
          { id: 'b', label: '不给钱，你照实拍', hint: '结果取决于你真实的味道、价格和排队' },
          { id: 'c', label: '不用了，我做街坊生意', hint: '' },
        ],
        placeholder: '跟阿豪谈谈条件',
      };
    },
    resolve(s, opt) {
      const c = ensureChar(s, 'hao');
      if (opt === 'c') { story(s, '🙅', '婉拒了探店博主阿豪。'); return { lines: [['hao', '行，有个性。那我去拍对面了。']], fx: [['info', '阿豪走了。']] }; }
      const paid = opt === 'a';
      if (paid) cashMove(s, 'expense', '阿豪推广费', -500);
      // 用"今天"的真实体验打分：明早结算（见 hao_video）
      s.flags.hao = { paid, day: s.day };
      s.events.queue.push({ day: s.day + 1, id: 'hao_video' });
      remember(c, s.day, 'deal', paid ? '老板付了 500 推广费' : '老板没给钱，让照实拍');
      return { lines: [['hao', paid ? '收到。今天我蹲一天，素材拍足。' : '有底气！行，那我今天就当个普通顾客。']], fx: paid ? [['bad', '现金 −500'], ['info', '他今天会在你摊上拍一整天。']] : [['info', '他今天会像普通顾客一样排队、购买、试吃。今天的表现就是素材。']] };
    },
  },
  hao_video: {
    title: '视频发了',
    build(s) {
      const y = s.reports[s.reports.length - 1];
      // 真实体验评分
      let satSum = 0, n = 0;
      for (const g of SEG_IDS) { const x = y.segs[g]; if (x.sat != null) { satSum += x.sat * x.served; n += x.served; } }
      const sat = n > 0 ? satSum / n : 0.5;
      const tier = mainProd(s).tier;
      const waitBad = y.balk > y.served * 0.25;
      const paid = s.flags.hao.paid;
      let verdict;
      if (tier === 'cheap' && !paid) verdict = 'bad';
      else if (sat >= 0.62) verdict = 'great';
      else if (sat >= 0.5) verdict = 'ok';
      else verdict = paid ? 'ok' : 'bad';
      if (paid && tier === 'cheap') verdict = 'backfire';
      s.flags.hao.verdict = verdict; s.flags.hao.sat = sat;
      const title = {
        great: `《${s.world.districtName}藏着一家${catName(s)}，${paid ? '我要吹爆' : '我自费吃了三天'}》`,
        ok: `《路过可以试试的一家${catName(s)}》`,
        bad: `《避雷｜这家${catName(s)}我劝你想清楚》`,
        backfire: `《吹爆这家良心${catName(s)}！》——评论区第一条："恰饭吧？我昨天吃完烧心到半夜"`,
      }[verdict];
      const likes = { great: paid ? '2.1 万' : '4.8 万', ok: '3200', bad: '1.6 万', backfire: '评论 2300 条，一边倒' }[verdict];
      return {
        speaker: CHARACTERS.hao,
        text: [`阿豪的视频发了：`, title, `点赞 ${likes}。${waitBad && verdict !== 'bad' ? '他在视频里提了一句"就是排队有点久"。' : ''}`,
          verdict === 'great' ? `接下来三天，会有一大波人专门来打卡。他们没耐心、爱拍照、吃完会发评价。` : verdict === 'ok' ? '会多来一些人，不多。' : '这几天生意会受影响。'],
        options: verdict === 'great' ? [
          { id: 'a', label: '备货翻倍，雇 3 天临时工（每天 200）', hint: '接住这波流量' },
          { id: 'b', label: '挂"每日限量"的牌子，不加货', hint: '卖完就收，排不上的人也不会骂你' },
          { id: 'c', label: '一切照常', hint: '可能大量排队、卖断货、被吐槽' },
        ] : [{ id: 'ok', label: verdict === 'ok' ? '还行' : '……', hint: '' }],
      };
    },
    resolve(s, opt) {
      const h = s.flags.hao; const v = h.verdict;
      const c = ensureChar(s, 'hao');
      if (v === 'great') {
        const k = h.paid ? 1.6 : 1.9;
        for (const g of ['student', 'office', 'night', 'neighbor']) addMod(s, { kind: 'traffic', spot: s.spotId, seg: g, mult: k, until: s.day + 2, label: '探店爆单' });
        addMod(s, { kind: 'appetite', spot: s.spotId, mult: 1.25, until: s.day + 2, label: '探店爆单' });
        awareAll(s, 0.2);
        s.events.queue.push({ day: s.day + 3, id: 'hao_after' });
        h.plan = opt; h.startDay = s.day;
        story(s, '📹', `阿豪的探店视频爆了（${h.paid ? '付费' : '自来水'}）。连续三天爆单。`);
        if (opt === 'a') {
          for (const p of s.products) p.stock = Math.round(p.stock * 2);
          s.helpers += 1; s.flags.tempHelper = { until: s.day + 2, wage: 200 };
          addPolicy(s, { name: '临时工（3 天）', kind: 'staff', until: s.day + 2, fx: { daily: 40 }, note: '临时工日薪 200（比常规帮手贵 40）' });
          return { lines: [['sys', '你连夜进货，又从劳务市场喊了个人。']], fx: [['good', '今日备货 ×2；临时帮手 +1（3 天）'], ['info', '流量来了，接不接得住看这三天。']] };
        }
        if (opt === 'b') {
          addPolicy(s, { name: '每日限量·售完即止', kind: 'service', until: s.day + 2, fx: { sat: { student: 0.03, office: 0.03 }, churnMult: 0.6 }, note: '卖完不挨骂；营造稀缺感' });
          s.flags.limited = true;
          return { lines: [['sys', '你写了块牌子："每日限量，卖完收摊，明天请早。"']], fx: [['info', '不加货。排不上的人会失望，但不会给差评。']] };
        }
        return { lines: [['sys', '你决定以不变应万变。']], fx: [['info', '流量照来，备货和人手不变。']] };
      }
      if (v === 'ok') { awareAll(s, 0.08); return { lines: [], fx: [['good', '知名度 +8%']] }; }
      if (v === 'bad') {
        for (const g of ['student', 'office', 'night']) s.rep[g] = clamp(s.rep[g] - 7, 0, 100);
        awareAll(s, 0.05);
        story(s, '📉', '阿豪照实拍了一条"避雷"视频。');
        return { lines: [['hao', '老板，不是我不帮你，我得对粉丝负责。']], fx: [['bad', '学生/白领/夜猫子口碑 −7'], ['info', '知名度倒是涨了点——以一种你不想要的方式。']] };
      }
      // backfire
      repAll(s, -8); remember(c, s.day, 'backfire', '收了钱夸，评论区翻车');
      story(s, '🤡', '花 500 买好评，评论区全是"吃完烧心"。翻车了。');
      return { lines: [['hao', '老板，评论区我控不住啊……你这料，下次提前说一声。']], fx: [['bad', '全客群口碑 −8'], ['info', '500 块买来的夸奖，被 2300 条真实评论淹没了。']] };
    },
  },
  hao_after: {
    title: '爆单之后',
    build(s) {
      const h = s.flags.hao;
      const days = s.history.filter((x) => x.day >= h.startDay && x.day <= h.startDay + 2);
      const served = days.reduce((a, x) => a + x.units, 0);
      const lost = days.reduce((a, x) => a + x.balk + x.soldout, 0);
      const rate = lost / Math.max(1, served + lost);
      const good = rate < 0.3 || h.plan === 'b';
      h.after = { served, lost, good };
      return {
        speaker: NPCS.sys,
        text: [`爆单三天结束。`, `这三天你一共卖出 ${served} 份，另有约 ${lost} 人没排上或没买到。`,
          good ? (h.plan === 'b' ? '"每日限量"的牌子让排不上的人没什么怨气，反而有人专门早起来抢。' : '大部分慕名而来的人都吃上了。评论区多了不少"实测好吃"。')
            : '评论区最高赞变成了："排了四十分钟，轮到我的时候卖完了。"'],
        options: [{ id: 'a', label: good ? '接住了' : '流量是把双刃剑', hint: '' }],
      };
    },
    resolve(s) {
      const h = s.flags.hao;
      if (s.flags.tempHelper) { s.helpers = Math.max(0, s.helpers - 1); s.flags.tempHelper = null; }
      if (h.after.good) {
        for (const g of ['student', 'office', 'night']) { s.rep[g] = clamp(s.rep[g] + 4, 0, 100); s.regulars[g] += 5; }
        return { lines: [], fx: [['good', '学生/白领/夜猫子口碑 +4，各新增约 5 位熟客'], ['info', '流量会退，留下来的才是你的。']] };
      }
      for (const g of ['student', 'office', 'night']) s.rep[g] = clamp(s.rep[g] - 5, 0, 100);
      story(s, '🌊', `爆单三天，${h.after.lost} 人没买到，评论区翻车。`);
      return { lines: [], fx: [['bad', '学生/白领/夜猫子口碑 −5'], ['info', '接不住的流量，会变成差评。']] };
    },
  },

  // ===== 团餐大单 =====
  big_order: {
    title: '一张大单',
    build(s) {
      const spot = s.world.spots[s.spotId];
      const ent = ENTITY_TYPES[spot.entities[0]];
      const p = mainProd(s);
      const units = Math.round(clamp(avg(s.history.slice(-3), (h) => h.units) * 0.9, 40, 110) / 10) * 10;
      const price = Math.round(p.price * 0.85 * 2) / 2;
      const capDay = Math.round(serveRateOf(s, p, collectFx(s)) * 2.6 * staffFactor(s));
      s.events.tmp = { units, price, ent: ent.id };
      return {
        speaker: { ...NPCS.org, name: `${ent.name}的对接人` },
        text: [`老板你好，我们${ent.name}后天搞活动，需要 ${units} 份${catName(s)}，${fmt(price)} 元一份，当天你营业的第一个时段前送到。`, `能做的话今天定下来，定金先付三成。做不了也直说，我们找别家。`, `（你一个时段的产能大约 ${capDay} 份；这单会在开档前从库存里打包）`],
        options: [
          { id: 'a', label: `接！${units} 份 × ${fmt(price)} 元`, hint: '后天必须多备这么多货；交不齐要退定金并赔 300' },
          { id: 'b', label: '只接一半，保证质量', hint: '' },
          { id: 'c', label: '做不了，谢谢', hint: '' },
        ],
        placeholder: '可以谈价格或数量，比如"40 份，每份 12 块"', custom: true,
      };
    },
    resolve(s, opt, extra) {
      const { units, price, ent } = s.events.tmp;
      const E = ENTITY_TYPES[ent];
      if (opt === 'c') return { lines: [['org', '好的，打扰了。']], fx: [] };
      let u = opt === 'b' ? Math.round(units / 2) : units;
      let pr = price;
      if (opt === 'custom' && extra) { if (extra.units) u = clamp(Math.round(extra.units), 10, units); if (extra.price) pr = clamp(extra.price, price * 0.9, mainProd(s).price); }
      const day = s.day + 2;
      const dep = Math.round(u * pr * 0.3);
      cashMove(s, 'income', `${E.name}团餐定金`, dep);
      const pol = addPolicy(s, { name: `${E.name}团餐 ${u} 份`, kind: 'order', src: 'event', from: day, until: day, fx: { order: { units: u, price: pr * 0.7, slot: s.slots[0] || 'noon', seg: E.seg, days: [day] } }, note: `第 ${day} 天交付 ${u} 份（尾款七成）` });
      s.flags.bigOrder = { pid: pol.id, day, units: u, price: pr, dep, ent };
      story(s, '📦', `接了${E.name}的团餐：第 ${day} 天交 ${u} 份。`);
      return { lines: [['org', `好，${u} 份，后天见。定金 ${dep} 元已转。`]], fx: [['good', `收到定金 ${dep} 元`], ['info', `第 ${day} 天记得多备 ${u} 份货——不够的话系统不会替你变出来。`]] };
    },
  },

  // ===== 奇怪新菜（没有小满时的通用版）=====
  weird_dish: {
    title: '一个大胆的想法',
    build(s) {
      const cat = mainProd(s).cat;
      const ideas = { baozi: '榴莲流心包', jianbing: '螺蛳粉味煎饼', zhujiao: '冰镇猪脚饭', milktea: '葱香咸奶茶', bbq: '烤冰淇淋', hefan: '火锅盒饭' };
      s.events.tmp = { concept: ideas[cat] };
      return {
        speaker: NPCS.guest,
        text: [`老板，你有没有想过做"${ideas[cat]}"？`, `我在别的城市吃过，排队排到马路对面。你做，我第一个买。`],
        options: [
          { id: 'a', label: `试试"${ideas[cat]}"`, hint: '成本 +0.8/份，出餐略慢；成败看市场口味' },
          { id: 'c', label: '听着就不靠谱', hint: '' },
        ],
        placeholder: '你也可以提自己的改良',
      };
    },
    resolve(s, opt) {
      if (opt !== 'a') return { lines: [['guest', '可惜了，这可是风口。']], fx: [] };
      const concept = s.events.tmp.concept;
      const hit = rngFor(s.seed, 'weird', concept).f() > 0.45;
      addPolicy(s, { name: concept, kind: 'new_product', fx: { unitCost: 0.8, serveMult: 0.93, novelty: { strength: hit ? 0.7 : 0.22, life: hit ? 14 : 5 } }, note: '新鲜感；成本 +0.8/份' });
      s.events.queue.push({ day: s.day + 2, id: 'weird_result', data: { concept, hit } });
      return { lines: [['guest', '明天我带朋友来！']], fx: [['good', `新品上线：${concept}`]] };
    },
  },
  weird_result: {
    title: '市场的回答',
    build(s, data) {
      return {
        speaker: NPCS.sys,
        text: data.hit
          ? [`"${data.concept}"卖疯了。`, `有人专门从隔壁区坐地铁过来。有人吃完发了条朋友圈："我不理解，但我大受震撼，再来一份。"`]
          : [`"${data.concept}"……`, `买的人不少，回头的人不多。有位顾客吃了一口，沉默良久，说："老板，你是不是得罪过厨艺。"`],
        options: [{ id: 'a', label: data.hit ? '居然真行' : '收到，下架', hint: '' }],
      };
    },
    resolve(s, opt, extra, data) {
      if (data.hit) { story(s, '🌟', `"${data.concept}"成了爆款。`); awareAll(s, 0.08); return { lines: [], fx: [['good', '新品成了招牌，知名度 +8%，新鲜感还能持续一阵']] }; }
      s.policies = s.policies.filter((p) => p.name !== data.concept);
      story(s, '🫠', `"${data.concept}"翻车，默默下架。`);
      return { lines: [], fx: [['info', '新品已下架。试错成本：两天的额外食材。']] };
    },
  },

  // ===== 同行半价 =====
  price_war: {
    title: '对面挂横幅了',
    build(s, data) {
      const r = s.world.rivals.find((x) => x.id === data.rid);
      const p = mainProd(s);
      const pp = Math.round(r.price * (1 - r.promo.pct) * 10) / 10;
      const C = CATEGORIES[r.cat];
      const hisCost = C.baseCost * TIERS[r.tier].costMult * (r.costF || 1);
      s.events.tmp = { rid: r.id };
      return {
        speaker: { id: r.id, name: r.name, title: r.title, emoji: r.emoji, color: '#b00' },
        text: [`（${r.name}在对面拉起一条红横幅："${r.promo.label}，连搞 ${r.promo.until - s.day + 1} 天！"）`, `${r.name}：不好意思啊老板，我也是要吃饭的。`,
          `他的${C.name}现在卖 ${pp} 元。你卖 ${fmt(p.price)} 元。`,
          r.revealed ? `（你知道他的底：每份成本约 ${hisCost.toFixed(1)} 元，手头现金约 ${Math.round(r.cash)} 元——${pp < hisCost ? '他现在是卖一份亏一份' : '他还有得赚'}。）` : `（你不知道他的成本和家底。请他吃顿饭或者问问熟客，也许能打听到。）`],
        options: [
          { id: 'a', label: '跟！我也打六折，三天', hint: '保住客流，牺牲利润' },
          { id: 'b', label: '不降价，这三天加量/送小菜', hint: '每份成本 +0.6' },
          { id: 'c', label: '不动。相信回头客', hint: '可能流失一批价格敏感的客人' },
          { id: 'd', label: '过去找他谈谈', hint: '打开"对手"面板' },
        ],
        placeholder: '你打算怎么应对？',
      };
    },
    resolve(s, opt) {
      const r = s.world.rivals.find((x) => x.id === s.events.tmp.rid);
      if (opt === 'a') { addPolicy(s, { name: '应战·全场六折', kind: 'discount', until: s.day + 2, fx: { priceCut: { pct: 0.4 } }, note: '全场六折三天' }); story(s, '⚔️', `跟${r.name}打起了价格战。`); return { lines: [['me', '行，奉陪。']], fx: [['bad', '未来 3 天全场六折'], ['info', '比的是谁的现金先见底。']] }; }
      if (opt === 'b') { addPolicy(s, { name: '加量不加价（3 天）', kind: 'free_addon', until: s.day + 2, fx: { unitCost: 0.6, util: { worker: 0.3, neighbor: 0.22, student: 0.2, office: 0.1, commuter: 0.05, night: 0.1 }, sat: { worker: 0.05, neighbor: 0.04, student: 0.04 } }, note: '每份成本 +0.6' }); return { lines: [['me', '你降你的价，我加我的料。']], fx: [['info', '未来 3 天每份成本 +0.6，对看重分量的客人有吸引力']] }; }
      if (opt === 'd') return { lines: [], fx: [['info', '去"对手"面板和他谈。']], open: 'rivals' };
      story(s, '🧘', `${r.name}半价，你没跟。`);
      return { lines: [['me', '（深呼吸）我的客人，吃的是味道。']], fx: [['info', '价格敏感的客人会被拉走一批。能回来多少，取决于他的东西和你的东西到底差多少。']] };
    },
  },
  rival_sale: {
    title: '转让',
    when: (s, data) => { const r = s.world.rivals.find((x) => x.id === data.rid); return r && !r.alive && (!s.upgrades.stove || !s.upgrades.cooler); },
    build(s, data) {
      const r = s.world.rivals.find((x) => x.id === data.rid);
      const opts = [];
      if (!s.upgrades.stove) opts.push({ id: 'stove', label: '双灶（600 元，原价 1500）', hint: '出餐 +35%', disabled: s.cash < 600 });
      if (!s.upgrades.cooler) opts.push({ id: 'cooler', label: '保温箱+冰柜（350 元，原价 900）', hint: '报废减半', disabled: s.cash < 350 });
      opts.push({ id: 'c', label: '不需要', hint: '' });
      return {
        speaker: { id: r.id, name: r.name, title: r.title, emoji: r.emoji, color: '#666' },
        text: [`（${r.name}蹲在路边，面前摆着一堆设备，纸板上写着"转让"）`, r.type === 'kuozhang' ? '老板，集团战略调整，优化一批资产。便宜给你。' : '老板，不干了。这些你看看有没有用得上的，给钱就卖。'],
        options: opts,
      };
    },
    resolve(s, opt) {
      if (opt === 'stove') { buyAsset(s, 'up_stove', '二手双灶', 600, 0.6); s.upgrades.stove = true; return { lines: [['sys', '灶台上还贴着他的收款码，你撕了。']], fx: [['bad', '现金 −600'], ['good', '出餐速度 +35%']] }; }
      if (opt === 'cooler') { buyAsset(s, 'up_cooler', '二手保温箱+冰柜', 350, 0.6); s.upgrades.cooler = true; return { lines: [], fx: [['bad', '现金 −350'], ['good', '剩货报废减半']] }; }
      return { lines: [], fx: [] };
    },
  },
  revenge_report: {
    title: '有人举报了你',
    build(s, data) {
      const r = s.world.rivals.find((x) => x.id === data.rid);
      return { speaker: NPCS.zhou, text: [`你好，接到实名举报，说你这里使用问题原料。我们来取个样。`, `（不远处，${r ? r.name : '某人'}假装在看手机。）`], options: [{ id: 'a', label: '查吧', hint: '' }] };
    },
    resolve(s) {
      if (mainProd(s).tier === 'cheap') { cashMove(s, 'fine', '被举报：油品超期使用罚款', -800); repAll(s, -4); story(s, '🪃', '举报别人，结果自己也被举报，查出油没按时换，罚 800。'); return { lines: [['zhou', '料有票据，但这锅油明显超期使用了。罚款 800。']], fx: [['bad', '罚款 800，口碑 −4'], ['info', '回旋镖。']] }; }
      repAll(s, 2);
      return { lines: [['zhou', '合格。打扰了。'], ['sys', '围观的街坊："人家这是真金不怕火炼。"']], fx: [['good', '被查了个清白，口碑 +2']] };
    },
  },

  // ===== 最终挑战：美食节 =====
  festival: {
    title: '烟火美食节',
    build(s) {
      return {
        speaker: NPCS.fest,
        text: [`老板好！街道办通知：第 26 到 28 天，${s.world.districtName}举办"烟火气美食节"！`, `三天里整条街客流预计多六七成，所有摊位都可以参加"金锅铲"评选——评委是匿名的街坊、学生和上班族，看的是味道、价格实在、排队体验。`, `参评报名费 300，拿奖有 2000 奖金和一面锦旗。`],
        options: [
          { id: 'a', label: '报名参评（300 元）', hint: '第 28 天公布结果', disabled: s.cash < 300 },
          { id: 'b', label: '不参评，闷声做生意', hint: '客流照样会来' },
        ],
      };
    },
    resolve(s, opt) {
      if (opt === 'a') { cashMove(s, 'expense', '美食节报名费', -300); s.flags.festival = { joined: true }; }
      else s.flags.festival = { joined: false };
      for (const sid of s.world.spotOrder) addMod(s, { kind: 'traffic', spot: sid, mult: 1.65, from: 26, until: 28, label: '美食节' });
      story(s, '🎪', opt === 'a' ? '报名参加"金锅铲"评选。' : '没参加评选，专心做美食节的生意。');
      return { lines: [['fest', opt === 'a' ? '好嘞！祝老板拿奖！' : '也行，生意兴隆！']], fx: [['info', '第 26–28 天：全街区客流 +65%。对手们也会使出全力。提前想好备货和人手。']] };
    },
  },
  festival_result: {
    title: '金锅铲',
    build(s) {
      // 评分：玩家近三天的加权满意度与口碑 vs 对手口碑
      const days = s.reports.slice(-3);
      let satSum = 0, n = 0, lost = 0, served = 0;
      for (const r of days) { for (const g of SEG_IDS) { const x = r.segs[g]; if (x.sat != null) { satSum += x.sat * x.served; n += x.served; } } lost += r.balk + r.soldout; served += r.units; }
      const sat = n ? satSum / n : 0.5;
      const mine = sat * 100 * 0.6 + avgRep(s) * 0.4 - Math.min(12, 30 * lost / Math.max(1, lost + served));
      let best = { name: null, score: 0 };
      for (const r of s.world.rivals) {
        if (!r.alive) continue;
        const rs = avg(SEG_IDS, (g) => r.rep[g]) * 0.95 + (r.hype || 0) * 4;
        if (rs > best.score) best = { name: r.name, score: rs };
      }
      const win = mine >= best.score;
      s.flags.festival.win = win; s.flags.festival.mine = Math.round(mine); s.flags.festival.rival = best.name; s.flags.festival.rivalScore = Math.round(best.score);
      return {
        speaker: NPCS.fest,
        text: [`"金锅铲"评选结果出炉！`, `你的综合得分：${Math.round(mine)} 分（味道与实在 ${Math.round(sat * 100)}，口碑 ${Math.round(avgRep(s))}${lost > served * 0.2 ? '，排队/断货扣分' : ''}）。`,
          best.name ? `最强对手：${best.name}，${Math.round(best.score)} 分。` : '本届没有别的摊位参评。',
          win ? `恭喜老板！金锅铲是你的了！` : `本届金锅铲得主：${best.name}。老板别灰心，街坊的嘴才是最大的奖。`],
        options: [{ id: 'a', label: win ? '把锦旗挂最显眼的地方' : '明年再来', hint: '' }],
      };
    },
    resolve(s) {
      if (s.flags.festival.win) { cashMove(s, 'income', '金锅铲奖金', 2000); repAll(s, 5); story(s, '🏆', `拿下"金锅铲"（${s.flags.festival.mine} 分）。`); return { lines: [], fx: [['good', '奖金 +2000，口碑 +5']] }; }
      story(s, '🎗️', `"金锅铲"被${s.flags.festival.rival}拿走了（${s.flags.festival.rivalScore} 对 ${s.flags.festival.mine}）。`);
      return { lines: [], fx: [['info', '没拿奖。但这三天的营业额是实打实的。']] };
    },
  },
  big_order_result: {
    title: '团餐交付',
    build(s, data) {
      const E = ENTITY_TYPES[data.ent];
      return {
        speaker: { ...NPCS.org, name: `${E.name}的对接人` },
        text: data.ok ? [`${data.units} 份全部准时送到。`, `我们领导说下次活动还找你。尾款 ${data.amt} 元已结。`]
          : [`说好的 ${data.units} 份，只到了 ${data.delivered} 份。`, `我们几十号人等着吃饭。定金退回，另外按约定赔 300。以后不合作了。`],
        options: [{ id: 'a', label: data.ok ? '合作愉快' : '……对不起', hint: '' }],
      };
    },
    resolve(s, opt, extra, data) {
      const E = ENTITY_TYPES[data.ent];
      if (data.ok) { s.regulars[E.seg] += 8; awareAll(s, 0.04); story(s, '✅', `${E.name}的 ${data.units} 份团餐按时交付。`); return { lines: [], fx: [['good', `${SEGMENTS[E.seg].name}熟客 +8`]] }; }
      cashMove(s, 'fine', '团餐违约：退定金+赔偿', -(data.dep + 300)); s.rep[E.seg] = clamp(s.rep[E.seg] - 8, 0, 100);
      story(s, '❌', `${E.name}的团餐没交齐（${data.delivered}/${data.units}），退定金并赔 300。`);
      return { lines: [], fx: [['bad', `退定金 ${data.dep} + 赔偿 300`], ['bad', `${SEGMENTS[E.seg].name}口碑 −8`]] };
    },
  },
};

export function getEvent(id) { return EVENTS[id]; }

function buildScene(state, id, data) {
  const ev = EVENTS[id];
  const sc = ev.build(state, data || {});
  return { kind: 'event', id, data: data || {}, title: ev.title, speaker: sc.speaker, text: sc.text.filter(Boolean), options: sc.options, placeholder: sc.placeholder || '', free: !!sc.placeholder, custom: !!sc.custom };
}

// ---------- 早晨：取一个事件（最多 1 个互动事件）----------
export function morningEvent(state) {
  const day = state.day;
  const spot = state.world.spots[state.spotId];
  const t = state.world.truths;
  // 0. 强制停业
  if (state.flags.forcedClose === day) {
    state.flags.closedToday = state.slots.slice(); state.slots = [];
  }
  // 1. 动态条件事件（优先）
  const dyn = [];
  // 暴雨预警（预报）
  if (state.world.forecast[day] === 'storm' && state.flags.stormDay !== day) { state.flags.stormDay = day; dyn.push({ id: 'storm', pr: 9 }); }
  // 工地封顶公告
  if (t.site && state.spotId === 'site' && day === t.actualEnd - 1) dyn.push({ id: 'site_notice', pr: 10 });
  // 城管首次
  if (state.kind === 'stall' && spot.patrolDays.includes(weekdayOf(day)) && !state.permits[spot.id] && !state.flags.patrolMet && day >= 3) dyn.push({ id: 'chengguan', pr: 8 });
  // 烧心投诉
  const hb2 = state.history.slice(-2).reduce((a, h) => a + h.hb, 0);
  const u2 = state.history.slice(-2).reduce((a, h) => a + h.units, 0);
  if (hb2 >= 6 && hb2 >= u2 * 0.045 && (!state.flags.complaintDay || day - state.flags.complaintDay >= 6)) { state.events.tmp2 = { n: hb2 }; dyn.push({ id: 'complaint', pr: 11 }); }
  // 帮手加薪
  if (state.helpers > 0 && !state.flags.tempHelper && !state.flags.raiseAsked && state.flags.helperSince && day - state.flags.helperSince >= 5) { state.flags.raiseAsked = true; dyn.push({ id: 'helper_raise', pr: 6 }); }
  // 对手半价
  for (const r of rivalsAt(state)) {
    if (r.promo && r.promo.until >= day && r.promo.pct >= 0.25 && r.promoSeen !== r.promo.until && state.products.some((p) => p.cat === r.cat)) { r.promoSeen = r.promo.until; dyn.push({ id: 'price_war', pr: 9, data: { rid: r.id } }); break; }
  }
  // 团餐结果
  const bo = state.flags.bigOrder;
  if (bo && bo.day === day - 1 && !bo.done) {
    bo.done = true;
    const y = state.reports[state.reports.length - 1];
    const od = y && y.orders.find((o) => o.pid === bo.pid);
    const delivered = od ? od.delivered : 0;
    dyn.push({ id: 'big_order_result', pr: 12, data: { ok: !!(od && od.ok), units: bo.units, delivered, amt: od ? od.amt : 0, dep: bo.dep, ent: bo.ent } });
  }
  // 美食节结果
  if (day === DAYS_TOTAL && state.flags.festival && state.flags.festival.joined && !state.flags.festival.announced) { /* 结果在最后一天收摊后公布，见 nightEvent */ }

  // 2. 排期队列
  const due = state.events.queue.filter((q) => q.day <= day);
  const cands = [...dyn];
  for (const q of due) {
    const ev = EVENTS[q.id];
    if (!ev) continue;
    if (ev.when && !ev.when(state, q.data || {})) { q.drop = true; continue; }
    cands.push({ id: q.id, pr: 5 + (day - q.day) + (['franchise_runaway', 'hao_video', 'hao_after', 'weird_result', 'inspection'].includes(q.id) ? 6 : 0), data: q.data, q });
  }
  state.events.queue = state.events.queue.filter((q) => !q.drop);
  if (!cands.length) return null;
  cands.sort((a, b) => b.pr - a.pr);
  const pick = cands[0];
  if (pick.q) state.events.queue = state.events.queue.filter((q) => q !== pick.q);
  // 没选上的动态事件：能顺延的放回队列
  for (const c of cands.slice(1)) {
    if (!c.q && ['chengguan', 'helper_raise'].includes(c.id)) { if (c.id === 'helper_raise') state.flags.raiseAsked = false; }
    if (!c.q && c.id === 'big_order_result') state.events.queue.push({ day: day, id: c.id, data: c.data });
    if (!c.q && c.id === 'price_war') { const r = state.world.rivals.find((x) => x.id === c.data.rid); if (r) r.promoSeen = null; }
    if (!c.q && c.id === 'complaint') { /* 明天再说 */ }
  }
  state.events.seen[pick.id] = (state.events.seen[pick.id] || 0) + 1;
  return buildScene(state, pick.id, pick.data);
}

export function resolveEvent(state, scene, opt, extra) {
  const ev = EVENTS[scene.id];
  const res = ev.resolve(state, opt, extra, scene.data || {}) || { lines: [], fx: [] };
  res.fx = (res.fx || []).filter((x) => x && x[1]);
  if (res.next) {
    res.next = { kind: 'event', id: scene.id, data: scene.data, title: ev.title, speaker: res.next.speaker, text: res.next.text, options: res.next.options, placeholder: res.next.placeholder || '', free: !!res.next.placeholder };
  }
  return res;
}

// ---------- 每天开档前的自动处理（无交互）----------
export function preOpen(state) {
  const notes = [];
  const day = state.day;
  const spot = state.world.spots[state.spotId];
  const t = state.world.truths;
  // 城管巡查日
  if (state.kind === 'stall' && spot.patrolDays.includes(weekdayOf(day)) && !state.permits[spot.id] && state.flags.patrolMet && state.slots.length) {
    const first = state.slots[0];
    if (state.flags.patrolMode === 'dodge') { state.blockedSlots[first] = 'dodge'; notes.push({ icon: '🧢', text: `今天是巡查日，你按约定没出${first === 'morning' ? '早市' : '第一个时段'}。` }); }
    else if (state.flags.patrolMode === 'gamble') {
      if (rngFor(state.seed, 'patrol', day).chance(0.5)) { state.blockedSlots[first] = 'caught'; cashMove(state, 'fine', '占道经营罚款', -200); notes.push({ icon: '🧢', text: '老马的皮卡准时出现。罚款 200，第一个时段被请走了。老马："我说什么来着。"' }); state.stats.fines = (state.stats.fines || 0) + 1; }
      else notes.push({ icon: '🍀', text: '今天是巡查日，但皮卡没来。你赌赢了一次。' });
    }
  }
  // 工地封顶生效
  if (t.site && day === t.actualEnd && !state.flags.siteEnded) {
    state.flags.siteEnded = true;
    addMod(state, { kind: 'traffic', spot: 'site', seg: 'worker', mult: 0.2, label: '工地封顶' });
    addMod(state, { kind: 'traffic', spot: 'site', seg: 'commuter', mult: 0.7, label: '工地封顶' });
    if (state.spotId === 'site') { notes.push({ icon: '🏗️', text: '工地封顶了。塔吊停了，门口一下子冷清下来。' }); story(state, '🏗️', '工地封顶，工友们转场走了。'); }
  }
  // 考试周
  if (t.school && day === t.examStart) {
    addMod(state, { kind: 'traffic', spot: 'school', seg: 'student', mult: 0.45, until: day + t.examDays - 1, label: '月考' });
    if (state.spotId === 'school') notes.push({ icon: '📝', text: state.flags.examKnown ? '月考开始了。小满提醒过你。' : `今天怎么没什么学生？门卫大爷："月考，连考 ${t.examDays} 天。"` });
  }
  // 美食节开幕：对手齐出招
  if (day === 26 && !state.flags.festStarted) {
    state.flags.festStarted = true;
    for (const r of state.world.rivals) if (r.alive && !(r.truce && r.truce.until >= day)) { r.promo = { until: 28, pct: 0.15, label: '美食节特惠' }; r.promoSeen = 28; }
    notes.push({ icon: '🎪', text: '美食节开幕！整条街挂满了彩旗，对手们全都打出了"美食节特惠"。' });
  }
  // 临时工到期
  if (state.flags.tempHelper && day > state.flags.tempHelper.until) { state.helpers = Math.max(0, state.helpers - 1); state.flags.tempHelper = null; }
  return notes;
}

// 收摊后恢复被临时关掉的时段
export function postClose(state) {
  if (state.flags.closedToday) { state.slots = state.flags.closedToday; state.flags.closedToday = null; }
}

export function finalEvent(state) {
  if (state.day === DAYS_TOTAL && state.flags.festival && state.flags.festival.joined && !state.flags.festival.announced) {
    state.flags.festival.announced = true;
    return buildScene(state, 'festival_result', {});
  }
  return null;
}
