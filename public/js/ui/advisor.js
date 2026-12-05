// 《盘哥盘店》直播连麦：要数字 → 转一圈 → 点问题 → 保本表 → 结论 + 作业。
// 事实、问题排序、保本表、结论全部来自引擎（advisor.js）；真实模型只负责"怎么说"，且说出的数字要过校验。
import { h, sleep, badge, money } from './dom.js';
import { scriptLines, ADVISOR } from '../engine/advisor.js';
import { AI, packAdvisor } from '../ai/index.js';
import { rngFor } from '../engine/rng.js';

export function advisorScreen(App, session, done) {
  const s = App.state; const f = session.facts;
  const rng = rngFor(s.seed, 'live', s.day);
  const aud = 2000 + rng.int(0, 6000);
  const dlg = h('div', { class: 'dlg' });
  const scroll = h('div', { class: 'scroll' }, dlg);
  const optBox = h('div', { class: 'opts' });
  const dm = h('div', { class: 'danmaku' });
  const root = h('div', { class: 'screen live' },
    h('div', { class: 'livebar' }, h('span', { class: 'rec' }, '● LIVE'), h('div', { class: 'avatar sm', style: { borderColor: ADVISOR.color } }, ADVISOR.emoji), h('b', null, '盘哥盘店'), h('span', { class: 'aud' }, `👀 ${aud.toLocaleString('en-US')} 人在看`)),
    dm, scroll, h('div', { class: 'foot' }, optBox));
  const bottom = () => requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; });
  let dmQueue = session.danmaku.slice(); let lane = 0; const history = [];
  const fly = (text) => {
    const el = h('span', { style: { top: (lane % 3) * 20 + 'px', animationDuration: (6 + Math.random() * 3) + 's' } }, text);
    lane++; dm.appendChild(el); setTimeout(() => el.remove(), 9500);
  };
  let started = false;
  const timer = setInterval(() => {
    if (root.isConnected) started = true; else if (started) { clearInterval(timer); return; } else return;
    if (!dmQueue.length) dmQueue = rng.shuffle(session.danmaku.slice());
    if (dmQueue.length) fly(dmQueue.shift());
  }, 1300);

  const say = (who, text, src) => {
    const el = who === 'me' ? h('div', { class: 'msg me' }, text) : h('div', { class: 'msg npc' }, h('span', { class: 'who' }, `${ADVISOR.emoji} 盘哥 `, src ? badge(src) : null), text);
    dlg.appendChild(el); bottom(); history.push(`${who === 'me' ? '老板' : '盘哥'}：${text}`);
  };

  const sheet = () => h('div', { class: 'sheetcard' },
    h('div', { class: 'center', style: { fontWeight: 800, marginBottom: '4px' } }, '📋 保本表'),
    h('table', null,
      h('tr', null, h('td', null, '卖价 − 每份成本'), h('td', null, `¥${f.price} − ¥${f.unitCost} = ¥${f.margin}`)),
      h('tr', null, h('td', null, '一天固定开销'), h('td', null, money(f.fixed))),
      h('tr', null, h('td', null, '保本份数'), h('td', null, `${f.breakeven} 份`)),
      h('tr', null, h('td', null, '睡得着的份数（×1.3）'), h('td', null, `${f.target} 份`)),
      h('tr', null, h('td', null, '你现在日均'), h('td', null, `${f.units} 份`)),
      h('tr', null, h('td', null, '路过 → 成交'), h('td', null, `${f.pass} 人 → ${f.conversion}%`))),
    h('div', { class: 'center' }, h('span', { class: 'verdict ' + (session.verdict.id === 'ok' ? 'ok' : session.verdict.id === 'fix' ? 'fix' : '') }, session.verdict.label)));

  const run = async (stage, input) => {
    optBox.innerHTML = '';
    const sc = scriptLines(session, stage, input);
    let lines = sc.lines.map((x) => x[1]); let src = 'local';
    if (AI.mode === 'remote') {
      const typing = h('div', { class: 'typing' }, '盘哥在翻你的账本'); dlg.appendChild(typing); bottom();
      const payload = packAdvisor(session, stage, input, history, lines);
      const r = await App.ask('advisor_turn', payload, { facts: { p: payload } }, 14000);
      typing.remove();
      if (r.src === 'ai' && r.data) { lines = r.data.lines; src = 'ai'; for (const d of r.data.danmaku || []) dmQueue.unshift(d); }
    }
    for (const t of lines) { say('pan', t, src); await sleep(src === 'ai' ? 500 : 420); }
    if (stage === 3) { dlg.appendChild(sheet()); bottom(); }
    if (sc.end) return end();
    if (!sc.ask) return run(sc.skipTo != null ? sc.skipTo : stage + 1, {});
    const next = stage + 1;
    for (const o of sc.ask.options) optBox.appendChild(h('button', { class: 'opt', 'data-opt': o.id, onclick: () => { say('me', o.label); run(next, { choice: o.id }); } }, h('b', null, o.label)));
    const input2 = h('input', { type: 'text', maxlength: '100', placeholder: { report: '自己报个数，比如"一天流水 900"', seg: '或者自己说', quiz: '或者说说你自己的判断', rebut: '有话想跟盘哥说？' }[sc.ask.type] || '自己说' });
    const send = () => {
      const t = input2.value.trim(); if (!t) return;
      say('me', t);
      const inp = { free: t };
      if (sc.ask.type === 'report') { const m = t.match(/\d{2,6}/); if (m) inp.claimed = Number(m[0]); else inp.choice = /初心|梦想|故事|情怀/.test(t) ? 'story' : 'honest'; }
      else {
        // 本地：按字面匹配选项；匹配不到就当"自由发言"
        const hit = sc.ask.options.find((o) => t.includes(o.label.replace(/^[^一-龥]+/, '').slice(0, 2)));
        if (hit) inp.choice = hit.id;
        if (sc.ask.type === 'rebut' && !hit) inp.choice = /品质|良心|好料|质量/.test(t) ? 'quality' : /规模|扩张|分店|开店/.test(t) ? 'expand' : /环境|经济|行情|消费降级/.test(t) ? 'excuse' : undefined;
      }
      run(next, inp);
    };
    input2.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    optBox.appendChild(h('div', { class: 'freebox' }, input2, h('button', { onclick: send }, '说')));
    bottom();
  };

  const end = () => {
    optBox.innerHTML = '';
    if (session.homework) dlg.appendChild(h('div', { class: 'fx info' }, `📝 作业：${session.homework.label}（第 ${session.homework.due} 天验收）`));
    optBox.appendChild(h('button', { class: 'btn', id: 'btn-live-end', onclick: () => { clearInterval(timer); done(); } }, '下播'));
    bottom();
  };
  run(0, {});
  return root;
}
