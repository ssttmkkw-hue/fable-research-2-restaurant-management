// 底部弹层：点子、家当、熟人、对手、账本、折腾（搬摊/开店/换品类/踩点/设置）
import { h, toast, money, signed, r1, openSheet, confirmSheet, badge } from './dom.js';
import { panoView, viewSummary, modeLabel, modeSheet } from './start.js';
import { AI, packIdea, ideaVctx } from '../ai/index.js';
import { SLOTS, SEGMENTS, SEG_IDS, CATEGORIES, CAT_IDS, UPGRADES, ENTITY_TYPES, TIERS, DAYS_TOTAL } from '../engine/data.js';
import * as G from '../engine/game.js';
import { evaluateProposal, applyProposal } from '../engine/ideas.js';
import { customerSummary } from '../engine/customers.js';
import { rivalCard, dealOptions, resolveDeal } from '../engine/rivals.js';
import { observe, lookAt, noteClue, dailyLook } from '../engine/observe.js';
import { catScoreAtSpot } from '../engine/world.js';

const item = (ic, title, sub, act) => h('div', { class: 'item' }, h('div', { class: 'ic' }, ic), h('div', { class: 'tx' }, h('b', null, title), sub ? h('small', null, sub) : null), act ? h('div', { class: 'act' }, act) : null);
const mini = (label, onclick, opts = {}) => h('button', { class: 'mini' + (opts.gray ? ' gray' : ''), disabled: !!opts.disabled, onclick, 'data-act': opts.act || null }, label);

export const panels = {
  // ---------------- 点子 ----------------
  ideas(App, refresh) {
    const s = App.state;
    s.flags.ideaHintSeen = true;
    let proposal = null; let src = 'local'; let busy = false; let lastText = '';
    const spot = s.world.spots[s.spotId];
    const C = CATEGORIES[s.products[0].cat];
    const ent = spot.entities.map((e) => ENTITY_TYPES[e]);
    const examples = [
      `跟${ent[0].name}谈合作，给他们的人专属优惠`, '收摊前一小时打折清货', '建个微信群，头天晚上接龙预订',
      `${SEGMENTS[ent[0].seg].name}来买免费加量`, '吃了烧心我包赔', `给${ent[1] ? ent[1].name : '附近单位'}送团餐`, '把进货单贴出来让大家看用的什么料', `出个${C.name}的怪味新品，搞点噱头`,
    ];
    openSheet('💡 想个点子', (body, api) => {
      const ta = h('textarea', { class: 'idea', id: 'idea-input', maxlength: '200', placeholder: '用大白话写：对谁？做什么？比如"下雨天给排队的人撑伞送热豆浆"' });
      ta.value = lastText;
      const out = h('div');
      const today = s.ideas.dayN && s.ideas.dayN.day === s.day ? s.ideas.dayN.n : 0;
      const go = async () => {
        const text = ta.value.trim();
        if (!text || busy) return;
        if (today >= 2) return toast('一天最多折腾两个新点子。脑子歇歇，明天再想。');
        busy = true; lastText = text; out.innerHTML = ''; out.appendChild(h('div', { class: 'muted', style: { padding: '8px 0' } }, '在小本本上算账……'));
        const r = await App.ask('idea_parse', packIdea(s, text), ideaVctx());
        src = r.src; busy = false;
        proposal = evaluateProposal(s, r.data, text);
        renderOut();
      };
      const renderOut = () => {
        out.innerHTML = '';
        if (!proposal) return;
        if (proposal.kind !== 'proposal') {
          out.appendChild(h('div', { class: 'propcard' }, h('h4', null, proposal.kind === 'reject' ? '🚫 这个不行' : proposal.kind === 'redirect' ? '👉 这事不在这儿办' : '🤔 再说具体点', ' ', badge(src)), h('div', null, proposal.text)));
          return;
        }
        out.appendChild(h('div', { class: 'propcard', id: 'proposal' },
          h('h4', null, `📝 ${proposal.title} `, badge(src)),
          proposal.pitch ? h('div', { class: 'muted' }, proposal.pitch) : null,
          proposal.cards.map((c) => h('div', { style: { marginTop: '6px' } },
            h('div', { class: 'kv' }, h('b', null, c.name), c.startTomorrow ? '（明天起生效）' : '', c.until ? `（持续 ${c.until} 天）` : ''),
            h('div', { class: 'kv' }, `启动 ${money(c.upfront || 0)} · 每天 ${money(c.daily || 0)}${c.perUnitText ? ' · ' + c.perUnitText : ''}`),
            c.effect ? h('div', { class: 'kv' }, '预期：' + c.effect) : null,
            (c.risks || []).map((x) => h('div', { class: 'kv', style: { color: '#9d2f25' } }, '代价/风险：' + x)))),
          proposal.pre.length ? proposal.pre.map((x) => h('div', { class: 'fx bad', style: { marginTop: '6px' } }, '还差：' + x)) : null,
          h('div', { class: 'muted', style: { marginTop: '6px' } }, '成本和效果由规则引擎核算；实际成效要看明天的小票。'),
          h('div', { class: 'btnrow', style: { marginTop: '8px' } },
            h('button', { class: 'btn small paper', onclick: () => { proposal = null; renderOut(); } }, '算了'),
            h('button', { class: 'btn small' + (proposal.ok ? '' : ' disabled'), id: 'btn-idea-go', onclick: () => {
              const r = applyProposal(s, proposal);
              if (r.ok) { s.ideas.dayN = { day: s.day, n: today + 1 }; App.save(); toast('就这么干！'); proposal = null; lastText = ''; api.refresh(); refresh && refresh(); }
            } }, '就这么干'))));
      };
      body.appendChild(h('div', { class: 'card' },
        h('div', { class: 'muted', style: { marginBottom: '6px' } }, '想到什么花样就写下来。能不能成、花多少、有什么代价——账本说了算，不是嘴说了算。'),
        ta,
        h('div', { class: 'examples' }, examples.slice(0, 6).map((x) => h('button', { onclick: () => { ta.value = x; } }, x))),
        h('div', { class: 'row' }, h('span', { class: 'grow muted' }, '由 ', badge(AI.mode === 'remote' ? 'ai' : 'local'), ' 理解你的话'), h('button', { class: 'btn small', id: 'btn-idea-parse', style: { width: 'auto', padding: '8px 18px' }, onclick: go }, '算算看')),
        out));
      renderOut();
      const pols = s.policies.filter((p) => !p.hidden);
      body.appendChild(h('div', { class: 'card' }, h('h3', null, `正在跑的（${pols.length}）`),
        pols.length ? pols.map((p) => item(p.src === 'idea' ? '💡' : p.src === 'promise' ? '🤝' : '📌', p.name, [p.note, p.until ? `到第 ${p.until} 天` : '长期', p.from > s.day ? `第 ${p.from} 天开始` : ''].filter(Boolean).join(' · '),
          p.fx && p.fx.order ? null : mini('停掉', () => confirmSheet('停掉这个？', p.src === 'promise' ? '这是你答应过别人的事。停掉等于食言，对方会记住。' : '停掉后效果立刻消失；已经花的钱不退。', '停掉', () => { G.removePolicy(s, p.id); App.save(); refresh && refresh(); panels.ideas(App, refresh); }), { gray: true }))) : h('div', { class: 'muted' }, '还没有任何活动。')));
    });
  },

  // ---------------- 家当 ----------------
  gear(App, refresh) {
    const s = App.state;
    openSheet('🛠️ 家当和人手', (body, api) => {
      const done = () => { App.save(); api.refresh(); refresh && refresh(); };
      body.appendChild(h('div', { class: 'card' }, h('h3', null, `设备（现金 ${money(s.cash)}）`),
        Object.values(UPGRADES).map((U) => item(U.emoji, `${U.name} ${money(U.cost)}`, U.desc + ` 不想要了能卖回 ${Math.round(U.resale * 100)}%。`,
          s.upgrades[U.id] ? h('span', { class: 'chip good' }, '已有') : mini('买', () => { const r = G.buyUpgrade(s, U.id); if (!r.ok) return toast(r.why); toast(`${U.name}到手`); done(); }, { disabled: s.cash < U.cost, act: 'buy-' + U.id })))));
      body.appendChild(h('div', { class: 'card' }, h('h3', null, '人手'),
        item('🧑‍🍳', `帮手 ×${s.helpers}`, `每人每天 ${money(s.helperWage)}，开不开张都要给。多一个人：出餐快六成，还能多撑一个时段。`,
          h('div', { class: 'row' }, s.helpers > 0 ? mini('辞一个', () => { G.fireHelper(s); toast('结了工钱，人走了。'); done(); }, { gray: true }) : null, mini('雇一个', () => { const r = G.hireHelper(s); if (!r.ok) return toast(r.why); done(); }, { act: 'hire' })))));
    });
  },

  // ---------------- 熟人 ----------------
  customers(App) {
    const s = App.state;
    if (!s.spotId) return;
    openSheet('👥 熟人和客群', (body) => {
      const list = customerSummary(s);
      body.appendChild(h('div', { class: 'card' }, h('h3', null, '记得你的人'),
        list.length ? list.map((c) => h('div', { class: 'item', style: { alignItems: 'flex-start' } },
          h('div', { class: 'avatar sm' }, c.emoji),
          h('div', { class: 'tx' },
            h('b', null, `${c.name} `, h('span', { class: 'tag' }, c.title), ' ', h('span', { class: 'hearts' }, c.aff >= 0 ? '❤️'.repeat(Math.min(5, Math.ceil(c.aff / 12))) || '🤍' : '💢'.repeat(Math.min(5, Math.ceil(-c.aff / 15))))),
            c.memory.map((m) => h('small', null, `· ${m.text}`)),
            c.promises.map((p) => h('small', { style: { color: '#b3412f' } }, `🤝 你答应过：${p}`))))) : h('div', { class: 'muted' }, '还没有谁记住你。开几天张就有了。')));
      const aw = s.aware[s.spotId] || {};
      body.appendChild(h('div', { class: 'card' }, h('h3', null, `在${s.world.spots[s.spotId].name}，各路人怎么看你`),
        h('table', { class: 'tbl' }, h('tr', null, h('th', null, '客群'), h('th', null, '熟客'), h('th', null, '口碑'), h('th', null, '知道你')),
          SEG_IDS.map((g) => h('tr', null, h('td', null, `${SEGMENTS[g].emoji} ${SEGMENTS[g].name}`), h('td', null, String(Math.round(s.regulars[g]))), h('td', null, String(Math.round(s.rep[g]))), h('td', null, Math.round((aw[g] ?? 0.3) * 100) + '%')))),
        h('div', { class: 'muted', style: { marginTop: '6px' } }, SEG_IDS.slice(0, 4).map((g) => h('div', null, `${SEGMENTS[g].emoji} ${SEGMENTS[g].desc}`)))));
    });
  },

  // ---------------- 对手 ----------------
  rivals(App, refresh) {
    const s = App.state;
    openSheet('🥊 同行', (body, api) => {
      const cards = s.world.rivals.map((r) => ({ r, c: rivalCard(s, r) })).sort((a, b) => (b.c.here ? 1 : 0) - (a.c.here ? 1 : 0));
      if (!cards.length) body.appendChild(h('div', { class: 'card' }, '这片街区暂时没有同行。'));
      const result = h('div');
      body.appendChild(result);
      for (const { r, c } of cards) {
        const used = s.flags.dealDay === s.day;
        body.appendChild(h('div', { class: 'card', style: c.alive ? null : { opacity: '.55' } },
          h('div', { class: 'row' }, h('div', { class: 'avatar sm' }, c.emoji), h('div', { class: 'grow' }, h('b', null, `${c.name} `), h('span', { class: 'tag' }, c.title), h('div', { class: 'muted' }, c.intro)), c.here ? h('span', { class: 'chip bad' }, '就在你旁边') : h('span', { class: 'chip' }, c.spot)),
          c.alive ? h('div', { class: 'row wrap', style: { marginTop: '6px' } },
            h('span', { class: 'chip' }, `${c.catName} ¥${c.price}`),
            c.promo ? h('span', { class: 'chip bad' }, `🔥${c.promo.label} ¥${c.promo.price}（到第 ${c.promo.until} 天）`) : null,
            h('span', { class: 'chip' }, `日销约 ${c.sold || '？'}`), h('span', { class: 'chip' }, `用料 ${c.tier}`),
            c.revealed ? h('span', { class: 'chip ' + (c.profit >= 0 ? 'good' : 'bad') }, `日赚约 ${signed(c.profit)}`) : null,
            c.outlets > 1 ? h('span', { class: 'chip info' }, `${c.outlets} 个摊`) : null,
            c.truce ? h('span', { class: 'chip good' }, `🤝 休战到第 ${c.truce} 天`) : null,
            h('span', { class: 'chip' }, c.relation >= 20 ? '🙂 关系不错' : c.relation <= -20 ? '😠 有过节' : '😐 不熟')) : h('div', { class: 'chip', style: { marginTop: '6px' } }, '已经收摊不干了'),
          c.log.length ? h('div', { class: 'muted', style: { marginTop: '4px' } }, c.log.map((l) => h('div', null, '· ' + (l.text || l)))) : null,
          c.alive && c.here ? h('div', { class: 'opts', style: { marginTop: '8px' } }, dealOptions(s, r).map((o) => h('button', { class: 'opt' + (used ? ' disabled' : ''), 'data-deal': o.id, onclick: () => {
            const res = resolveDeal(s, r, o.id); s.flags.dealDay = s.day; App.save();
            api.refresh(); refresh && refresh();
            openSheet(`和${r.name}`, (b2) => {
              b2.appendChild(h('div', { class: 'card' }, (res.lines || []).map(([who, t]) => h('div', { class: 'newsline' }, who === 'sys' ? t : who === 'me' ? `你：${t}` : `${r.emoji} ${r.name}：${t}`)), (res.fx || []).map(([k, t]) => h('div', { class: 'fx ' + k, style: { marginTop: '6px' } }, t))));
            });
          } }, h('b', null, o.label), h('small', null, o.hint)))) : null,
          c.alive && c.here && used ? h('div', { class: 'muted' }, '今天已经找过人了，明天再说。') : null));
      }
    });
  },

  // ---------------- 账本 ----------------
  ledger(App) {
    const s = App.state;
    if (!s.spotId) return;
    openSheet('📒 账本', (body, api) => {
      const done = () => { App.save(); api.refresh(); if (s.phase === 'prep') App.prep(); panels.ledger(App); };
      const room = G.loanRoom(s);
      const assets = s.assets.map((a) => h('div', { class: 'ln' }, h('span', null, `${a.name}（买价 ${money(a.cost)}）`), h('span', { class: 'num' }, money(a.cost * a.resale))));
      const lnr = (a, b, cls = '') => h('div', { class: 'ln ' + cls }, h('span', null, a), h('span', { class: 'num' }, b));
      body.appendChild(h('div', { class: 'receipt', style: { marginTop: '8px' } },
        h('h3', null, '身家'),
        lnr('现金', money(s.cash)), lnr('存货（按成本）', money(G.inventoryValue(s))),
        h('div', { class: 'ln s' }, h('span', null, '设备（现在卖能卖多少）'), h('span', null, money(G.assetResale(s)))), assets.map((x) => { x.classList.add('s'); return x; }),
        s.debt.family ? lnr('欠家里', money(-s.debt.family)) : null, s.debt.online ? lnr('欠"秒到贷"（日息 0.6%）', money(-s.debt.online)) : null, s.debt.cousin ? lnr('欠表哥（日息 0.3%）', money(-s.debt.cousin)) : null,
        s.prepaid.balance > 0 ? lnr('储值卡里客人的钱（负债）', money(-s.prepaid.balance)) : null,
        h('hr', { class: 'dash' }), h('div', { class: 'total' }, h('span', null, '净身家'), h('span', { class: 'v num' }, money(G.netWorth(s)))),
        h('div', { class: 'ln s' }, h('span', null, `起步 ¥10,000 · 累计净利 ${signed(s.history.reduce((a, x) => a + x.profit, 0))}`))));
      body.appendChild(h('div', { class: 'card' }, h('h3', null, '借钱 / 还钱'),
        item('🧧', '家里', room.family > 0 ? `免息，只能开一次口，最多 ${money(room.family)}。` : `已经借过了。还欠 ${money(s.debt.family)}。`,
          h('div', { class: 'row' }, room.family > 0 ? [3000, 8000].map((a) => mini(`借${a / 1000}千`, () => { G.takeLoan(s, 'family', a); done(); })) : null, s.debt.family > 0 && s.cash > 0 ? mini('还', () => { G.repayLoan(s, 'family', Math.min(s.debt.family, 2000)); done(); }, { gray: true }) : null)),
        item('📱', '"秒到贷"', `日息 0.6%（一个月 ≈ 20%）。额度还剩 ${money(room.online)}。`,
          h('div', { class: 'row' }, room.online >= 3000 ? mini('借3千', () => { G.takeLoan(s, 'online', 3000); done(); }) : null, s.debt.online > 0 && s.cash > 0 ? mini('还', () => { G.repayLoan(s, 'online', Math.min(s.debt.online, 3000)); done(); }, { gray: true }) : null)),
        s.debt.cousin > 0 ? item('😎', '表哥', `还欠 ${money(s.debt.cousin)}，日息 0.3%。`, s.cash > 0 ? mini('还', () => { G.repayLoan(s, 'cousin', Math.min(s.debt.cousin, 5000)); done(); }, { gray: true }) : null) : null));
      const H = s.history.slice().reverse();
      body.appendChild(h('div', { class: 'card' }, h('h3', null, '每天的账'),
        H.length ? h('table', { class: 'tbl' }, h('tr', null, h('th', null, '天'), h('th', null, '卖出'), h('th', null, '营业额'), h('th', null, '倒掉'), h('th', null, '净利'), h('th', null, '现金')),
          H.map((x) => h('tr', null, h('td', null, `${x.day}`), h('td', null, String(x.units)), h('td', null, String(x.revenue)), h('td', null, String(Math.round(x.waste))), h('td', { class: x.profit >= 0 ? 'pos' : 'neg' }, signed(x.profit)), h('td', null, String(x.cash))))) : h('div', { class: 'muted' }, '还没开张。')));
    });
  },

  // ---------------- 折腾 ----------------
  more(App, refresh) {
    const s = App.state;
    openSheet('🧭 折腾', (body, api) => {
      const spot = s.world.spots[s.spotId];
      const done = (msg) => { for (const p of s.products) p.stock = G.suggestStock(s, p); App.save(); if (msg) toast(msg); api.close(); refresh && refresh(); };
      // 踩点 + 搬摊
      dailyLook(s);
      body.appendChild(h('div', { class: 'card' }, h('h3', null, '🚚 换个地方'),
        h('div', { class: 'muted' }, `搬一次 ¥150。熟客基本带不走，口碑从头攒。${s.kind === 'shop' ? '你现在有店面，得先退店。' : ''}`),
        s.world.spotOrder.filter((id) => id !== s.spotId).map((id) => {
          const sp = s.world.spots[id];
          const seen = Object.keys(s.observe.seen || {}).filter((k) => k.startsWith(id + ':')).length;
          return item(sp.emoji, `${sp.name}（${sp.dir}边）`, `${sp.look} 你蹲过 ${seen} 个时段。`,
            h('div', { class: 'row' }, mini('去看看', () => { api.close(); panels.scout(App, id, refresh); }, { gray: true }),
              mini('搬过去', () => confirmSheet(`搬到${sp.name}？`, `搬摊费 ¥150。熟客只跟来一成，口碑向"没人认识你"回落一半。${catScoreAtSpot(s.products[0].cat, sp) <= 0 ? '⚠ 那边开放的时段没人吃你卖的东西。' : ''}`, '搬', () => { const r = G.moveSpot(s, id); if (!r.ok) return toast(r.why); done(`搬到了${sp.name}`); }), { disabled: s.kind === 'shop' })));
        })));
      // 店面
      const q = G.shopQuote(s);
      body.appendChild(h('div', { class: 'card' }, h('h3', null, '🏠 店面'),
        s.kind === 'shop'
          ? item('🏪', `${s.shop.grade === 'flagship' ? '旗舰店' : '小店'} · 日租 ${money(s.shop.rent)}`, '退店：押金全退，装修只能折回一个零头。', mini('退店', () => confirmSheet('把店退了？', '押金拿回来，装修基本打水漂。回到小摊。', '退', () => { const r = G.closeShop(s); done(`退店，拿回 ${money(r.back)}`); }), { gray: true }))
          : item('🏪', `在${spot.name}盘一间小店`, `押金 ${money(q.deposit)}（可退）+ 装修 ${money(q.decor)}（基本沉没）= ${money(q.upfront)}；之后每天房租 ${money(q.rent)}，不开门也要交。好处：不怕城管、不怕雨、能坐下吃、多一个时段的人手效率。`,
            mini('盘下来', () => confirmSheet('盘店', h('div', null, `一次性掏 ${money(q.upfront)}，以后每天固定多出 ${money(q.rent)} 房租。`, h('br'), `按你现在每份赚的钱，光房租每天就要多卖 ${(() => { const pv = G.planPreview(s); const m = pv.prods[0].margin; return m > 0 ? Math.ceil(q.rent / m) : '∞'; })()} 份。`), '盘！', () => { const r = G.openShop(s, 'small'); if (!r.ok) return toast(r.why); done('有店了！'); }), { disabled: s.cash < q.upfront }))));
      // 品类
      body.appendChild(h('div', { class: 'card' }, h('h3', null, '🔁 换一样卖 / ➕ 加一样'),
        h('div', { class: 'muted' }, '换：旧设备五折回收，手艺从头练，熟客走一半。加：最多同时卖两样，共用你的人手和时段。'),
        CAT_IDS.filter((c) => !s.products.some((p) => p.cat === c)).map((c) => {
          const C = CATEGORIES[c];
          const bad = catScoreAtSpot(c, spot) <= 0;
          return item(C.emoji, `${C.name} · 设备 ${money(C.setup)}`, C.blurb + (bad ? ' ⚠这里开放的时段没人吃这个。' : ''),
            h('div', { class: 'row' }, mini('换成它', () => confirmSheet(`改卖${C.name}？`, `设备 ${money(C.setup)}。旧设备五折卖掉，熟客走一半。`, '换', () => { const r = G.switchCategory(s, c, 'replace'); if (!r.ok) return toast(r.why); done(`改卖${C.name}了`); }), { gray: true, disabled: s.cash < C.setup || bad }),
              s.products.length < 2 ? mini('加上它', () => { const r = G.switchCategory(s, c, 'add'); if (!r.ok) return toast(r.why); done(`加了${C.name}`); }, { disabled: s.cash < C.setup || bad }) : null));
        })));
      body.appendChild(h('div', { class: 'card' }, h('h3', null, '⚙️ 其他'),
        item('🤖', 'AI 模式', modeLabel(), mini('看看', () => modeSheet(), { gray: true })),
        item('💾', '存档', '每一步都自动存在这台手机的浏览器里。', mini('回标题', () => { App.save(); api.close(); App.title(); }, { gray: true })),
        item('🏳️', '不干了', `第 ${s.day} 天收摊。及时止损也是一种结局。`, mini('收摊', () => confirmSheet('真的不干了？', '把车和设备折价卖掉，这一局按现在的身家结算。', '不干了', () => App.quit()), { gray: true }))));
    });
  },

  // 去别的点位踩点（每天 1 次免费蹲点）
  scout(App, spotId, refresh) {
    const s = App.state;
    let slot = 'noon';
    openSheet('🔭 踩点', (body, api) => {
      const seen = !!(s.observe.seen || {})[spotId + ':' + slot];
      const view = seen ? lookAt(s, spotId, slot) : null;
      body.appendChild(h('div', { class: 'slot-tabs', style: { marginTop: '4px' } }, SLOTS.map((S) => h('button', { class: S.id === slot ? 'on' : '', style: { color: S.id === slot ? null : '#3a2a1c', borderColor: '#cdb98f' }, onclick: () => { slot = S.id; api.refresh(); } }, `${S.icon}${S.name}${(s.observe.seen || {})[spotId + ':' + S.id] ? '✓' : ''}`))));
      body.appendChild(panoView(s, spotId, slot, view, {
        look: () => { if (s.observe.left <= 0) return toast('今天已经溜达过了，明天再来。'); observe(s, spotId, slot); App.save(); api.refresh(); },
        lookLabel: s.observe.left > 0 ? '花点时间蹲一会儿（今天还能蹲 1 次）' : '今天没空了',
        clue: (c) => { noteClue(s, c); App.save(); toast(`${c.title}：${c.text}`, 5000); },
      }));
      if (view) body.appendChild(h('div', { class: 'card' }, viewSummary(view)));
      const notes = s.observe.notes.filter((n) => n.id.startsWith(spotId + ':'));
      if (notes.length) body.appendChild(h('div', { class: 'card' }, h('h3', null, '小本本'), notes.map((n) => h('div', { class: 'newsline' }, h('b', null, `${n.icon} ${n.title}：`), n.text))));
    }, { onClose: () => refresh && refresh() });
  },

  dropProduct(App, idx, refresh) {
    const s = App.state; const C = CATEGORIES[s.products[idx].cat];
    confirmSheet(`不卖${C.name}了？`, '设备五折卖掉。', '不卖了', () => { const r = G.dropProduct(s, idx); if (!r.ok) return toast(r.why); App.save(); refresh && refresh(); });
  },
};
void TIERS; void DAYS_TOTAL; void r1;
