// 浏览器实机试玩（Playwright，手机视口）。用法：
//   node tests/e2e-play.mjs [--seed 20261] [--days 28] [--shots dir] [--base http://localhost:8787] [--style prudent|yes|free]
// 走真实界面：点按钮、读小票、处理场景对话；记录每天用时、控制台错误、存档恢复。
import { createRequire } from 'node:module';
// playwright 是全局预装的（CommonJS）；没有装进本项目，所以用 require 解析
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SEED = arg('seed', '20261'); const DAYS = Number(arg('days', '28')); const SHOTS = arg('shots', ''); const BASE = arg('base', 'http://localhost:8787');
const STYLE = arg('style', 'prudent'); const RELOAD_AT = Number(arg('reload', '0')); const QUIET = process.argv.includes('--quiet');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-CN' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
let shotN = 0;
let nightShot = false;
const shot = async (name) => { if (!SHOTS) return; await page.waitForTimeout(380); await page.screenshot({ path: `${SHOTS}/${String(++shotN).padStart(2, '0')}-${name}.png` }); };
const log = (...a) => { if (!QUIET) console.log(...a); };
const st = () => page.evaluate(() => { const s = window.__app.state; return s ? { day: s.day, phase: s.phase, cash: Math.round(s.cash), pending: !!s.pendingScene, spot: s.spotId, cat: s.products[0] && s.products[0].cat } : null; });
const click = async (sel, opt = {}) => { await page.locator(sel).first().click({ timeout: 8000, ...opt }); };
const has = async (sel) => (await page.locator(sel).count()) > 0;

async function playScene(tag) {
  // 处理一个场景（可能多步），直到出现"继续"
  for (let step = 0; step < 12; step++) {
    await page.waitForSelector('.opt, #btn-scene-done', { timeout: 15000 });
    if (await has('#btn-scene-done')) { if (step <= 1) await shot(tag + '-result'); await click('#btn-scene-done'); return; }
    if (step === 0) await shot(tag);
    const head = await page.locator('.scene-head').innerText().catch(() => '');
    const opts = page.locator('.opt:not(.disabled)');
    const n = await opts.count();
    let idx = n - 1; // 谨慎：倾向最后一个（通常是拒绝/稳妥）
    if (STYLE === 'yes') idx = 0;
    if (STYLE === 'prudent') {
      const labels = await opts.allInnerTexts();
      // 朴素偏好：接订单、办证、听劝、调查清楚
      const prefer = labels.findIndex((t) => /接！|办|打听|调查|问清|验货|还钱|认真|换|道歉|赔|听|好料|参加/.test(t));
      idx = prefer >= 0 ? prefer : n - 1;
    }
    if (STYLE === 'free' && step === 0 && await has('.freebox input')) {
      await page.fill('.freebox input', '行，就按你说的办，谢谢啊');
      await click('.freebox button');
      await page.waitForTimeout(900);
      continue;
    }
    log(`    [场景] ${head.replace(/\n/g, ' ')} → ${(await opts.nth(idx).innerText()).split('\n')[0]}`);
    await opts.nth(idx).click();
    await page.waitForTimeout(500);
  }
}

const t0 = Date.now();
await page.goto(BASE + '/');
await page.waitForSelector('#btn-new');
await shot('title');
await page.fill('.seedrow input', String(SEED));
await click('#btn-new');
await page.waitForSelector('#btn-intro');
await page.waitForTimeout(2300);
await shot('intro');
await click('#btn-intro');

// 观察：每个方向看午市，再补两个时段
await page.waitForSelector('.pano');
for (let i = 0; i < 4; i++) {
  if (await has('#btn-look')) await click('#btn-look');
  await page.waitForTimeout(250);
  if (i === 0) { await shot('observe'); if (await has('.hot')) { await click('.hot'); await page.waitForTimeout(300); await shot('observe-clue'); await click('.sheet .sh-h button'); } }
  await click('.pano .arrow.r');
  await page.waitForTimeout(150);
}
await click('.slot-tabs button[data-slot="evening"]'); if (await has('#btn-look')) await click('#btn-look');
await click('.pano .arrow.r'); if (await has('#btn-look')) await click('#btn-look');
await shot('observe-evening');
await click('#btn-choose');
await page.waitForSelector('#btn-begin');
// 选址：选一个能做午市的；品类按 --cat 或默认盒饭/猪脚饭
const spots = await page.locator('[data-spot]').evaluateAll((els) => els.map((e) => e.getAttribute('data-spot')));
const wantSpot = arg('spot', spots.find((x) => ['site', 'office', 'resid', 'school'].includes(x)) || spots[0]);
await click(`[data-spot="${wantSpot}"]`);
const wantCat = arg('cat', wantSpot === 'site' ? 'hefan' : wantSpot === 'nightmkt' ? 'bbq' : 'zhujiao');
await click(`[data-cat="${wantCat}"]`);
await shot('choose');
await click('#btn-begin');

const dayTimes = []; let ended = false;
for (let d = 1; d <= DAYS && !ended; d++) {
  const td = Date.now();
  // 早晨场景？
  await page.waitForSelector('#btn-open, .scene-head', { timeout: 15000 });
  if (await has('.scene-head')) await playScene(`d${d}-morning`);
  await page.waitForSelector('#btn-open');
  const s0 = await st();
  if (d === 1) await shot('prep');
  if (d === 3 && SHOTS) { await click('#tb-ideas'); await page.fill('#idea-input', '给工地的师傅们免费续饭，再建个微信群接龙预订'); await click('#btn-idea-parse'); await page.waitForSelector('#proposal, .propcard'); await shot('idea'); if (await has('#btn-idea-go:not(.disabled)')) await click('#btn-idea-go'); await page.waitForTimeout(200); if (await has('.sheet .sh-h button')) await click('.sheet .sh-h button'); }
  if (d === 4 && SHOTS) { await click('#tb-gear'); await shot('gear'); await click('.sheet .sh-h button'); await click('#tb-rival'); await shot('rivals'); await click('.sheet .sh-h button'); await click('#tb-ledger'); await shot('ledger'); await click('.sheet .sh-h button'); await click('#tb-cust'); await shot('customers'); await click('.sheet .sh-h button'); await click('#tb-more'); await shot('more'); await click('.sheet .sh-h button'); }
  if (RELOAD_AT === d) { await page.reload(); await page.waitForSelector('#btn-continue'); await click('#btn-continue'); await page.waitForSelector('#btn-open, .scene-head'); if (await has('.scene-head')) await playScene(`d${d}-resumed`); const s1 = await st(); log(`    [存档恢复] 第 ${s1.day} 天，现金 ${s1.cash}（刷新前 ${s0.cash}）`); if (s1.cash !== s0.cash || s1.day !== s0.day) errors.push('SAVE MISMATCH'); }
  await click('#btn-open');
  if (await has('.sheet .btn:not(.paper)')) await click('.sheet .btn:not(.paper)'); // 确认弹层
  await page.waitForSelector('.runview', { timeout: 8000 });
  if (d === 1 || d === 2) { await page.waitForTimeout(2600); await shot(`run-d${d}`); }
  if (d > 2 || !SHOTS) await page.locator('.runview').click({ position: { x: 100, y: 300 } }).catch(() => {});
  await page.waitForSelector('#btn-close', { timeout: 40000 });
  const profit = await page.locator('#profit-v').innerText();
  if (d <= 2 || d === 8) { await page.waitForTimeout(400); await shot(`settle-d${d}`); }
  await click('#btn-close');
  // 收摊之后：可能有傍晚的事、可能有夜间新闻/连麦/借钱；夜里无事时会直接到第二天早上
  for (let guard = 0; guard < 12; guard++) {
    await page.waitForSelector('#btn-sleep, .scene-head, #btn-open, #end-title', { timeout: 20000 });
    if (await has('#end-title')) break;
    const cur = await st();
    if (cur.day > d) break;
    if (await has('.scene-head')) { await playScene(`d${d}-evening`); await page.waitForTimeout(200); continue; }
    if (await has('#btn-live')) {
      await shot(`night-invite-d${d}`);
      await click('#btn-live');
      for (let k = 0; k < 8; k++) { await page.waitForSelector('.opt, #btn-live-end', { timeout: 20000 }); if (await has('#btn-live-end')) break; if (k === 2) await shot(`live-d${d}`); await page.locator('.opt').first().click(); await page.waitForTimeout(700); }
      await shot(`live-end-d${d}`);
      await click('#btn-live-end');
      await page.waitForTimeout(250);
      continue; // 下播后：有夜间新闻就回到夜间页，没有就直接天亮
    }
    if (await has('#btn-loan-family')) await click('#btn-loan-family'); else if (await has('#btn-loan-online')) await click('#btn-loan-online');
    if (!nightShot && d >= 2) { nightShot = true; await shot(`night-d${d}`); }
    await click('#btn-sleep');
    await page.waitForTimeout(250);
  }
  const s1 = await st();
  log(`第 ${d} 天 净利 ${profit} 现金 ${s1.cash}  (${((Date.now() - td) / 1000).toFixed(1)}s)`);
  dayTimes.push(Date.now() - td);
  if (await has('#end-title')) ended = true;
}
if (ended || await has('#end-title')) {
  await page.waitForTimeout(600);
  await shot('ending');
  if (SHOTS) { await page.locator('#sharecanvas').scrollIntoViewIfNeeded(); await page.waitForTimeout(200); await shot('ending-share'); const data = await page.evaluate(() => document.getElementById('sharecanvas').toDataURL('image/png')); fs.writeFileSync(`${SHOTS}/share-card.png`, Buffer.from(data.split(',')[1], 'base64')); }
  log('结局：', await page.locator('#end-title').innerText());
}
const total = (Date.now() - t0) / 1000;
console.log(JSON.stringify({ seed: SEED, style: STYLE, days: dayTimes.length, botSeconds: Math.round(total), avgDaySeconds: +(dayTimes.reduce((a, b) => a + b, 0) / Math.max(1, dayTimes.length) / 1000).toFixed(1), errors: errors.slice(0, 10) }));
await browser.close();
process.exit(errors.length ? 1 : 0);
