// 应用入口：路由、存档、把引擎流程（flow.js）接到各个界面。
import * as Flow from '../engine/flow.js';
import { serialize, deserialize } from '../engine/game.js';
import { initAI, AI, ask } from '../ai/index.js';
import { setScreen, toast, closeAllSheets, h } from './dom.js';
import { titleScreen, introScreen, observeScreen } from './start.js';
import { prepScreen, runScreen, settleScreen, nightScreen } from './day.js';
import { sceneScreen } from './scene.js';
import { advisorScreen } from './advisor.js';
import { endingScreen } from './ending.js';

import { rngFor } from '../engine/rng.js';
import { DAYS_TOTAL } from '../engine/data.js';

const KEY = 'bsx_save_v3';
const QUIET_NIGHTS = [
  '🌙 夜里无事。三轮车在楼下睡得比你香。',
  '🌙 一夜无话。梦里还在数零钱。',
  '🌙 街上安静得只剩冰柜的嗡嗡声。',
  '🌙 今晚没人找你。难得。',
  '🌙 洗完锅倒头就睡，闹钟定在四点半。',
  '🌙 夜里无事。隔壁的猫来巡视了一圈泔水桶。',
];

export const App = {
  state: null,
  last: null, // 最近一次 open() 的结果（含气泡），仅内存
  morningNotes: [],
  t0: Date.now(),

  // ---------- 存档 ----------
  save() {
    if (!this.state) return;
    try { localStorage.setItem(KEY, serialize(this.state)); } catch (e) { /* 隐私模式/空间满：不打断游戏 */ }
  },
  peekSave() {
    try { const s = localStorage.getItem(KEY); return s ? deserialize(s) : null; } catch (e) { return null; }
  },
  clearSave() { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } },

  show(node) { closeAllSheets(); setScreen(node); },

  // 统一的 AI 调用入口：记账到存档里（调用次数、失败、延迟）
  async ask(task, payload, vctx, timeout) {
    const r = await ask(task, payload, vctx, timeout);
    const a = this.state && this.state.ai;
    if (a) {
      if (r.src === 'ai') { a.calls++; a.ms += r.ms; }
      else { a.localCalls++; if (r.why && r.why !== 'local-mode') a.fails++; }
    }
    return r;
  },

  // ---------- 路由 ----------
  title() { this.show(titleScreen(this)); },
  newGame(seed) {
    this.state = Flow.start(seed);
    this.state.startedAt = Date.now(); this.state.playMs = 0;
    this.save();
    this.show(introScreen(this));
  },
  observe() { this.show(observeScreen(this)); },
  begin(spotId, catId, estimate) {
    Flow.begin(this.state, spotId, catId, estimate);
    this.save();
    this.startDay();
  },
  resume() {
    const s = this.peekSave();
    if (!s) { toast('没有找到存档'); return this.title(); }
    this.state = s;
    this.route();
  },
  route() {
    const s = this.state;
    if (s.phase === 'setup') return this.observe();
    if (s.phase === 'ended') return this.ending();
    if (s.phase === 'prep') return this.startDay();
    if (s.phase === 'night') {
      const report = s.reports[s.reports.length - 1];
      this.last = this.last && this.last.report && this.last.report.day === s.day ? this.last : { report, pre: [], impressions: [], promises: [], truce: null };
      if (s.flags.nightDay === s.day) return this.night();
      return this.show(settleScreen(this, this.last));
    }
    this.title();
  },

  // 早晨：先处理事件，再进备货
  startDay() {
    const m = Flow.morning(this.state);
    if (m.notes.length) this.morningNotes = m.notes;
    this.save();
    if (m.scene) return this.playScene(m.scene, () => this.prep());
    this.prep();
  },
  prep() { this.save(); this.show(prepScreen(this)); },
  playScene(scene, done) { this.show(sceneScreen(this, scene, () => { this.save(); done(); })); },

  open() {
    let res;
    try { res = Flow.open(this.state); } catch (e) { console.error(e); toast('开档出了点问题：' + e.message); return; }
    this.last = res; this.morningNotes = [];
    this.save();
    this.show(runScreen(this, res));
  },
  settle() { this.show(settleScreen(this, this.last)); },
  afterSettle() {
    const sc = this.state.pendingScene;
    if (sc) return this.playScene(sc, () => this.night());
    this.night();
  },
  async night() {
    const s = this.state;
    // 真实模型模式：同一条街上的对手由模型在"合法动作"里挑一个，并给一句理由
    let decisions = {};
    if (AI.mode === 'remote' && s.flags.nightDay !== s.day) {
      const { packRival } = await import('../ai/index.js');
      const here = s.world.rivals.filter((r) => r.alive && r.spotId === s.spotId).slice(0, 2);
      this.show(h('div', { class: 'screen' }, h('div', { class: 'spinner' }, '夜深了，对手们在盘算……')));
      await Promise.all(here.map(async (r) => {
        const { payload, vctx } = packRival(s, r);
        const res = await this.ask('rival_decide', payload, vctx, 9000);
        if (res.src === 'ai' && res.data) decisions[r.id] = res.data;
      }));
    }
    const n = Flow.night(s, decisions);
    this.save();
    // 夜里无事就不占一屏：三分之二的夜晚其实什么都没发生，多点一下只是打断节奏
    if (!n.news.length && !n.wom.length && !n.invite && !n.needLoan) {
      if (!s.ended && s.day < DAYS_TOTAL) toast(rngFor(s.seed, 'quietnight', s.day).pick(QUIET_NIGHTS), 1500);
      return this.nextDay();
    }
    this.show(nightScreen(this, n));
  },
  advisor(done) {
    const session = Flow.startAdvisor(this.state);
    this.save();
    this.show(advisorScreen(this, session, () => { this.save(); done(); }));
  },
  nextDay() {
    const r = Flow.advance(this.state);
    this.save();
    if (r.ended) return this.ending();
    this.startDay();
  },
  quit() { Flow.quit(this.state); this.save(); this.ending(); },
  ending() { this.show(endingScreen(this, Flow.buildEnding(this.state))); },
};

// 累计游玩时长（只算页面可见的时间）
let tick = Date.now();
setInterval(() => {
  const now = Date.now();
  if (App.state && !document.hidden && App.state.phase !== 'ended' && now - tick < 5000) App.state.playMs = (App.state.playMs || 0) + (now - tick);
  tick = now;
}, 1000);

window.addEventListener('error', (e) => { console.error('UI error', e.error || e.message); });

async function boot() {
  await initAI();
  App.title();
}
boot();
if (typeof window !== 'undefined') window.__app = App; // 供自动化试玩脚本读取状态
