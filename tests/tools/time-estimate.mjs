// 估算真人玩一局要多久（不是实测）：统计一局里要读的对话字数和要做的决定数，再按假设的阅读速度折算。
// 假设写在下面，改了就能重算。用法：node tests/tools/time-estimate.mjs [seeds=6]
const root = new URL('../../', import.meta.url).href;
const { playBot } = await import(root + 'tests/bots.mjs');
const A = { charsPerSec: 7, perChoice: 3, prep: 7, runWatch: 8, runSkip: 1.5, receipt: 11, quietNight: 0, night: 6, advisor: 50, setup: 100, ending: 70 };
const n = Number(process.argv[2] || 6);
let sum = { scenes: 0, chars: 0, days: 0, live: 0 };
for (let i = 0; i < n; i++) {
  let chars = 0, scenes = 0;
  const { state } = playBot(2001 + i, 'smart', { onScene: (st, sc, opt, res) => { scenes++; chars += sc.text.join('').length + sc.options.reduce((a, o) => a + o.label.length + (o.hint || '').length, 0) + (res.lines || []).reduce((a, l) => a + String(l[1]).length, 0); } });
  sum.scenes += scenes; sum.chars += chars; sum.days += state.history.length; sum.live += state.advisor.sessions.length;
}
for (const k of Object.keys(sum)) sum[k] /= n;
const sceneSec = sum.chars / A.charsPerSec + sum.scenes * A.perChoice;
const est = (run, receipt) => (A.setup + sum.days * (A.prep + run + receipt) + sceneSec + sum.days / 3 * A.night + sum.live * A.advisor + A.ending) / 60;
console.log(`平均每局：${sum.days.toFixed(0)} 天，${sum.scenes.toFixed(1)} 段对话（约 ${Math.round(sum.chars)} 字），${sum.live.toFixed(1)} 次连麦`);
console.log(`假设：阅读 ${A.charsPerSec} 字/秒，每个选择想 ${A.perChoice} 秒，备货 ${A.prep} 秒，小票 ${A.receipt} 秒，连麦 ${A.advisor} 秒/次，开局 ${A.setup} 秒，结局 ${A.ending} 秒`);
console.log(`每天都看完营业动画、细读小票：约 ${est(A.runWatch, A.receipt).toFixed(0)} 分钟`);
console.log(`熟练后（跳过动画、小票只扫一眼 5 秒）：约 ${est(A.runSkip, 5).toFixed(0)} 分钟`);
