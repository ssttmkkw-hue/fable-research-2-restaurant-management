const root = new URL('../../', import.meta.url).href;
const { BOTS, playBot } = await import(root + 'tests/bots.mjs');
const { buildEnding } = await import(root + 'public/js/engine/ending.js');
for (const b of Object.keys(BOTS)) {
  const g = {}; const titles = {}; let sc = 0; const N = 12;
  for (let i = 0; i < N; i++) { const { state } = playBot(1001 + i, b); const e = buildEnding(state); g[e.grade] = (g[e.grade] || 0) + 1; titles[e.title] = (titles[e.title] || 0) + 1; sc += e.score; }
  console.log(BOTS[b].name.padEnd(14), 'avg', Math.round(sc / N), JSON.stringify(g), Object.entries(titles).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}×${v}`).join(' '));
}
