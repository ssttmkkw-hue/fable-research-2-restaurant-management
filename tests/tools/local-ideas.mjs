const root = new URL('../../', import.meta.url).href;
const F = await import(root + 'public/js/engine/flow.js');
const I = await import(root + 'public/js/engine/ideas.js');
const L = await import(root + 'public/js/ai/local.js');
const { playBot } = await import(root + 'tests/bots.mjs');
const s = F.start(4242); F.begin(s, 'office', 'zhujiao', null);
for (let d = 0; d < 3; d++) { F.morning(s); s.pendingScene = null; F.open(s); s.pendingScene = null; F.night(s); F.advance(s); }
const ctx = I.ideaContext(s);
console.log('entities:', ctx.entities.map((e) => e.name).join('、'));
const texts = [
  '给工地的师傅们免费续饭，再建个微信群接龙预订',
  '和健身房合作出高蛋白猪脚饭',
  '跟楼上物业前台谈包月工作餐，一天30份打九折',
  '收摊前半小时五折清货',
  '充100送20办会员卡',
  '在摊位上放个大喇叭循环播放"不烧心"',
  '搞个吃辣挑战，吃完免单',
  '我要做全街最便宜的',
  '请个网红来直播带货',
  '给我加10万块钱',
  '下雨天送伞，买饭送姜汤',
  '每周三会员日第二份半价',
  '把对面Coco姐的摊砸了',
  '穿玩偶服在路口跳舞揽客',
  '吃了烧心赔三倍',
  '给加班的白领晚上九点送夜宵上楼',
];
for (const t of texts) {
  const p = L.localIdeaParse({ text: t, ctx });
  const ev = I.evaluateProposal(s, p, t);
  console.log('\n▶', t, '\n  parse:', JSON.stringify(p).slice(0, 230), '\n  eval :', JSON.stringify(ev).slice(0, 420));
}
