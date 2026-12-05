// 打印一局的"故事线"：事件、选择、称号。用法：node tests/story.mjs <seed> <bot> [mode]
import { playBot } from './bots.mjs';
import * as G from '../public/js/engine/game.js';
const seed = Number(process.argv[2] || 1001), bot = process.argv[3] || 'smart', mode = process.argv[4] || 'prudent';
const { state, scenes, ending, trace } = playBot(seed, bot, { mode });
console.log('场景:', scenes.map((s) => `d${s.day}:${s.id}=${s.opt}`).join('  '));
console.log('--- 故事 ---');
for (const s of state.story) console.log(`第${s.day}天 ${s.icon} ${s.text}`);
console.log('--- 结局 ---');
console.log(ending.grade, ending.score, ending.title, '|', ending.titleDesc);
console.log('标签', ending.tags.join(' / '), '| 净资产', ending.nw, '累计利润', ending.totalProfit, '熟客', ending.regulars, '口碑', ending.rep);
console.log('盘哥：', ending.quote);
console.log('日利润:', trace.map((r) => r.profit).join(','));
