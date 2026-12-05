const root = new URL('../../', import.meta.url).href;
const L = await import(root + 'public/js/ai/local.js');
const { playBot } = await import(root + 'tests/bots.mjs');
const seen = new Map();
for (const seed of [4242, 1001, 1002, 1003, 20261, 777]) for (const bot of ['smart', 'expander', 'lowprice'])
  playBot(seed, bot, { onScene: (st, sc) => { const k = sc.id + ':' + sc.options.map((o) => o.id).join(''); if (!seen.has(k)) seen.set(k, JSON.parse(JSON.stringify(sc))); } });
console.log('distinct scenes:', seen.size, ' free:', [...seen.values()].filter((s) => s.free).length);
const texts = ['行', '不了，谢谢', '能不能便宜点', '我再想想', '你这是骗子吧，滚', '15块一份，60份，行不行'];
let n = 0;
for (const [k, sc] of seen) {
  if (!sc.free) continue; if (n++ >= 14) break;
  console.log(`\n■ ${k} ${sc.speaker && sc.speaker.name || ''}｜${sc.title || ''}｜${sc.text.join(' ').slice(0, 60)}`);
  console.log('   选项:', sc.options.map((o) => `${o.id}=${o.label}${o.disabled ? '(禁)' : ''}`).join(' / '), sc.custom ? ' [可谈条件]' : '');
  for (const t of texts) { const r = L.localSceneReply({ scene: sc, text: t }); console.log(`   「${t}」→ ${r.choose} ${r.tone}${r.price ? ' ¥' + r.price : ''}${r.units ? ' ' + r.units + '份' : ''}`); }
}
console.log('\n非自由输入的场景:', [...seen.values()].filter((s) => !s.free).map((s) => s.id).join(', '));
