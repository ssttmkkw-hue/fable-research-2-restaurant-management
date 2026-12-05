// AI 适配层：远程（服务端代理，密钥不出服务器）优先，失败/超时/校验不过 → 本地模拟。
// 每次返回都带 src: 'ai' | 'local'，界面据此打标，绝不把模板冒充模型。
import { validateTask } from './validate.js';
import { localIdeaParse, localSceneReply, localChatter } from './local.js';
import { SEG_IDS, SEGMENTS, CATEGORIES, TIERS, WEATHERS, isWeekend } from '../engine/data.js';
import { ideaContext, PRIMS } from '../engine/ideas.js';
import { legalActions, rivalCard } from '../engine/rivals.js';

export const AI = {
  mode: 'local', // 'local' | 'remote'
  available: false, model: null, provider: null, budget: 120,
  sessionId: Math.random().toString(36).slice(2),
  stats: { calls: 0, ok: 0, fails: 0, rejected: 0, local: 0, ms: [], log: [] },
};

export async function initAI() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('api/ai/status', { signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) {
      const j = await r.json();
      AI.available = !!j.enabled; AI.model = j.model || null; AI.provider = j.provider || null; AI.budget = j.budget || 120;
    }
  } catch (e) { AI.available = false; }
  let want = null;
  try { want = localStorage.getItem('bsx_ai_mode'); } catch (e) { /* ignore */ }
  AI.mode = AI.available && want !== 'local' ? 'remote' : 'local';
  return AI;
}
export function setMode(m) {
  AI.mode = m === 'remote' && AI.available ? 'remote' : 'local';
  try { localStorage.setItem('bsx_ai_mode', AI.mode); } catch (e) { /* ignore */ }
}

const LOCAL = {
  scene_reply: (p) => localSceneReply(p._local),
  idea_parse: (p) => localIdeaParse(p._local),
  daily_chatter: (p) => localChatter(p._local),
};

// ask(task, payload, vctx) → {src, data, ms, why}
// payload._local 是只给本地解析器用的原始对象，不会发往服务器
export async function ask(task, payload, vctx = {}, timeoutMs = 14000) {
  const t0 = performance.now();
  const local = (why) => {
    AI.stats.local++;
    const fn = LOCAL[task];
    return { src: 'local', data: fn ? fn(payload) : null, ms: Math.round(performance.now() - t0), why };
  };
  if (AI.mode !== 'remote') return local('local-mode');
  if (AI.stats.calls >= AI.budget) return local('budget');
  AI.stats.calls++;
  const { _local, ...wire } = payload;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch('api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task, payload: wire, session: AI.sessionId }), signal: ctl.signal });
    clearTimeout(timer);
    const ms = Math.round(performance.now() - t0);
    if (!r.ok) { AI.stats.fails++; log(task, ms, 'http-' + r.status); return local('http-' + r.status); }
    const j = await r.json();
    if (!j.ok) { AI.stats.fails++; log(task, ms, j.error || 'error'); return local(j.error || 'error'); }
    const v = validateTask(task, j.data, vctx);
    if (!v.ok) { AI.stats.rejected++; log(task, ms, 'rejected:' + v.why); return local('rejected:' + v.why); }
    AI.stats.ok++; AI.stats.ms.push(ms); log(task, ms, 'ok');
    return { src: 'ai', data: v.data, ms };
  } catch (e) {
    AI.stats.fails++; const ms = Math.round(performance.now() - t0); log(task, ms, e.name === 'AbortError' ? 'timeout' : 'network');
    return local(e.name === 'AbortError' ? 'timeout' : 'network');
  }
}
function log(task, ms, result) { AI.stats.log.push({ task, ms, result, t: Date.now() }); if (AI.stats.log.length > 200) AI.stats.log.shift(); }

// ---------- 事实包（给模型看的只读上下文，尽量小）----------
function shopFacts(state) {
  const p = state.products[0]; const C = CATEGORIES[p.cat];
  const y = state.history[state.history.length - 1];
  return {
    day: state.day, district: state.world.districtName, spot: state.world.spots[state.spotId].name, kind: state.kind === 'shop' ? '店面' : '小摊',
    category: C.name, price: p.price, marketPrice: C.refPrice, ingredients: TIERS[p.tier].name, portion: p.portion,
    cash: Math.round(state.cash), regulars: Math.round(SEG_IDS.reduce((a, g) => a + state.regulars[g], 0)),
    yesterday: y ? { sold: y.units, revenue: y.revenue, profit: y.profit, soldOutLost: y.soldout, queueLost: y.balk, heartburn: y.hb } : null,
    activePolicies: state.policies.filter((x) => !x.hidden).map((x) => x.name).slice(0, 8),
  };
}

export function packScene(state, scene, text) {
  const facts = shopFacts(state);
  return {
    speaker: { name: scene.speaker.name, title: scene.speaker.title, voice: scene.speaker.voice || '' },
    situation: scene.text, options: scene.options.filter((o) => !o.disabled).map((o) => ({ id: o.id, label: o.label, hint: o.hint || '' })),
    memory: (scene.memory || []).map((m) => `第${m.day}天：${m.text}`), affinity: scene.aff ?? null, allowCustom: scene.custom || null,
    facts, player: String(text).slice(0, 200),
    _local: { scene, text },
  };
}
export function sceneVctx(state, scene) { return { options: scene.options.filter((o) => !o.disabled), facts: { f: shopFacts(state), s: scene.text, o: scene.options } }; }

export function packIdea(state, text) {
  const ctx = ideaContext(state);
  return { text: String(text).slice(0, 300), context: ctx, _local: { text, ctx } };
}
export function ideaVctx() { return { prims: Object.keys(PRIMS) }; }

export function packChatter(state, report) {
  const segSat = []; let sat = 0, n = 0;
  for (const g of SEG_IDS) { const s = report.segs[g]; if (s.sat != null && s.served > 0) { sat += s.sat * s.served; n += s.served; segSat.push({ who: SEGMENTS[g].name, bought: s.served, satisfaction: Math.round(s.sat * 100) }); } }
  const rivalHere = report.rivals.find((r) => r.here);
  const rv = rivalHere ? state.world.rivals.find((r) => r.id === rivalHere.id) : null;
  const names = Object.values(state.customers).filter((c) => c.met && c.id !== 'hao').map((c) => ({ zhang: '老张', lin: '小林', wang: '王姨', man: '小满', kai: '凯哥' }[c.id]));
  const p = report.products[0];
  const facts = {
    seed: state.seed, day: report.day, spot: state.world.spots[report.spotId].name, cat: CATEGORIES[p.cat].name, price: p.price, weather: report.weather, weatherName: WEATHERS[report.weather].name,
    units: report.units, soldout: report.soldout, balk: report.balk, hb: report.hb, priceLost: report.priceLost, profit: report.profit,
    sat: n ? sat / n : null, satisfactionPct: n ? Math.round(sat / n * 100) : null, segs: segSat, regulars: report.regulars,
    rivalName: rivalHere ? rivalHere.name : null, rivalPrice: rivalHere ? rivalHere.price : null, rivalPromo: !!(rv && rv.promo && rv.promo.until >= report.day),
    orderOk: report.orders.some((o) => o.ok), orderFail: report.orders.some((o) => !o.ok), names,
    ingredients: TIERS[p.tier].name,
    firstDay: report.day === 1, weekend: isWeekend(report.day), waste: Math.max(0, Math.round((p.left || 0) - (p.keep || 0))), unaware: report.unaware,
    record: state.history.length > 3 && report.units >= 1.15 * Math.max(...state.history.slice(0, -1).map((x) => x.units)),
    topSeg: (() => { let b = null; for (const g of SEG_IDS) { const x = report.segs[g]; if (x.served > 0 && (!b || x.served > b.n)) b = { n: x.served, g }; } return b ? SEGMENTS[b.g].name : null; })(),
  };
  return { facts, _local: { facts } };
}

export function packAdvisor(session, stage, input, history, must) {
  return { stage, must, facts: session.facts, issues: session.issues, verdict: session.verdict, homework: session.homework ? { label: session.homework.label, due: session.homework.due } : null, prevHomework: session.prevHomework ? { label: session.prevHomework.label, status: session.prevHomework.status } : null, history: history.slice(-8), input };
}

export function packRival(state, r) {
  const legal = legalActions(state, r).filter((a) => a.id !== 'exit' || r.cash < 0);
  const card = rivalCard(state, { ...r, revealed: true });
  const p = state.products.find((x) => x.cat === r.cat);
  return {
    payload: {
      rival: { name: r.name, style: r.title, intro: r.intro, category: card.catName, price: r.price, ingredients: TIERS[r.tier].name, cash: Math.round(r.cash), outlets: r.outlets, recent: r.history.slice(-3).map((h) => ({ day: h.day, sold: h.sold, profit: h.profit })), relationToPlayer: r.relation, truce: !!card.truce },
      player: { sameSpot: r.spotId === state.spotId, sameCategory: !!p, price: p ? p.price : null, recentProfit: state.history.slice(-3).map((h) => h.profit), recentSold: state.history.slice(-3).map((h) => h.units) },
      legal: legal.map((a) => ({ id: a.id, label: a.label })), day: state.day,
    },
    vctx: { legal },
  };
}

export function packEnding(ending) {
  const { story, parts, ...facts } = ending;
  return { payload: { facts, story: story.slice(-24).map((s) => `第${s.day}天 ${s.text}`) }, vctx: { facts: { facts, story } } };
}
