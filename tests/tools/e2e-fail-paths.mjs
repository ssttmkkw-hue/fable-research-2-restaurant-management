// 失败路径实机检查：现金见底 → 借钱 / 认赔；以及主动收摊。用法：node fail.mjs <giveup|loan|quit> <outdir>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8787';
const [mode, out] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'zh-CN' }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const has = async (sel) => (await p.locator(sel).count()) > 0;
const shot = async (n) => { await p.waitForTimeout(350); await p.screenshot({ path: `${out}/${mode}-${n}.png` }); };
await p.goto(BASE + '/'); await p.fill('.seedrow input', '9090'); await p.click('#btn-new'); await p.click('#btn-intro');
await p.waitForSelector('.pano'); await p.click('#btn-look'); await p.waitForTimeout(300); await p.click('#btn-choose'); await p.waitForSelector('#btn-begin');
await p.click('[data-spot]'); await p.click('[data-cat="baozi"]'); await p.click('#btn-begin');
const scene = async () => { for (let i = 0; i < 10; i++) { await p.waitForSelector('.opt, #btn-scene-done'); if (await has('#btn-scene-done')) { await p.click('#btn-scene-done'); return; } await p.locator('.opt:not(.disabled)').last().click(); await p.waitForTimeout(450); } };
for (let d = 1; d <= 4; d++) {
  await p.waitForSelector('#btn-open, .scene-head, #end-title'); if (await has('#end-title')) break;
  if (await has('.scene-head')) await scene();
  await p.waitForSelector('#btn-open');
  if (mode === 'quit' && d === 2) {
    await p.click('#tb-more'); await p.waitForTimeout(300);
    await p.locator('.sheet .scroll, .sheet').last().evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await shot('more-bottom');
    await p.getByRole('button', { name: '收摊', exact: true }).click(); await shot('quit-confirm');
    await p.locator('.sheet .btn:not(.paper)').last().click(); await p.waitForSelector('#end-title'); break;
  }
  if (mode !== 'quit' && d === 2) await p.evaluate(() => { window.__app.state.cash = 40; });
  await p.click('#btn-open'); if (await has('.sheet .btn:not(.paper)')) await p.click('.sheet .btn:not(.paper)');
  await p.waitForSelector('.runview'); await p.locator('.runview').click({ position: { x: 100, y: 300 } }).catch(() => {});
  await p.waitForSelector('#btn-close'); if (d === 2) await shot('settle'); await p.click('#btn-close');
  for (let g = 0; g < 8; g++) {
    await p.waitForSelector('#btn-sleep, .scene-head, #btn-open, #end-title');
    if (await has('#end-title') || await has('#btn-open')) break;
    if (await has('.scene-head')) { await scene(); continue; }
    if (await has('#btn-giveup')) {
      await shot('broke');
      if (mode === 'giveup') { await p.click('#btn-giveup'); await shot('giveup-confirm'); await p.locator('.sheet .btn:not(.paper)').last().click(); continue; }
      await p.click('#btn-loan-family'); await shot('after-loan');
    }
    await p.click('#btn-sleep'); await p.waitForTimeout(250);
  }
}
if (await has('#end-title')) { await shot('ending'); console.log(mode, '结局：', await p.locator('#end-title').innerText()); }
else { const st = await p.evaluate(() => ({ day: __app.state.day, cash: Math.round(__app.state.cash), loans: __app.state.loans })); console.log(mode, '继续经营：', JSON.stringify(st)); await shot('continue'); }
console.log('errors:', errs);
await b.close();
