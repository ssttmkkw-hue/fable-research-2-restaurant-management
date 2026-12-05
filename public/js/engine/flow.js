// 一天的流程编排：UI 和无头测试都只调这里。
//   begin → [morning → (事件场景) → open → (顾客场景/终局场景) → night → advance] × 28 → ending
import { DAYS_TOTAL, SEG_IDS } from './data.js';
import * as G from './game.js';
import { initCustomers, dailyImpressions, checkPromises, pickBeat, resolveBeat, nightlyWordOfMouth, affAdd, CHARACTERS } from './customers.js';
import { planEvents, morningEvent, resolveEvent, preOpen, postClose, finalEvent } from './events.js';
import { rivalsNight, checkTruce, rivalsAt } from './rivals.js';
import { checkHomework, makeSession } from './advisor.js';
import { buildBubbles } from './lines.js';
import { buildEnding } from './ending.js';
import { checkMilestones } from './milestones.js';

export function start(seed) { return G.newGame(seed); }

export function begin(state, spotId, catId, estimate) {
  G.chooseStart(state, spotId, catId);
  if (estimate != null) state.observe.estimate = { guess: estimate, spotId, catId };
  initCustomers(state);
  planEvents(state);
  return state;
}

// 每天早上调用一次：返回 {scene, notes}
export function morning(state) {
  if (state.flags.morningDay === state.day) return { scene: state.pendingScene || null, notes: [] };
  state.flags.morningDay = state.day;
  const notes = [];
  if (state.lastPileWaste) { notes.push({ icon: '🗑️', text: `囤的料过期了：${state.lastPileWaste.units} 份、约 ${state.lastPileWaste.value} 元报废。` }); state.lastPileWaste = null; }
  const hw = checkHomework(state);
  if (hw) notes.push({ icon: '📝', text: hw.ok ? `盘哥验收作业"${hw.label}"：完成！直播间的人来捧场了（知名度 +，熟客 +）。` : `盘哥验收作业"${hw.label}"：没完成。盘哥在直播间叹了口气。` });
  const scene = morningEvent(state);
  if (scene) state.flags.morningSceneDay = state.day;
  // 事件可能改变了今天的备货建议（如爆单）——只在没有事件覆写时保留系统建议
  state.pendingScene = scene;
  return { scene, notes };
}

export function resolveScene(state, scene, opt, extra) {
  let res;
  if (scene.kind === 'customer') res = resolveBeat(state, scene.id, opt, extra);
  else res = resolveEvent(state, scene, opt, extra);
  // 自由回答的语气（由 AI 或本地解析器判断）只有一个小而有界的后果：重点顾客的好感
  if (scene.kind === 'customer' && extra && extra.tone && state.customers[scene.who]) {
    const c = state.customers[scene.who];
    if (extra.tone === 'warm') affAdd(c, 1);
    if (extra.tone === 'rude') { affAdd(c, -4); res.fx = [...(res.fx || []), ['bad', `${CHARACTERS[scene.who].name}觉得你说话有点冲。`]]; }
  }
  state.pendingScene = res.next || null;
  return res;
}

// 开档营业
export function open(state) {
  const pre = preOpen(state);
  const truce = checkTruce(state);
  const hbY = state.history.length ? state.history[state.history.length - 1].hb : 0;
  const defectY = state.reports.length ? state.reports[state.reports.length - 1].defect : 0;
  const report = G.runDay(state);
  report.hbYesterday = hbY;
  report.backflow = Math.max(0, defectY - report.defect);
  postClose(state);
  const impressions = dailyImpressions(state, report);
  const promises = checkPromises(state, report);
  report.bubbles = buildBubbles(state, report);
  report.milestones = checkMilestones(state, report);
  let scene = pickBeat(state, report);
  const fin = finalEvent(state);
  if (fin) scene = fin; // 最后一天：公布评选
  state.pendingScene = scene;
  return { report, pre, truce, impressions, promises, scene };
}

// 夜间：对手行动、口碑发酵、是否邀请连麦
export function night(state, rivalDecisions = {}) {
  if (state.flags.nightDay === state.day) return state.lastNight || { news: [], wom: [], invite: false };
  state.flags.nightDay = state.day;
  const news = rivalsNight(state, rivalDecisions);
  const wom = nightlyWordOfMouth(state);
  const invite = [7, 14, 21].includes(state.day) && !state.advisor.sessions.some((s) => s.day === state.day);
  const out = { news, wom, invite, needLoan: state.cash < 0 };
  state.lastNight = out;
  return out;
}

export function startAdvisor(state) {
  const session = makeSession(state);
  state.advisor.sessions.push(session);
  G.story(state, '🎙️', `上了《盘哥盘店》连麦。结论：${session.verdict.label}。${session.homework ? `作业：${session.homework.label}。` : ''}`);
  return session;
}

export function advance(state) {
  const r = G.nextDay(state);
  if (r.ended) return { ended: true, ending: buildEnding(state) };
  return { ended: false };
}

export function quit(state) {
  G.endGame(state, 'quit');
  G.story(state, '🏳️', `第 ${state.day} 天，决定收摊不干了。`);
  return buildEnding(state);
}

export { buildEnding };
