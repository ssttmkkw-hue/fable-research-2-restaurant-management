// 结局：称号 + 多维评分 + 盘哥总评 + 创业故事时间线 + 可保存的分享图
import { h, money, signed, badge, toast } from './dom.js';
import { AI, packEnding } from '../ai/index.js';
import { START_CASH, TIERS } from '../engine/data.js';
import { miniBars } from './day.js';

const REASON = { finish: '撑满了 28 天', bankrupt: '资金链断了', quit: '主动收摊' };

function wrapText(ctx, text, x, y, maxW, lh, maxLines = 9) {
  let line = ''; let n = 0;
  for (const ch of String(text)) {
    if (ctx.measureText(line + ch).width > maxW && !'，。！？、；：”’）》…"'.includes(ch)) { ctx.fillText(line, x, y); y += lh; line = ch; if (++n >= maxLines - 1) { /* keep going on the last line */ } } else line += ch;
  }
  if (line) { ctx.fillText(line, x, y); y += lh; }
  return y;
}

function clip(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text; while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

function drawShare(canvas, e, quote, src = 'local') {
  const W = 720, H = 1040; canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1b2233'); g.addColorStop(1, '#2a3350');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(255,159,67,.18)'; c.beginPath(); c.arc(120, 90, 220, 0, 7); c.fill();
  const F = (px, w = 700) => `${w} ${px}px -apple-system,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif`;
  c.fillStyle = '#ffd9a3'; c.font = F(30, 600); c.fillText('老板，不烧心！', 48, 70);
  c.fillStyle = '#b9b3a5'; c.font = F(22, 400); c.fillText(`${e.district} · ${e.spot} · 卖${e.cat} · ${REASON[e.reason]}`, 48, 108);
  // 证书
  c.fillStyle = '#fff8ea'; c.beginPath(); c.roundRect(36, 140, W - 72, 640, 24); c.fill();
  c.strokeStyle = '#b3412f'; c.lineWidth = 4; c.beginPath(); c.roundRect(48, 152, W - 96, 616, 16); c.stroke();
  c.fillStyle = '#7a6652'; c.font = F(24, 400); c.fillText(`经营 ${e.days} 天，获得称号`, 76, 212);
  c.fillStyle = '#b3412f'; c.font = F(e.title.length > 9 ? 46 : 56, 900);
  let y = wrapText(c, e.title, 76, 280, W - 250, 64);
  c.fillStyle = '#3a2a1c'; c.font = F(25, 400);
  y = wrapText(c, e.titleDesc, 76, y + 6, W - 152, 38);
  // 评级章
  c.save(); c.translate(W - 130, 232); c.rotate(0.2); c.strokeStyle = '#e2574c'; c.lineWidth = 7; c.beginPath(); c.arc(0, 0, 56, 0, 7); c.stroke();
  c.fillStyle = '#e2574c'; c.font = F(68, 900); c.textAlign = 'center'; c.fillText(e.grade, 0, 24); c.restore(); c.textAlign = 'left';
  // 数字
  const stats = [['身家', money(e.nw)], ['累计净利', signed(e.totalProfit)], ['熟客', String(e.regulars)], ['口碑', String(e.rep)], ['卖出', `${e.totalUnits} 份`], ['烧心', `${e.hb} 人`]];
  const sy = y + 20;
  stats.forEach((st, i) => {
    const x = 76 + (i % 3) * 196; const yy = sy + Math.floor(i / 3) * 106;
    c.fillStyle = '#f6ead2'; c.beginPath(); c.roundRect(x, yy, 180, 92, 14); c.fill();
    c.fillStyle = '#7a6652'; c.font = F(21, 400); c.fillText(st[0], x + 16, yy + 34);
    c.fillStyle = '#3a2a1c'; c.font = F(32, 800); c.fillText(st[1], x + 16, yy + 74);
  });
  // 名场面：证书下半截放这一局最有戏的几件事（放不下就少放）
  const bottom = e.tags.length ? 712 : 750;
  let hy = sy + 198 + 36;
  c.font = F(22, 400);
  for (const t of (e.highlights || [])) {
    if (hy > bottom) break;
    c.fillStyle = '#b3412f'; c.fillText(`第${t.day}天`, 76, hy);
    c.fillStyle = '#4a3423'; c.fillText(clip(c, `${t.icon} ${t.text}`, W - 152 - 86), 162, hy);
    hy += 34;
  }
  if (e.tags.length) { c.fillStyle = '#7a5a2b'; c.font = F(22, 600); c.fillText(clip(c, '另获：' + e.tags.join(' · '), W - 152), 76, 748); }
  // 盘哥
  c.fillStyle = '#3a2a1c'; c.beginPath(); c.roundRect(36, 804, W - 72, 170, 20); c.fill();
  c.fillStyle = '#ff9f43'; c.font = F(24, 800); c.fillText('🧮 盘哥锐评', 60, 846);
  { const tag = src === 'ai' ? '🤖 AI 生成' : '⚙️ 本地模拟'; c.fillStyle = '#a89a84'; c.font = F(18, 400); c.fillText(tag, W - 60 - c.measureText(tag).width, 844); }
  c.fillStyle = '#ffe9c4'; c.font = F(24, 400); wrapText(c, quote, 60, 884, W - 120, 34, 3);
  c.fillStyle = '#8f8a7d'; c.font = F(20, 400); c.fillText(`街区编号 ${e.seed} · 同编号可挑战同一条街`, 48, 1012);
}

export function endingScreen(App, e) {
  const s = App.state;
  const quoteEl = h('span', null, e.quote);
  const quoteBadge = h('span', null, badge('local'));
  const epilogue = h('div', { class: 'muted', style: { color: '#e9dfc8', marginTop: '6px' } });
  const canvas = h('canvas', { id: 'sharecanvas' });
  const mins = Math.max(1, Math.round((s.playMs || 0) / 60000));
  const key = (e.story || []).slice(-40);
  const part = (k, v, max) => h('div', { class: 'f' }, h('span', { class: 'lab' }, k), h('span', { class: 'bar', style: { width: Math.max(2, v / max * 60) + '%' } }), h('span', { class: 'n num' }, `${v}/${max}`));
  const root = h('div', { class: 'screen' },
    h('div', { class: 'scroll endwrap', style: { paddingTop: '20px' } },
      h('div', { class: 'lightmuted' }, `${e.district} · ${REASON[e.reason]} · 第 ${e.days} 天`),
      h('div', { class: 'cert' },
        h('div', { class: 'grade' }, e.grade),
        h('div', { class: 'ttl', id: 'end-title' }, e.title),
        h('div', { class: 'desc' }, e.titleDesc),
        e.tags.length ? h('div', { class: 'row wrap', style: { marginBottom: '8px' } }, e.tags.map((t) => h('span', { class: 'chip on' }, t))) : null,
        h('div', { class: 'statgrid' },
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '身家'), h('div', { class: 'v num ' + (e.nw >= START_CASH ? 'pos' : 'neg') }, money(e.nw))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '累计净利'), h('div', { class: 'v num' }, signed(e.totalProfit))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '熟客'), h('div', { class: 'v num' }, String(e.regulars))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '口碑'), h('div', { class: 'v num' }, String(e.rep))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '交给房东'), h('div', { class: 'v num' }, money(e.totalRent))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, '烧心的客人'), h('div', { class: 'v num' }, String(e.hb)))),
        h('div', { class: 'funnel', style: { marginTop: '10px', textAlign: 'left' } }, part('财富', e.parts['财富'], 40), part('口碑', e.parts['口碑'], 20), part('熟客', e.parts['熟客'], 20), part('信誉', e.parts['信誉'], 10), part('生存', e.parts['生存'], 10)),
        h('div', { class: 'muted', style: { textAlign: 'left' } }, `综合 ${e.score} 分。起步资金 ${money(START_CASH)}，主要用的是${TIERS[e.mainTier].name}。`)),
      h('div', { class: 'quote' }, h('b', null, '🧮 盘哥： '), quoteEl, ' ', quoteBadge, epilogue),
      h('div', { class: 'card', style: { textAlign: 'left' } }, h('h3', null, '📈 28 天净利'), h('div', { class: 'bars' }, miniBars(s))),
      h('div', { class: 'card' }, h('h3', { style: { textAlign: 'left' } }, '📖 你的创业故事'), h('div', { class: 'timeline' }, key.map((t) => h('div', { class: 't' }, h('span', { class: 'd' }, `第${t.day}天`), h('span', null, `${t.icon} ${t.text}`))))),
      canvas,
      h('div', { class: 'lightmuted', style: { margin: '8px 0' } }, '长按图片保存，或点下面的按钮，发给朋友看看谁更会摆摊。'),
      h('div', { class: 'btnrow' },
        h('button', { class: 'btn small paper', id: 'btn-save-img', onclick: () => { try { const a = h('a', { href: canvas.toDataURL('image/png'), download: `不烧心_${e.title}.png` }); a.click(); } catch (err) { toast('保存失败，可以直接截图'); } } }, '保存分享图'),
        h('button', { class: 'btn small paper', onclick: () => { App.clearSave(); App.newGame(e.seed); } }, '同一条街再战')),
      h('button', { class: 'btn', id: 'btn-again', style: { marginTop: '10px' }, onclick: () => { App.clearSave(); App.title(); } }, '再开一局'),
      h('div', { class: 'lightmuted', style: { marginTop: '12px' } }, `本局用时约 ${mins} 分钟 · 真实模型调用 ${s.ai.calls} 次${s.ai.calls ? `（平均 ${Math.round(s.ai.ms / s.ai.calls)}ms）` : ''} · 本地模拟 ${s.ai.localCalls} 次${s.ai.fails ? ` · 模型失败后降级 ${s.ai.fails} 次` : ''}`)));
  let quote = e.quote;
  let quoteSrc = 'local';
  const draw = () => { try { drawShare(canvas, e, quote, quoteSrc); } catch (err) { console.error(err); } };
  draw();
  if (AI.mode === 'remote') {
    (async () => {
      const { payload, vctx } = packEnding(e);
      const r = await App.ask('ending_comment', payload, vctx, 14000);
      if (r.src === 'ai' && r.data) { quote = r.data.quote; quoteSrc = 'ai'; quoteEl.textContent = quote; quoteBadge.innerHTML = ''; quoteBadge.appendChild(badge('ai')); if (r.data.epilogue) epilogue.textContent = r.data.epilogue; draw(); }
    })();
  }
  return root;
}
