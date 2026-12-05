// 标题 → 开场 → "镜头转一圈"观察 → 选址选品开张
import { h, toast, openSheet, money } from './dom.js';
import { sky, sun, buildings, ground, walkers, legend } from './pano.js';
import { AI, setMode } from '../ai/index.js';
import { SLOTS, SEGMENTS, CATEGORIES, CAT_IDS, START_CASH, DAYS_TOTAL, WEEKDAY_NAMES, LIVING_COST } from '../engine/data.js';
import { observe, lookAt, noteClue } from '../engine/observe.js';
import { catScoreAtSpot } from '../engine/world.js';

export function modeLabel() {
  return AI.mode === 'remote' ? `🤖 真实 AI（${AI.model || AI.provider || '已连接'}）` : '⚙️ 本地模拟';
}
export function modeSheet(onChange) {
  openSheet('AI 模式', (body, api) => {
    body.appendChild(h('div', { class: 'card' },
      h('h3', null, '现在是：' + modeLabel()),
      h('div', { class: 'muted', style: { marginBottom: '8px' } }, '经济结算（客流、成本、利润、熟客）永远由本地规则引擎计算，两种模式下完全一致。区别只在"人说的话"和"理解你说的话"：'),
      h('div', { class: 'note' }, h('b', null, '⚙️ 本地模拟：'), '角色台词来自预写的台词库，自由输入由关键词规则解析。不联网、不花钱。带这个标记的内容都不是大模型写的。'),
      h('div', { class: 'note' }, h('b', null, '🤖 真实 AI：'), '顾客/对手/盘哥的回应、自由点子的理解、群聊八卦由大模型生成；数字仍由引擎提供并校验，模型编不出账本上没有的数。'),
      AI.available
        ? h('div', { class: 'btnrow', style: { marginTop: '10px' } },
          h('button', { class: 'btn small ' + (AI.mode === 'local' ? '' : 'paper'), onclick: () => { setMode('local'); api.close(); onChange && onChange(); } }, '用本地模拟'),
          h('button', { class: 'btn small ' + (AI.mode === 'remote' ? '' : 'paper'), onclick: () => { setMode('remote'); api.close(); onChange && onChange(); } }, '用真实 AI'))
        : h('div', { class: 'muted', style: { marginTop: '8px' } }, '服务端没有配置模型密钥，所以只能用本地模拟。配置方法见 README（密钥只放服务器环境变量，不进前端）。')));
  });
}

// ---------------- 标题 ----------------
export function titleScreen(App) {
  const save = App.peekSave();
  const seedInput = h('input', { type: 'text', inputmode: 'numeric', placeholder: '随机', maxlength: '9' });
  const modeEl = h('b', null, modeLabel());
  const start = () => {
    const v = seedInput.value.trim();
    const seed = /^\d+$/.test(v) ? Number(v) : Math.floor(Math.random() * 900000) + 100000;
    const go = () => { App.clearSave(); App.newGame(seed); };
    if (save && save.phase !== 'ended' && save.day > 0) {
      openSheet('开新的一局？', (body, api) => {
        body.appendChild(h('div', { class: 'card' }, `你还有一局开到第 ${save.day} 天的存档。开新局会覆盖它。`));
        body.appendChild(h('div', { class: 'btnrow' }, h('button', { class: 'btn paper', onclick: () => api.close() }, '算了'), h('button', { class: 'btn', onclick: () => { api.close(); go(); } }, '开新局')));
      });
    } else go();
  };
  return h('div', { class: 'screen' },
    h('div', { class: 'title-wrap' },
      h('div', { class: 'neon' }, '老板，', h('br'), '不烧心！', h('small', null, '一个 AI 小摊经营喜剧')),
      h('div', { class: 'cart-art' }, '🛺'),
      h('div', { class: 'title-sub' }, `一万块，一辆三轮车，${DAYS_TOTAL} 天。`, h('br'), '选址、定价、备货、应付奇葩——', h('br'), '然后被直播间的盘哥当众算账。'),
      h('div', { style: { width: '100%', maxWidth: '300px' } },
        h('button', { class: 'btn', id: 'btn-new', onclick: start }, '开始摆摊'),
        save && save.phase !== 'ended' && save.phase !== 'setup' ? h('button', { class: 'btn ghost', id: 'btn-continue', style: { marginTop: '10px' }, onclick: () => App.resume() }, `继续上次（第 ${save.day} 天 · ${money(save.cash)}）`) : null,
        save && save.phase === 'ended' ? h('button', { class: 'btn ghost', style: { marginTop: '10px' }, onclick: () => App.resume() }, '看上一局的结局') : null),
      h('div', { class: 'seedrow' }, '街区编号', seedInput, h('span', { class: 'lightmuted' }, '同编号 = 同一条街')),
      h('div', { class: 'lightmuted', style: { marginTop: '6px', fontSize: '12px' } }, '一局约 20–30 分钟 · 每一步自动存档，随时可以关掉'),
      h('div', { class: 'modebar', onclick: () => modeSheet(() => { modeEl.textContent = modeLabel(); }) }, 'AI 模式：', modeEl, ' ›')));
}

// ---------------- 开场 ----------------
export function introScreen(App) {
  const s = App.state;
  const msgs = [
    ['sys', `${s.world.districtName}，周一，早上六点。`],
    ['npc', '老妈', '工作说辞就辞？行。卡里那一万是你全部家当，折腾完了就回来考编。'],
    ['npc', '表哥大强', '摆摊？格局小了！要干就干旗舰店，梭哈是一种智慧！'],
    ['me', '……我先摆四个礼拜试试。'],
    ['npc', '房东（微信）', `提醒一下，合租那间的房租加上你自己吃饭，一天摊下来 ${LIVING_COST} 块。摆不摆摊都照收哈 🌹`],
    ['npc', '盘哥（直播间）', '新老板是吧？先别讲故事。来，镜头举高，原地转一圈——让我看看你打算把摊支在哪。'],
    ['sys', `你有 ${s.observe.left} 次蹲点观察的机会。人多的地方不一定好卖，看清楚谁在路过、谁在找吃的、谁已经在这儿卖了。`],
  ];
  const dlg = h('div', { class: 'dlg' });
  msgs.forEach((m, i) => {
    const el = m[0] === 'sys' ? h('div', { class: 'msg sys' }, m[1]) : m[0] === 'me' ? h('div', { class: 'msg me' }, m[1]) : h('div', { class: 'msg npc' }, h('span', { class: 'who' }, m[1]), m[2]);
    el.style.animationDelay = (i * 0.35) + 's'; el.style.animationFillMode = 'both';
    dlg.appendChild(el);
  });
  return h('div', { class: 'screen' },
    h('div', { class: 'scroll', style: { paddingTop: '28px' } }, dlg),
    h('div', { class: 'foot' }, h('button', { class: 'btn', id: 'btn-intro', onclick: () => App.observe() }, '举起手机，转一圈')));
}

// ---------------- 观察 ----------------
function eatingWord(view) {
  const eat = view.crowd.reduce((a, c) => a + c.eating, 0);
  const r = view.total > 0 ? eat / view.total : 0;
  if (view.total <= 0) return '';
  if (r < 0.14) return '几乎没人停下来看吃的，都在低头赶路。';
  if (r < 0.3) return '少数人在东张西望找吃的。';
  if (r < 0.5) return '不少人在找地方吃饭。';
  return '大半的人都在找吃的。';
}

// 街景面板。view=null 表示这个时段还没蹲过点。
export function panoView(state, spotId, slotId, view, handlers = {}) {
  const spot = state.world.spots[spotId];
  const order = state.world.spotOrder;
  const pano = h('div', { class: 'pano' }, sky(slotId), sun(slotId), buildings(spotId), ground());
  pano.appendChild(h('div', { class: 'label' }, `${spot.emoji} ${spot.name}`));
  pano.appendChild(h('div', { class: 'compass' }, order.map((id) => (id === spotId ? h('b', null, state.world.spots[id].dir) : h('span', null, state.world.spots[id].dir)))));
  if (handlers.turn) {
    pano.appendChild(h('button', { class: 'arrow l', 'aria-label': '向左转', onclick: () => handlers.turn(-1) }, '‹'));
    pano.appendChild(h('button', { class: 'arrow r', 'aria-label': '向右转', onclick: () => handlers.turn(1) }, '›'));
    let x0 = null;
    pano.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    pano.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) handlers.turn(dx < 0 ? 1 : -1); x0 = null; }, { passive: true });
  }
  if (!view) {
    pano.appendChild(h('div', { style: { position: 'absolute', inset: '0', background: 'rgba(20,24,38,.55)', backdropFilter: 'blur(2px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#fff', gap: '8px', zIndex: '4' } },
      h('div', { style: { fontSize: '30px' } }, '🔭'),
      h('div', null, `还没在${SLOTS.find((x) => x.id === slotId).name}来这儿蹲过`),
      handlers.look ? h('button', { class: 'btn small', id: 'btn-look', style: { width: 'auto', padding: '8px 18px' }, onclick: handlers.look }, handlers.lookLabel || '蹲点看看（用 1 次机会）') : null));
    return pano;
  }
  for (const w of walkers(view.crowd, slotId, state.seed + spotId.length)) pano.appendChild(w);
  const rv = view.rivals.find((r) => r.open);
  if (rv) pano.appendChild(h('div', { class: 'rivalstall' }, rv.catEmoji, h('small', null, `${rv.name} ¥${rv.price}`)));
  const pos = [[16, 96], [62, 120], [36, 150], [80, 92]];
  view.clues.forEach((c, i) => {
    const seen = state.observe.notes.some((n) => n.id === c.id);
    const hot = h('button', { class: 'hot' + (seen ? ' seen' : ''), style: { left: pos[i % 4][0] + '%', bottom: pos[i % 4][1] + 'px' }, 'aria-label': c.title, onclick: () => { hot.classList.add('seen'); handlers.clue && handlers.clue(c); } }, c.icon);
    pano.appendChild(hot);
  });
  return pano;
}

export function viewSummary(view) {
  if (view.closed) return h('div', { class: 'note' }, '这个时段这里不让摆摊，也没什么人。');
  return h('div', { class: 'note' },
    h('b', null, `${view.word}，目测 ${view.total.toLocaleString('en-US')} 人上下。`), ' ',
    view.crowd.slice(0, 4).map((c) => `${SEGMENTS[c.seg].emoji}${SEGMENTS[c.seg].name}约${c.n}`).join(' · '), '。', eatingWord(view),
    view.rivals.length ? ` 同行：${view.rivals.map((r) => `${r.name}（${r.catName} ¥${r.price}${r.open ? '' : '，这会儿没出摊'}）`).join('、')}。` : ' 这个点没看到同行。',
    ` 摊位费 ¥${view.fee}/时段。`);
}

export function observeScreen(App) {
  const s = App.state;
  const ob = s.observe;
  ob.cur = ob.cur || { spot: s.world.spotOrder[0], slot: 'noon' };
  ob.seen = ob.seen || {};
  if (ob.step === 'choose') return chooseScreen(App);
  const root = h('div', { class: 'screen' });
  const render = () => {
    root.innerHTML = '';
    const { spot, slot } = ob.cur;
    const seen = !!ob.seen[spot + ':' + slot];
    const view = seen ? lookAt(s, spot, slot) : null;
    const turn = (d) => { const o = s.world.spotOrder; ob.cur.spot = o[(o.indexOf(spot) + d + o.length) % o.length]; render(); };
    const look = () => { if (ob.left <= 0) return toast('观察机会用完了。该做决定了。'); observe(s, spot, slot); App.save(); render(); };
    const clue = (c) => { noteClue(s, c); App.save(); openSheet(`${c.icon} ${c.title}`, (b) => b.appendChild(h('div', { class: 'card' }, c.text, h('div', { class: 'muted', style: { marginTop: '6px' } }, '已记进小本本。')))); };
    const spotObj = s.world.spots[spot];
    const scroll = h('div', { class: 'scroll' },
      h('div', { class: 'row', style: { color: '#fbeed3', marginBottom: '8px' } },
        h('div', { class: 'grow' }, h('b', { style: { fontSize: '17px' } }, `${s.world.districtName} · 踩点`), h('div', { class: 'lightmuted' }, '左右转看四个方向；每蹲一个时段用 1 次机会')),
        h('span', { class: 'chip on', id: 'looks-left' }, `🔭 剩 ${ob.left} 次`)),
      panoView(s, spot, slot, view, { turn, look, clue }),
      h('div', { class: 'slot-tabs' }, SLOTS.map((S) => h('button', { class: S.id === slot ? 'on' : '', 'data-slot': S.id, onclick: () => { ob.cur.slot = S.id; render(); } }, `${S.icon} ${S.name}`, ob.seen[spot + ':' + S.id] ? ' ✓' : ''))),
      legend(),
      h('div', { class: 'card' },
        h('h3', null, `${spotObj.emoji} ${spotObj.name}（${spotObj.dir}边）`),
        h('div', { class: 'muted' }, spotObj.look),
        view ? viewSummary(view) : h('div', { class: 'note' }, '没蹲过的时段，只能靠猜。'),
        view && view.clues.length ? h('div', { class: 'muted' }, `画面里有 ${view.clues.length} 个发光的小圆点，点开看看。`) : null),
      ob.notes.length ? h('div', { class: 'card' }, h('h3', null, `📓 小本本（${ob.notes.length}）`), ob.notes.slice(-6).reverse().map((n) => h('div', { class: 'newsline' }, h('b', null, `${n.icon} ${n.title}：`), n.text))) : null);
    root.appendChild(scroll);
    const seenCount = Object.keys(ob.seen).length;
    root.appendChild(h('div', { class: 'foot' }, h('button', { class: 'btn' + (seenCount === 0 ? ' disabled' : ''), id: 'btn-choose', onclick: () => { ob.step = 'choose'; App.save(); App.observe(); } }, ob.left > 0 ? `看够了，去选址（还剩 ${ob.left} 次没用）` : '看完了，去选址')));
  };
  render();
  return root;
}

// ---------------- 选址 + 选品 + 预估 ----------------
function chooseScreen(App) {
  const s = App.state; const ob = s.observe;
  ob.pick = ob.pick || { spot: null, cat: null, guess: 60 };
  const root = h('div', { class: 'screen' });
  const render = () => {
    root.innerHTML = '';
    const P = ob.pick;
    const spots = s.world.spotOrder.map((id) => {
      const sp = s.world.spots[id];
      const views = Object.keys(ob.seen).filter((k) => k.startsWith(id + ':')).map((k) => lookAt(s, id, k.split(':')[1]));
      return h('button', { class: 'catcard' + (P.spot === id ? ' on' : ''), 'data-spot': id, onclick: () => { P.spot = id; if (P.cat && catScoreAtSpot(P.cat, sp) <= 0) P.cat = null; render(); } },
        h('div', { class: 'row' }, h('span', { class: 'e' }, sp.emoji), h('span', { class: 'n' }, sp.name), h('span', { class: 'tag' }, sp.dir + '边')),
        h('div', { class: 's' }, views.length ? views.map((v) => `${SLOTS.find((x) => x.id === v.slotId).name}${v.closed ? '不开' : '≈' + v.total + '人'}`).join('，') : '没蹲过，两眼一抹黑'),
        h('div', { class: 's' }, `摊位费 ¥${Math.min(...sp.fee.filter((x, i) => !sp.closedSlots.includes(SLOTS[i].id)))}–${Math.max(...sp.fee)}/时段`));
    });
    const sp = P.spot ? s.world.spots[P.spot] : null;
    const cats = CAT_IDS.map((id) => {
      const C = CATEGORIES[id];
      const bad = sp && catScoreAtSpot(id, sp) <= 0;
      const rival = sp ? s.world.rivals.find((r) => r.alive && r.spotId === P.spot && r.cat === id) : null;
      return h('button', { class: 'catcard' + (P.cat === id ? ' on' : '') + (bad ? ' warn' : ''), 'data-cat': id, onclick: () => { if (bad) return toast(`${sp.name}开放的时段没人吃${C.name}。`); P.cat = id; render(); } },
        h('div', { class: 'row' }, h('span', { class: 'e' }, C.emoji), h('span', { class: 'n' }, C.name)),
        h('div', { class: 's' }, `设备 ${money(C.setup)} · 行情 ¥${C.refPrice} · 成本约 ¥${C.baseCost}`),
        h('div', { class: 's', style: { color: '#3a2a1c' } }, `爱吃的：${Object.entries(C.segFit).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([g]) => SEGMENTS[g].emoji + SEGMENTS[g].name).join(' ')} · 旺在${SLOTS.filter((S, i) => C.slotFit[i] >= 0.7).map((S) => S.name[0]).join('/')}`),
        h('div', { class: 's' }, C.blurb),
        rival && ob.seen && Object.keys(ob.seen).some((k) => k.startsWith(P.spot + ':')) ? h('div', { class: 's', style: { color: '#b3412f' } }, `⚠ ${rival.name}已经在这儿卖了`) : null);
    });
    const C = P.cat ? CATEGORIES[P.cat] : null;
    const left = C ? START_CASH - C.setup - 600 : null;
    const guessEl = h('b', { class: 'big num' }, String(P.guess));
    const slider = h('input', { type: 'range', min: '10', max: '400', step: '5', value: String(P.guess), style: { width: '100%' }, oninput: (e) => { P.guess = Number(e.target.value); guessEl.textContent = String(P.guess); } });
    root.appendChild(h('div', { class: 'scroll' },
      h('div', { style: { color: '#fbeed3', marginBottom: '8px' } }, h('b', { style: { fontSize: '17px' } }, '在哪儿支摊？卖什么？'), h('div', { class: 'lightmuted' }, '以后可以搬、可以换，但都要花钱，熟客也带不走。')),
      h('div', { class: 'catgrid', style: { marginBottom: '12px' } }, spots),
      h('div', { class: 'catgrid', style: { marginBottom: '12px' } }, cats),
      C && sp ? h('div', { class: 'card' },
        h('h3', null, '🧮 盘哥的入门题'),
        h('div', null, `你估计开张头三天，平均一天能卖出多少${C.unit.replace(/\(.*\)/, '')}${C.name}？`),
        h('div', { class: 'row', style: { marginTop: '6px' } }, h('div', { class: 'grow' }, slider), guessEl, h('span', null, '份')),
        h('div', { class: 'muted' }, '不影响经营，但第 7 天连麦时盘哥会拿实际数字跟你对账。'),
        h('hr', { class: 'dash' }),
        h('div', { class: 'muted' }, `${C.name}设备 ${money(C.setup)} + 二手三轮车 ¥600 → 开张后手里剩 `, h('b', null, money(left)), '。')) : null,
      h('button', { class: 'btn ghost small', onclick: () => { ob.step = null; App.save(); App.observe(); } }, `← 回去再看看（剩 ${ob.left} 次）`)));
    root.appendChild(h('div', { class: 'foot' }, h('button', { class: 'btn' + (C && sp ? '' : ' disabled'), id: 'btn-begin', onclick: () => App.begin(P.spot, P.cat, P.guess) }, C && sp ? `就它了：在${sp.name}卖${C.name}` : '先选一个地方和一样吃的')));
  };
  render();
  return root;
}

export { WEEKDAY_NAMES };
