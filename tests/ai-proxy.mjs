// AI 代理协议测试：对着"模拟上游"跑通两种上游形状，并覆盖失败路径。
// 这只能证明"管道是通的、坏输出会被拦下并降级"，不能证明真实模型的台词质量——那需要真实密钥，见 docs/AI-PROTOCOL.md。
//   node tests/ai-proxy.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMock } from './mock-llm.mjs';
import * as Flow from '../public/js/engine/flow.js';
import { packScene, sceneVctx, packIdea, ideaVctx, packChatter, packAdvisor, packRival, packEnding } from '../public/js/ai/index.js';
import { validateTask } from '../public/js/ai/validate.js';
import { evaluateProposal } from '../public/js/engine/ideas.js';
import { scriptLines } from '../public/js/engine/advisor.js';
import { suggestStock } from '../public/js/engine/game.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE_KEY = 'mock-key-not-a-real-secret';
let pass = 0; let fail = 0;
const ok = (cond, name, extra = '') => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name} ${extra}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer(env) {
  const port = 8900 + Math.floor(Math.random() * 500);
  const clean = { ...process.env };
  for (const k of Object.keys(clean)) if (/^(AI_|ANTHROPIC_)/.test(k)) delete clean[k];
  const child = spawn(process.execPath, ['server/server.js'], { cwd: ROOT, env: { ...clean, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 50; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/api/ai/status`); if (r.ok) break; } catch (e) { /* 还没起来 */ } await sleep(100); }
  return { port, base: `http://127.0.0.1:${port}`, log: () => log, stop: () => new Promise((r) => { child.on('exit', r); child.kill(); }) };
}

// 造一局真实的游戏状态，取出各任务在浏览器里会发出的事实包
function fixtures() {
  const s = Flow.start(20261);
  Flow.begin(s, s.world.spotOrder[0], 'hefan', 80);
  let scene = null; let report = null;
  for (let d = 0; d < 9; d++) {
    const m = Flow.morning(s);
    if (m.scene) { if (!scene && m.scene.options.length >= 2) scene = JSON.parse(JSON.stringify(m.scene)); let sc = m.scene; let n = 0; while (sc && n++ < 8) { const r = Flow.resolveScene(s, sc, sc.options.find((o) => !o.disabled).id); sc = r.next; } }
    s.products.forEach((p) => { p.stock = suggestStock(s, p); });
    const o = Flow.open(s); report = o.report;
    if (o.scene) { if (!scene) scene = JSON.parse(JSON.stringify(o.scene)); let sc = o.scene; let n = 0; while (sc && n++ < 8) { const r = Flow.resolveScene(s, sc, sc.options.find((x) => !x.disabled).id); sc = r.next; } }
    Flow.night(s, {});
    if (d < 8) Flow.advance(s);
  }
  const session = Flow.startAdvisor(s);
  const must = scriptLines(session, 0, {}).lines.map((x) => x[1]);
  const rival = s.world.rivals[0];
  const ending = Flow.quit(JSON.parse(JSON.stringify(s)));
  return { s, scene, report, session, must, rival, ending: ending.ending || ending };
}

async function post(base, task, payload, session = 'sess-test-1') {
  const { _local, ...wire } = payload;
  const r = await fetch(`${base}/api/ai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task, payload: wire, session }) });
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch (e) { /* 留空 */ }
  return { status: r.status, j, text };
}

async function suite(label, env, mock) {
  console.log(`\n== ${label} ==`);
  const setMode = (mode) => fetch(`http://127.0.0.1:${mock.port}/__mode`, { method: 'POST', body: JSON.stringify({ mode }) });
  const last = async () => (await (await fetch(`http://127.0.0.1:${mock.port}/__last`)).json());
  const srv = await startServer({ ...env, AI_TIMEOUT_MS: '1500', AI_RATE_PER_MIN: '2000', AI_SESSION_BUDGET: '60' });
  try {
    const F = fixtures();
    ok(!!F.scene, '取到了一个场景');
    const st = await (await fetch(`${srv.base}/api/ai/status`)).json();
    ok(st.enabled === true && st.provider === env.AI_PROVIDER && st.model === 'mock-model', 'status 报告已启用', JSON.stringify(st));
    ok(!JSON.stringify(st).includes(FAKE_KEY), 'status 不含密钥');

    // 1) 六个任务：正常路径 + 浏览器端同款校验
    await setMode('ok');
    const sp = packScene(F.s, F.scene, '行吧，就 12 块一份，给我来 40 份');
    let r = await post(srv.base, 'scene_reply', sp);
    ok(r.status === 200 && r.j.ok, 'scene_reply 200', r.text);
    let v = validateTask('scene_reply', r.j.data, sceneVctx(F.s, F.scene));
    ok(v.ok && v.data.choose === sp.options[0].id && v.data.price === 12 && v.data.units === 40, 'scene_reply 通过校验并带出价格/份数', JSON.stringify(v));
    ok(!r.text.includes(FAKE_KEY), '响应不含密钥');
    const L = await last();
    ok(/【任务：scene_reply】/.test(JSON.stringify(L.last.body)), '提示词带了任务说明');
    if (env.AI_PROVIDER === 'anthropic') {
      ok(L.last.headers['x-api-key'] === FAKE_KEY || L.last.headers.authorization === `Bearer ${FAKE_KEY}`, '密钥只走请求头（由 SDK 决定用哪个头）');
      ok(!JSON.stringify(L.last.body).includes(FAKE_KEY), '请求体不含密钥');
      ok(L.last.body.output_config && L.last.body.output_config.effort === 'low' && L.last.body.output_config.format.type === 'json_schema', 'anthropic: effort=low + json_schema 结构化输出');
      ok(typeof L.last.body.system === 'string' && L.last.body.max_tokens >= 1000 && !('temperature' in L.last.body) && !('thinking' in L.last.body), 'anthropic: 不发送 temperature / thinking');
    } else {
      ok(L.last.headers.authorization === `Bearer ${FAKE_KEY}`, '密钥走 Authorization 请求头');
      ok(L.last.body.response_format && L.last.body.response_format.type === 'json_object', 'openai: json_object 模式');
    }
    ok(!('_local' in JSON.parse(L.last.body.messages[L.last.body.messages.length - 1].content)), '_local 没有发往上游');

    const ip = packIdea(F.s, '给工地的师傅免费加饭，再打个九折试三天');
    r = await post(srv.base, 'idea_parse', ip);
    v = validateTask('idea_parse', r.j && r.j.data, ideaVctx());
    ok(r.status === 200 && v.ok && v.data.parts.length === 2, 'idea_parse 通过校验', r.text);
    const ev = evaluateProposal(F.s, v.data, ip.text);
    ok(ev.ok && ev.cards.length === 2, 'idea_parse 结果能被引擎定价', JSON.stringify(ev).slice(0, 200));

    const ap = packAdvisor(F.session, 0, {}, [], F.must);
    r = await post(srv.base, 'advisor_turn', ap);
    v = validateTask('advisor_turn', r.j && r.j.data, { facts: { p: ap } });
    ok(r.status === 200 && v.ok && v.data.lines.length >= 1, 'advisor_turn 通过校验', r.text + JSON.stringify(v));

    const rp = packRival(F.s, F.rival);
    r = await post(srv.base, 'rival_decide', rp.payload);
    v = validateTask('rival_decide', r.j && r.j.data, rp.vctx);
    ok(r.status === 200 && v.ok && v.data.id === rp.payload.legal[0].id, 'rival_decide 通过校验', r.text);

    const cp = packChatter(F.s, F.report);
    r = await post(srv.base, 'daily_chatter', cp);
    v = validateTask('daily_chatter', r.j && r.j.data, { facts: cp.facts });
    ok(r.status === 200 && v.ok && v.data.msgs.length === 3, 'daily_chatter 通过校验', r.text + JSON.stringify(v));

    const ep = packEnding(F.ending);
    r = await post(srv.base, 'ending_comment', ep.payload);
    v = validateTask('ending_comment', r.j && r.j.data, ep.vctx);
    ok(r.status === 200 && v.ok, 'ending_comment 通过校验', r.text + JSON.stringify(v));

    // 2) 代码围栏包着的 JSON 也能解析
    await setMode('fenced');
    r = await post(srv.base, 'rival_decide', rp.payload);
    ok(r.status === 200 && r.j.ok && r.j.data.id, '围栏 JSON 可解析');

    // 3) 不是 JSON → 502 bad-json（浏览器端会退回本地模拟）
    await setMode('garbage');
    r = await post(srv.base, 'daily_chatter', cp);
    ok(r.status === 502 && r.j.error === 'bad-json', '胡话 → bad-json', r.text);

    // 4) 编数字 → 服务器照常转发，浏览器端校验拦下
    await setMode('hallucinate');
    r = await post(srv.base, 'daily_chatter', cp);
    v = validateTask('daily_chatter', r.j.data, { facts: cp.facts });
    ok(r.status === 200 && !v.ok && /numbers/.test(v.why), '群聊里编的数字被拦下', JSON.stringify(v));
    r = await post(srv.base, 'advisor_turn', ap);
    v = validateTask('advisor_turn', r.j.data, { facts: { p: ap } });
    ok(!v.ok && /numbers/.test(v.why), '盘哥编的数字被拦下', JSON.stringify(v));
    r = await post(srv.base, 'ending_comment', ep.payload);
    v = validateTask('ending_comment', r.j.data, ep.vctx);
    ok(!v.ok && /numbers/.test(v.why), '结局里编的数字被拦下', JSON.stringify(v));
    r = await post(srv.base, 'scene_reply', sp);
    v = validateTask('scene_reply', r.j.data, sceneVctx(F.s, F.scene));
    ok(!v.ok && /numbers/.test(v.why), '对白里编的数字被拦下', JSON.stringify(v));

    // 5) 非法选择：对手动作被拒；场景选项被置空；不存在的原语被丢弃
    await setMode('illegal');
    r = await post(srv.base, 'rival_decide', rp.payload);
    v = validateTask('rival_decide', r.j.data, rp.vctx);
    ok(!v.ok && v.why === 'illegal-action', '对手的非法动作被拒');
    r = await post(srv.base, 'scene_reply', sp);
    v = validateTask('scene_reply', r.j.data, sceneVctx(F.s, F.scene));
    ok(v.ok && v.data.choose === null, '不存在的选项 → choose=null');
    r = await post(srv.base, 'idea_parse', ip);
    v = validateTask('idea_parse', r.j.data, ideaVctx());
    ok(!v.ok && v.why === 'no-parts', '不存在的原语（印钞）被丢弃');

    // 6) 上游故障
    await setMode('slow');
    const t0 = Date.now();
    r = await post(srv.base, 'rival_decide', rp.payload);
    ok(r.status === 504 && r.j.error === 'timeout' && Date.now() - t0 < 4000, `超时 → 504（${Date.now() - t0}ms）`, r.text);
    await setMode('http500');
    r = await post(srv.base, 'rival_decide', rp.payload);
    ok(r.status === 502 && r.j.error === 'upstream-500', '上游 500 → upstream-500', r.text);
    await setMode('http401');
    r = await post(srv.base, 'rival_decide', rp.payload);
    ok(r.status === 502 && r.j.error === 'auth', '上游 401 → auth', r.text);
    await setMode('http429');
    r = await post(srv.base, 'rival_decide', rp.payload);
    ok(r.status === 502 && r.j.error === 'upstream-rate-limit', '上游 429 → upstream-rate-limit', r.text);
    await setMode('refusal');
    r = await post(srv.base, 'rival_decide', rp.payload);
    ok(r.status === 502 && r.j.error === 'refusal', '拒答 → refusal', r.text);
    await setMode('truncated');
    r = await post(srv.base, 'rival_decide', rp.payload);
    ok(r.status === 502 && r.j.error === 'truncated', '截断 → truncated', r.text);
    ok(!srv.log().includes(FAKE_KEY), '服务器日志不含密钥');

    // 7) 请求校验
    await setMode('ok');
    r = await post(srv.base, 'drop_table', rp.payload);
    ok(r.status === 400 && r.j.error === 'unknown-task', '未知任务 → 400');
    r = await post(srv.base, 'constructor', rp.payload);
    ok(r.status === 400 && r.j.error === 'unknown-task', '原型链上的名字不算任务');
    r = await post(srv.base, 'rival_decide', rp.payload, '../../etc');
    ok(r.status === 400, '非法 session → 400');
    r = await fetch(`${srv.base}/api/ai`, { method: 'POST', body: '{"task":"rival_decide","payload":{"x":"' + 'a'.repeat(30000) + '"},"session":"abcd"}' });
    ok(r.status === 413, '超大请求 → 413');
    r = await fetch(`${srv.base}/api/ai`, { method: 'POST', body: 'not json' });
    ok(r.status === 400, '坏 JSON → 400');

    // 8) 每局预算：60 次后拒绝，且不再打上游
    const before = (await last()).count;
    let codes = [];
    for (let i = 0; i < 63; i++) { const x = await post(srv.base, 'rival_decide', rp.payload, 'sess-budget'); codes.push(x.status); }
    ok(codes.slice(0, 60).every((c) => c === 200) && codes.slice(60).every((c) => c === 429), '每局预算 60 次后 429', codes.slice(56).join(','));
    ok((await last()).count - before === 60, '超预算后不再请求上游');

    // 9) 统计接口（仅本机）
    const stats = await (await fetch(`${srv.base}/api/ai/stats`)).json();
    ok(stats.calls > 70 && stats.ok > 60 && stats.avgMs >= 0 && stats.errors.timeout === 1 && stats.inputTokens > 0, '统计接口有调用数/延迟/token', JSON.stringify(stats).slice(0, 300));
    ok(stats.rejected && stats.rejected['session-budget'] === 3, '被预算/限流挡下的请求单独计数', JSON.stringify(stats.rejected));
    console.log(`  上游调用 ${stats.calls} 次，成功 ${stats.ok}，平均 ${stats.avgMs}ms（模拟上游，延迟不代表真实模型）`);
  } finally { await srv.stop(); }
}

const mock = await startMock(0);
try {
  await suite('Anthropic Messages（官方 SDK → 模拟上游）', { AI_PROVIDER: 'anthropic', AI_MODEL: 'mock-model', ANTHROPIC_API_KEY: FAKE_KEY, ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.port}` }, mock);
  await suite('OpenAI 兼容（fetch → 模拟上游）', { AI_PROVIDER: 'openai', AI_MODEL: 'mock-model', AI_API_KEY: FAKE_KEY, AI_BASE_URL: `http://127.0.0.1:${mock.port}/v1` }, mock);

  console.log('\n== Anthropic 默认模型：拒答时的服务端换模型（fallbacks）请求形状 ==');
  const fb = await startServer({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: FAKE_KEY, ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.port}` });
  try {
    await fetch(`http://127.0.0.1:${mock.port}/__mode`, { method: 'POST', body: JSON.stringify({ mode: 'ok' }) });
    const st = await (await fetch(`${fb.base}/api/ai/status`)).json();
    ok(st.enabled && st.model === 'claude-opus-5-5', '默认模型 claude-opus-5-5', JSON.stringify(st));
    const r = await post(fb.base, 'rival_decide', { legal: [{ id: 'hold', label: '按兵不动' }] });
    const L = (await (await fetch(`http://127.0.0.1:${mock.port}/__last`)).json()).last;
    ok(r.status === 200 && r.j.data.id === 'hold', '默认模型路径可用', r.text);
    ok(L.body.fallbacks === 'default' && /server-side-fallback-2026-07-01/.test(L.headers['anthropic-beta'] || ''), 'fallbacks=default + beta 头', JSON.stringify(L.headers['anthropic-beta']));
  } finally { await fb.stop(); }

  console.log('\n== 未配置 ==');
  const off = await startServer({});
  try {
    const st = await (await fetch(`${off.base}/api/ai/status`)).json();
    ok(st.enabled === false && st.model === null, '未配置 → enabled=false');
    const r = await fetch(`${off.base}/api/ai`, { method: 'POST', body: JSON.stringify({ task: 'rival_decide', payload: {}, session: 'abcd' }) });
    ok(r.status === 503, '未配置 → 503');
  } finally { await off.stop(); }
  const half = await startServer({ AI_PROVIDER: 'openai', AI_MODEL: 'x' });
  try {
    const st = await (await fetch(`${half.base}/api/ai/status`)).json();
    ok(st.enabled === false, '配置不全（缺地址/密钥）→ enabled=false');
  } finally { await half.stop(); }
} finally { await mock.close(); }

console.log(`\nai-proxy: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
