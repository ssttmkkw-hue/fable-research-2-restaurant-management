// 把一局里玩家每天实际读到的"闲话"打出来：营业气泡、群聊、夜间新闻。用来检查笑点密度和重复度。
const root = new URL('../../', import.meta.url).href;
const { playBot } = await import(root + 'tests/bots.mjs');
const { buildBubbles } = await import(root + 'public/js/engine/lines.js');
const { packChatter } = await import(root + 'public/js/ai/index.js');
const { localChatter } = await import(root + 'public/js/ai/local.js');
const seed = Number(process.argv[2] || 4242); const bot = process.argv[3] || 'baseline'; const upto = Number(process.argv[4] || 8);
const all = [];
playBot(seed, bot, { onDay: (st, rep) => {
  const bs = buildBubbles(st, rep); for (const b of bs) all.push(b.text);
  if (rep.day > upto) return;
  console.log(`\n== 第 ${rep.day} 天  卖 ${rep.units}  净利 ${Math.round(rep.profit)} ==`);
  console.log('气泡:', bs.slice(0, 9).map((b) => `[${b.kind}]${b.text}`).join(' ｜ '));
  console.log('群聊:', localChatter(packChatter(st, rep)._local).msgs.map((m) => `${m.who}:${m.text}`).join(' ｜ '));
} });
const cnt = {}; for (const t of all) cnt[t] = (cnt[t] || 0) + 1;
const rep = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
console.log(`\n全局 ${all.length} 条气泡，${rep.length} 种不同文本；出现最多的：`); for (const [t, n] of rep.slice(0, 8)) console.log(`  ×${n} ${t}`);
