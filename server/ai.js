// /api/ai 代理：密钥只存在于服务器环境变量里，浏览器永远拿不到。
// 两种上游：
//   AI_PROVIDER=anthropic  → 官方 SDK（@anthropic-ai/sdk），凭据由 SDK 从环境解析（ANTHROPIC_API_KEY 等）
//   AI_PROVIDER=openai     → 任意 OpenAI 兼容接口（AI_BASE_URL + AI_API_KEY + AI_MODEL），方便接入大陆可直连的模型服务
// 不设置 AI_PROVIDER 就是关闭：游戏以"本地模拟"运行，不会产生任何 API 费用。
import { SYSTEM, TASKS } from './prompts.js';

const env = process.env;
const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };

export const CONFIG = {
  provider: ['anthropic', 'openai'].includes(env.AI_PROVIDER) ? env.AI_PROVIDER : null,
  model: env.AI_MODEL || (env.AI_PROVIDER === 'anthropic' ? 'claude-opus-5-5' : ''),
  effort: env.AI_EFFORT === undefined ? 'low' : env.AI_EFFORT, // 仅 anthropic；设为空字符串则不发送
  fallbacks: env.AI_FALLBACKS !== 'off', // 仅 anthropic：安全分类器拒答时由服务端换模型重跑
  baseUrl: (env.AI_BASE_URL || '').replace(/\/+$/, ''),
  apiKey: env.AI_API_KEY || '',
  jsonMode: env.AI_JSON_MODE !== 'off', // 仅 openai：response_format={type:'json_object'}
  timeoutMs: int(env.AI_TIMEOUT_MS, 12000),
  sessionBudget: int(env.AI_SESSION_BUDGET, 120), // 每局（每个浏览器会话）最多调用次数
  dailyBudget: int(env.AI_DAILY_BUDGET, 3000), // 整个服务每天最多调用次数（防刷、控费）
  ratePerMin: int(env.AI_RATE_PER_MIN, 40), // 每个 IP 每分钟
  maxConcurrent: int(env.AI_MAX_CONCURRENT, 8),
};

function configError() {
  if (!CONFIG.provider) return 'AI_PROVIDER 未设置';
  if (!CONFIG.model) return 'AI_MODEL 未设置';
  if (CONFIG.provider === 'openai' && (!CONFIG.baseUrl || !CONFIG.apiKey)) return 'openai 兼容模式需要 AI_BASE_URL 和 AI_API_KEY';
  return null;
}
const enabled = () => !configError();

// ---------- 用量与限流（内存；单进程足够，重启清零）----------
const sessions = new Map(); // id -> {n, t}
const ips = new Map(); // ip -> [timestamps]
const stats = { day: '', dayCalls: 0, calls: 0, ok: 0, fail: 0, ms: 0, inTok: 0, outTok: 0, byTask: {}, errors: {}, rejected: {}, active: 0, started: Date.now() };
const today = () => new Date().toISOString().slice(0, 10);
function prune(now) {
  if (sessions.size > 5000) for (const [k, v] of sessions) if (now - v.t > 6 * 3600e3) sessions.delete(k);
  if (ips.size > 5000) for (const [k, v] of ips) if (!v.length || now - v[v.length - 1] > 60e3) ips.delete(k);
}
function admit(session, ip) {
  const now = Date.now();
  prune(now);
  if (stats.day !== today()) { stats.day = today(); stats.dayCalls = 0; }
  if (stats.dayCalls >= CONFIG.dailyBudget) return 'daily-budget';
  if (stats.active >= CONFIG.maxConcurrent) return 'busy';
  const hits = (ips.get(ip) || []).filter((t) => now - t < 60e3);
  if (hits.length >= CONFIG.ratePerMin) { ips.set(ip, hits); return 'rate-limit'; }
  const s = sessions.get(session) || { n: 0, t: now };
  if (s.n >= CONFIG.sessionBudget) return 'session-budget';
  s.n++; s.t = now; sessions.set(session, s);
  hits.push(now); ips.set(ip, hits);
  stats.dayCalls++;
  return null;
}

export function aiStatus() {
  const on = enabled();
  return { enabled: on, provider: on ? CONFIG.provider : null, model: on ? CONFIG.model : null, budget: on ? CONFIG.sessionBudget : 0 };
}
export function aiStats() {
  return {
    enabled: enabled(), provider: CONFIG.provider, model: CONFIG.model, upSeconds: Math.round((Date.now() - stats.started) / 1000),
    calls: stats.calls, ok: stats.ok, fail: stats.fail, avgMs: stats.ok ? Math.round(stats.ms / stats.ok) : null,
    inputTokens: stats.inTok, outputTokens: stats.outTok, today: stats.dayCalls, byTask: stats.byTask, errors: stats.errors, rejected: stats.rejected,
  };
}
export function describeConfig() {
  const err = configError();
  if (err) return `AI：未启用（${err}）→ 游戏以"本地模拟"运行`;
  return `AI：已启用 provider=${CONFIG.provider} model=${CONFIG.model} 每局上限=${CONFIG.sessionBudget} 次 每日上限=${CONFIG.dailyBudget} 次 超时=${CONFIG.timeoutMs}ms`;
}

// ---------- 解析模型输出 ----------
export function extractJSON(text) {
  if (typeof text !== 'string') return null;
  let t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { const v = JSON.parse(t); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { /* 继续找花括号 */ }
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { const v = JSON.parse(t.slice(a, b + 1)); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { return null; }
}

class UpstreamError extends Error { constructor(code, detail) { super(code); this.code = code; this.detail = detail; } }

// ---------- 上游：Anthropic（官方 SDK）----------
let anthropic = null; let Anthropic = null;
async function anthropicClient() {
  if (anthropic) return anthropic;
  try { ({ default: Anthropic } = await import('@anthropic-ai/sdk')); } catch (e) { throw new UpstreamError('sdk-missing', '请先运行 npm install'); }
  // 凭据由 SDK 自己从环境解析；这里不读、不记录、不转发密钥
  anthropic = new Anthropic({ timeout: CONFIG.timeoutMs, maxRetries: 1 });
  return anthropic;
}
const FALLBACK_MODELS = /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/;

async function callAnthropic(task, payload, signal) {
  const client = await anthropicClient();
  const T = TASKS[task];
  const output_config = {};
  if (CONFIG.effort) output_config.effort = CONFIG.effort;
  if (T.schema) output_config.format = { type: 'json_schema', schema: T.schema };
  const params = {
    model: CONFIG.model,
    max_tokens: T.maxTokens,
    system: `${SYSTEM}\n\n${T.prompt}`,
    messages: [{ role: 'user', content: JSON.stringify(payload) }],
  };
  if (Object.keys(output_config).length) params.output_config = output_config;
  let res;
  try {
    if (CONFIG.fallbacks && FALLBACK_MODELS.test(CONFIG.model)) {
      res = await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal });
    } else {
      res = await client.messages.create(params, { signal });
    }
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError) throw new UpstreamError('timeout');
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new UpstreamError('auth', e.status);
    if (e instanceof Anthropic.RateLimitError) throw new UpstreamError('upstream-rate-limit');
    if (e instanceof Anthropic.BadRequestError) throw new UpstreamError('upstream-400', e.message);
    if (e instanceof Anthropic.APIConnectionError) throw new UpstreamError('network');
    if (e instanceof Anthropic.APIError) throw new UpstreamError('upstream-' + (e.status || 'error'), e.message);
    throw e;
  }
  if (res.stop_reason === 'refusal') throw new UpstreamError('refusal');
  if (res.stop_reason === 'max_tokens') throw new UpstreamError('truncated');
  const text = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { text, inTok: res.usage?.input_tokens || 0, outTok: res.usage?.output_tokens || 0 };
}

// ---------- 上游：OpenAI 兼容接口 ----------
async function callOpenAI(task, payload, signal) {
  const T = TASKS[task];
  const body = {
    model: CONFIG.model,
    messages: [{ role: 'system', content: `${SYSTEM}\n\n${T.prompt}` }, { role: 'user', content: JSON.stringify(payload) }],
    max_tokens: T.maxTokens,
    temperature: 0.9,
  };
  if (CONFIG.jsonMode) body.response_format = { type: 'json_object' };
  let r;
  try {
    r = await fetch(`${CONFIG.baseUrl}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${CONFIG.apiKey}` }, body: JSON.stringify(body), signal });
  } catch (e) {
    throw new UpstreamError(e.name === 'AbortError' || e.name === 'TimeoutError' ? 'timeout' : 'network');
  }
  if (r.status === 401 || r.status === 403) throw new UpstreamError('auth', r.status);
  if (r.status === 429) throw new UpstreamError('upstream-rate-limit');
  if (!r.ok) throw new UpstreamError('upstream-' + r.status);
  let j;
  try { j = await r.json(); } catch (e) { throw new UpstreamError(e.name === 'AbortError' || e.name === 'TimeoutError' ? 'timeout' : 'bad-upstream-json'); }
  const choice = j.choices && j.choices[0];
  if (!choice) throw new UpstreamError('bad-upstream-json');
  if (choice.finish_reason === 'length') throw new UpstreamError('truncated');
  if (choice.finish_reason === 'content_filter') throw new UpstreamError('refusal');
  return { text: choice.message?.content || '', inTok: j.usage?.prompt_tokens || 0, outTok: j.usage?.completion_tokens || 0 };
}

// ---------- 入口 ----------
const HTTP = { 'ai-disabled': 503, 'bad-request': 400, 'unknown-task': 400, 'session-budget': 429, 'daily-budget': 429, 'rate-limit': 429, busy: 429 };

export async function handleAI(body, ip = '?') {
  const fail = (error, status) => ({ status: status || HTTP[error] || 502, body: { ok: false, error } });
  if (!enabled()) return fail('ai-disabled');
  if (!body || typeof body !== 'object') return fail('bad-request');
  const { task, payload } = body;
  const session = typeof body.session === 'string' && /^[\w-]{4,40}$/.test(body.session) ? body.session : null;
  if (!session || !payload || typeof payload !== 'object' || Array.isArray(payload)) return fail('bad-request');
  if (!Object.prototype.hasOwnProperty.call(TASKS, task)) return fail('unknown-task');
  const no = admit(session, ip);
  if (no) { stats.rejected[no] = (stats.rejected[no] || 0) + 1; return fail(no); } // 没发给上游的拒绝单独计数

  const t0 = Date.now();
  stats.calls++; stats.active++;
  const bt = stats.byTask[task] || (stats.byTask[task] = { calls: 0, ok: 0, ms: 0 });
  bt.calls++;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CONFIG.timeoutMs);
  try {
    const out = CONFIG.provider === 'anthropic' ? await callAnthropic(task, payload, ctl.signal) : await callOpenAI(task, payload, ctl.signal);
    const data = extractJSON(out.text);
    if (!data) throw new UpstreamError('bad-json');
    const ms = Date.now() - t0;
    stats.ok++; stats.ms += ms; stats.inTok += out.inTok; stats.outTok += out.outTok; bt.ok++; bt.ms += ms;
    console.log(`[ai] ${task} ok ${ms}ms in=${out.inTok} out=${out.outTok}`);
    return { status: 200, body: { ok: true, data, ms } };
  } catch (e) {
    const code = e instanceof UpstreamError ? e.code : 'internal';
    stats.fail++; stats.errors[code] = (stats.errors[code] || 0) + 1;
    // 只记错误类别和上游给的简短原因，不记录玩家输入与任何凭据
    console.log(`[ai] ${task} FAIL ${code} ${Date.now() - t0}ms${e instanceof UpstreamError && e.detail ? ' ' + String(e.detail).slice(0, 160) : ''}`);
    if (!(e instanceof UpstreamError)) console.error(e);
    return fail(code, code === 'timeout' ? 504 : 502);
  } finally {
    clearTimeout(timer); stats.active--;
  }
}
