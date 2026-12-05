// AI 输出校验：结构、长度、以及"不许编数字"。
// 规则：台词里出现的每一个 ≥ 11 的数字，都必须能在给模型的事实包(facts)里找到（允许四舍五入/百分比换算）。

export function flattenNumbers(obj, out = new Set()) {
  if (obj == null) return out;
  if (typeof obj === 'number' && Number.isFinite(obj)) {
    const a = Math.abs(obj);
    out.add(round(a, 0)); out.add(round(a, 1)); out.add(Math.floor(a)); out.add(Math.ceil(a));
    if (a >= 100) { out.add(Math.round(a / 10) * 10); out.add(Math.round(a / 100) * 100); }
    if (a >= 10000) out.add(round(a / 10000, 1)); // "2.4 万"
    if (a > 0 && a < 1) out.add(Math.round(a * 100)); // 0.23 -> 23%
  } else if (typeof obj === 'string') {
    for (const n of extractNumbers(obj)) out.add(n);
  } else if (Array.isArray(obj)) obj.forEach((x) => flattenNumbers(x, out));
  else if (typeof obj === 'object') for (const k in obj) flattenNumbers(obj[k], out);
  return out;
}
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

export function extractNumbers(text) {
  const out = [];
  const re = /\d+(?:\.\d+)?/g;
  let m;
  while ((m = re.exec(String(text)))) out.push(Number(m[0]));
  return out;
}

// 返回未在事实包中出现的数字（"可疑数字"）
export function unknownNumbers(text, facts, extraAllowed = []) {
  const allowed = flattenNumbers(facts);
  for (const n of extraAllowed) allowed.add(n);
  // 常识性数字放行：小整数、常见整数比例、常见日期/倍数说法
  const common = new Set([12, 15, 20, 24, 25, 28, 30, 50, 60, 100, 365, 1000, 10000, 12315, 8888]);
  const bad = [];
  for (const n of extractNumbers(text)) {
    if (n <= 10) continue;
    if (common.has(n)) continue;
    if (allowed.has(n) || allowed.has(round(n, 0)) || allowed.has(round(n, 1))) continue;
    bad.push(n);
  }
  return bad;
}

export function cleanText(s, max = 220) {
  if (typeof s !== 'string') return '';
  return s.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// 各任务的结构校验。返回 {ok, data, why}
export function validateTask(task, data, ctx = {}) {
  if (!data || typeof data !== 'object') return { ok: false, why: 'not-object' };
  switch (task) {
    case 'scene_reply': {
      const ids = (ctx.options || []).map((o) => o.id);
      const out = { choose: null, reply: cleanText(data.reply, 160), tone: ['warm', 'neutral', 'cold', 'rude'].includes(data.tone) ? data.tone : 'neutral' };
      if (data.choose != null && ids.includes(String(data.choose))) out.choose = String(data.choose);
      if (Number.isFinite(Number(data.price)) && Number(data.price) > 0) out.price = Number(data.price);
      if (Number.isFinite(Number(data.units)) && Number(data.units) > 0) out.units = Math.round(Number(data.units));
      if (!out.reply) return { ok: false, why: 'empty-reply' };
      const bad = unknownNumbers(out.reply, ctx.facts || {}, [out.price, out.units].filter(Boolean));
      if (bad.length > 1) return { ok: false, why: 'numbers:' + bad.join(',') };
      return { ok: true, data: out };
    }
    case 'idea_parse': {
      const out = {};
      if (data.reject) out.reject = { text: cleanText(typeof data.reject === 'string' ? data.reject : data.reject.text, 160) };
      if (data.clarify) out.clarify = cleanText(data.clarify, 160);
      if (data.redirect) out.redirect = cleanText(data.redirect, 160);
      out.title = cleanText(data.title, 20); out.pitch = cleanText(data.pitch, 120);
      out.parts = Array.isArray(data.parts) ? data.parts.slice(0, 3).filter((p) => p && typeof p.prim === 'string' && (ctx.prims || []).includes(p.prim)).map((p) => ({ prim: p.prim, params: p.params && typeof p.params === 'object' ? p.params : {}, fit: Math.max(0, Math.min(1, Number(p.fit) || 0.5)) })) : [];
      if (!out.parts.length && !out.reject && !out.clarify && !out.redirect) return { ok: false, why: 'no-parts' };
      return { ok: true, data: out };
    }
    case 'advisor_turn': {
      const lines = (Array.isArray(data.lines) ? data.lines : []).map((x) => cleanText(x, 150)).filter(Boolean).slice(0, 6);
      if (!lines.length) return { ok: false, why: 'no-lines' };
      const bad = unknownNumbers(lines.join(' '), ctx.facts || {});
      if (bad.length) return { ok: false, why: 'numbers:' + bad.join(',') };
      const danmaku = (Array.isArray(data.danmaku) ? data.danmaku : []).map((x) => cleanText(x, 30)).filter(Boolean).slice(0, 8).filter((t) => !unknownNumbers(t, ctx.facts || {}).length);
      return { ok: true, data: { lines, danmaku } };
    }
    case 'rival_decide': {
      const ids = (ctx.legal || []).map((a) => a.id);
      if (!ids.includes(String(data.id))) return { ok: false, why: 'illegal-action' };
      return { ok: true, data: { id: String(data.id), why: cleanText(data.why, 60), line: cleanText(data.line, 60) } };
    }
    case 'daily_chatter': {
      const msgs = (Array.isArray(data.msgs) ? data.msgs : []).slice(0, 5).map((m) => ({ who: cleanText(m && m.who, 10), text: cleanText(m && m.text, 60) })).filter((m) => m.who && m.text);
      if (!msgs.length) return { ok: false, why: 'no-msgs' };
      const bad = unknownNumbers(msgs.map((m) => m.text).join(' '), ctx.facts || {});
      if (bad.length) return { ok: false, why: 'numbers:' + bad.join(',') };
      return { ok: true, data: { msgs } };
    }
    case 'ending_comment': {
      const quote = cleanText(data.quote, 160);
      if (!quote) return { ok: false, why: 'empty' };
      const bad = unknownNumbers(quote + ' ' + (data.epilogue || ''), ctx.facts || {});
      if (bad.length) return { ok: false, why: 'numbers:' + bad.join(',') };
      return { ok: true, data: { quote, epilogue: cleanText(data.epilogue, 200) } };
    }
    default: return { ok: false, why: 'unknown-task' };
  }
}
