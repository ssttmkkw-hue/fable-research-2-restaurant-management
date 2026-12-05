// 场景对话：事件短剧 + 重点顾客。选项随时可点；也可以自己打字（AI 或本地规则理解后映射到引擎里的合法选择）。
import { h, sleep, badge, toast } from './dom.js';
import * as Flow from '../engine/flow.js';
import { CHARACTERS } from '../engine/customers.js';
import { NPCS } from '../engine/events.js';
import { AI, packScene, sceneVctx } from '../ai/index.js';

function whoInfo(state, id, scene) {
  if (id === 'me') return { me: true };
  if (id === 'sys') return { sys: true };
  if (CHARACTERS[id]) return CHARACTERS[id];
  if (NPCS[id]) return id === scene.speaker.id ? scene.speaker : NPCS[id];
  const r = state.world.rivals.find((x) => x.id === id);
  if (r) return r;
  return scene.speaker || { name: '', emoji: '💬' };
}

export function sceneScreen(App, first, done) {
  const s = App.state;
  let cur = first; let busy = false; let tries = 0; let steps = 0;
  const dlg = h('div', { class: 'dlg' });
  const optBox = h('div', { class: 'opts' });
  const scroll = h('div', { class: 'scroll' }, dlg);
  const foot = h('div', { class: 'foot', style: { maxHeight: '58%', overflowY: 'auto' } }, optBox);
  const head = h('div', { class: 'scene-head' });
  const root = h('div', { class: 'screen' }, head, scroll, foot);
  const bottom = () => { requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; }); };

  const say = (who, text, src) => {
    const w = whoInfo(s, who, cur);
    let el;
    if (w.sys) el = h('div', { class: 'msg sys' }, text);
    else if (w.me) el = h('div', { class: 'msg me' }, text);
    else el = h('div', { class: 'msg npc' }, h('span', { class: 'who' }, `${w.emoji || ''} ${w.name || ''} `, src ? badge(src) : null), text);
    dlg.appendChild(el); bottom();
  };
  const fxs = (list) => {
    if (!list || !list.length) return;
    const box = h('div', { class: 'fxrow' }, list.map(([k, t]) => h('div', { class: 'fx ' + k }, (k === 'good' ? '▲ ' : k === 'bad' ? '▼ ' : '· ') + t)));
    dlg.appendChild(box); bottom();
  };

  const renderHead = () => {
    const sp = cur.speaker || {};
    head.innerHTML = '';
    head.appendChild(h('div', { class: 'avatar', style: sp.color ? { borderColor: sp.color } : null }, sp.emoji || '📢'));
    head.appendChild(h('div', null, h('div', { class: 'nm' }, sp.name || '街上的事'), h('div', { class: 'tt' }, sp.title || '')));
    if (cur.title) head.appendChild(h('div', { class: 'ttl' }, cur.title));
    else if (cur.kind === 'customer' && cur.aff != null) head.appendChild(h('div', { class: 'ttl' }, cur.aff >= 30 ? '❤️ 铁' : cur.aff >= 10 ? '🙂 熟' : cur.aff <= -20 ? '😠 有意见' : '👋 面熟'));
  };

  const renderOptions = () => {
    optBox.innerHTML = '';
    for (const o of cur.options) {
      optBox.appendChild(h('button', { class: 'opt' + (o.disabled ? ' disabled' : ''), 'data-opt': o.id, onclick: () => choose(o.id, o.label) }, h('b', null, o.label), o.hint ? h('small', null, o.hint) : null));
    }
    if (cur.free) {
      const input = h('input', { type: 'text', maxlength: '120', placeholder: cur.placeholder || '也可以自己说……', enterkeyhint: 'send' });
      const send = () => { const t = input.value.trim(); if (!t || busy) return; input.value = ''; free(t); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
      optBox.appendChild(h('div', { class: 'freebox' }, input, h('button', { onclick: send, 'aria-label': '发送' }, '说')));
      optBox.appendChild(h('div', { class: 'lightmuted', style: { marginTop: '4px' } }, '自由回答由 ', badge(AI.mode === 'remote' ? 'ai' : 'local'), AI.mode === 'remote' ? ' 理解并回应；结果仍由规则结算。' : ' 按关键词理解；说不清就点上面的选项。'));
    }
  };

  const present = async (scene, isFirst) => {
    cur = scene; tries = 0; renderHead();
    if (isFirst && scene.kind === 'customer' && scene.memory && scene.memory.length) {
      dlg.appendChild(h('div', { class: 'msg sys' }, `${scene.speaker.name}记得：${scene.memory.slice(-2).map((m) => m.text).join('；')}`));
    }
    optBox.innerHTML = '';
    for (const t of scene.text) { say(/^（.*）$/.test(t) || !(scene.speaker && scene.speaker.name) ? 'sys' : scene.speaker.id, t); await sleep(260); }
    renderOptions(); bottom();
  };

  const finish = () => {
    optBox.innerHTML = '';
    optBox.appendChild(h('button', { class: 'btn', id: 'btn-scene-done', onclick: () => done() }, '继续'));
    bottom();
  };

  const resolve = async (opt, extra) => {
    let res;
    try { res = Flow.resolveScene(s, cur, opt, extra); } catch (e) { console.error(e); toast('这段对话出了岔子，先跳过。'); s.pendingScene = null; return finish(); }
    optBox.innerHTML = '';
    for (const [who, text] of res.lines || []) { await sleep(320); say(who, text); }
    await sleep(200); fxs(res.fx);
    steps++;
    if (res.next && steps < 8) { await sleep(300); await present(res.next, false); } else { s.pendingScene = null; finish(); }
    busy = false;
  };

  const choose = async (id, label) => {
    if (busy) return; busy = true;
    say('me', label);
    await resolve(id);
  };

  const free = async (text) => {
    busy = true;
    say('me', text);
    const typing = h('div', { class: 'typing' }, `${cur.speaker && cur.speaker.name ? cur.speaker.name : '对方'}在想`);
    dlg.appendChild(typing); bottom();
    const r = await App.ask('scene_reply', packScene(s, cur, text), sceneVctx(s, cur));
    typing.remove();
    const d = r.data || { choose: null, reply: '……', tone: 'neutral' };
    say(cur.speaker && cur.speaker.name ? cur.speaker.id : 'sys', d.reply, r.src);
    let opt = d.choose; const extra = { tone: d.tone, text };
    if (cur.custom && (d.price || (d.units && cur.kind === 'event'))) { opt = 'custom'; extra.price = d.price; extra.units = d.units; }
    if (!opt) {
      tries++; busy = false;
      if (tries >= 2) dlg.appendChild(h('div', { class: 'msg sys' }, '（对方没弄明白你的意思。直接点下面的选项也行。）'));
      bottom(); return;
    }
    const picked = cur.options.find((o) => o.id === opt);
    dlg.appendChild(h('div', { class: 'msg sys' }, opt === 'custom' ? `（按你的条件谈：${d.units ? d.units + ' 份 ' : ''}${d.price ? '¥' + d.price + '/份' : ''}）` : `（你的意思被理解为：${picked ? picked.label : opt}）`));
    await sleep(250);
    await resolve(opt, extra);
  };

  present(first, true);
  return root;
}
