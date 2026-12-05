// 模拟上游模型服务（只用于测试代理的协议、校验、超时与降级路径）。
// 同时实现 Anthropic Messages（/v1/messages）和 OpenAI 兼容（/v1/chat/completions）两种形状。
// 它不是模型：输出是按任务硬编码的。正式游戏永远不会连它。
//
//   node tests/mock-llm.mjs [port]          单独启动（默认 8799）
//   POST /__mode {"mode":"ok|fenced|garbage|hallucinate|illegal|slow|http500|http401|http429|refusal|truncated"}
//   GET  /__last                            最近一次请求的头与体（测试用来确认密钥走的是请求头、提示词带了任务）
import http from 'node:http';

export function startMock(port = 0) {
  let mode = 'ok';
  let last = null;
  let count = 0;

  function answer(task, p) {
    const bad = mode === 'illegal';
    const lie = mode === 'hallucinate';
    switch (task) {
      case 'scene_reply': {
        const m = String(p.player || '').match(/(\d+(?:\.\d+)?)\s*(块|元)/);
        const u = String(p.player || '').match(/(\d+)\s*份/);
        return { choose: bad ? 'zzz-not-an-option' : (p.options && p.options[0] ? p.options[0].id : null), reply: lie ? '行，那就按 97531 份、每份 8642 块来。' : '行，你这么说我心里就有数了。', tone: 'warm', price: m ? Number(m[1]) : null, units: u ? Number(u[1]) : null };
      }
      case 'idea_parse':
        return bad ? { title: '乱来', pitch: '乱来', parts: [{ prim: 'print_money', params: { amount: 999999 }, fit: 1 }] }
          : { title: '工友加饭', pitch: '给干体力活的客人免费加饭，再配个限时折扣', parts: [{ prim: 'free_addon', params: { segs: ['worker'], level: 2, what: '免费加饭' }, fit: 0.85 }, { prim: 'discount', params: { segs: 'all', pct: 10, days: 3 }, fit: 0.5 }] };
      case 'advisor_turn':
        return { lines: lie ? ['你这摊一天能卖 97531 份，稳了。'] : (p.must || ['先别讲故事，报数。']).slice(0, 4).map((x) => `（换个说法）${x}`), danmaku: ['盘哥又开始了', '报数报数'] };
      case 'rival_decide':
        return { id: bad ? 'nuke-the-street' : p.legal[0].id, why: '先稳住，看看对面出什么牌', line: '做生意嘛，各凭本事。' };
      case 'daily_chatter':
        return { msgs: lie ? [{ who: '路人', text: '听说那家今天卖了 97531 份' }] : [{ who: '吃货阿珍', text: `今天那家${p.facts.cat}还行，明天再去` }, { who: '精打细算王', text: `${p.facts.price} 块一份，我再想想` }, { who: '住得近的小赵', text: '路过看了一眼，人不少' }] };
      case 'ending_comment':
        return { quote: lie ? '这位老板最后身家 97531，了不起。' : `这位老板撑到了第 ${p.facts.days} 天，账算得明白，就是胆子小了点。`, epilogue: '后来那个摊位换了块新招牌，街坊路过还是会多看一眼。' };
      default:
        return { error: 'mock-unknown-task' };
    }
  }

  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/__mode' && req.method === 'POST') { mode = JSON.parse(raw).mode; return send(200, { mode }); }
    if (req.url === '/__last') return send(200, { last, count });
    const isAnthropic = req.url.startsWith('/v1/messages');
    const isOpenAI = req.url.endsWith('/chat/completions');
    if (!isAnthropic && !isOpenAI) return send(404, { error: 'not-found' });
    let body; try { body = JSON.parse(raw); } catch (e) { return send(400, { error: 'bad-json' }); }
    count++;
    last = { url: req.url, headers: req.headers, body };
    const system = isAnthropic ? (typeof body.system === 'string' ? body.system : (body.system || []).map((b) => b.text).join('\n')) : body.messages[0].content;
    const user = isAnthropic ? body.messages[0].content : body.messages[1].content;
    const task = (system.match(/【任务：(\w+)】/) || [])[1];
    let payload = {}; try { payload = JSON.parse(user); } catch (e) { /* 留空 */ }

    if (mode === 'http500') return send(500, isAnthropic ? { type: 'error', error: { type: 'api_error', message: 'mock 500' } } : { error: { message: 'mock 500' } });
    if (mode === 'http401') return send(401, isAnthropic ? { type: 'error', error: { type: 'authentication_error', message: 'mock 401' } } : { error: { message: 'mock 401' } });
    if (mode === 'http429') return send(429, isAnthropic ? { type: 'error', error: { type: 'rate_limit_error', message: 'mock 429' } } : { error: { message: 'mock 429' } });
    if (mode === 'slow') await new Promise((r) => setTimeout(r, 6000));

    let text = JSON.stringify(answer(task, payload));
    if (mode === 'fenced') text = '```json\n' + text + '\n```';
    if (mode === 'garbage') text = '我觉得这个问题得从长计议，容我想想……';
    const stop = mode === 'refusal' ? 'refusal' : mode === 'truncated' ? 'max_tokens' : 'end_turn';
    if (isAnthropic) {
      return send(200, { id: 'msg_mock', type: 'message', role: 'assistant', model: body.model, content: mode === 'refusal' ? [] : [{ type: 'text', text }], stop_reason: stop, stop_sequence: null, usage: { input_tokens: Math.ceil(raw.length / 2), output_tokens: Math.ceil(text.length / 2) } });
    }
    return send(200, { id: 'chatcmpl-mock', object: 'chat.completion', model: body.model, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: stop === 'refusal' ? 'content_filter' : stop === 'max_tokens' ? 'length' : 'stop' }], usage: { prompt_tokens: Math.ceil(raw.length / 2), completion_tokens: Math.ceil(text.length / 2) } });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, close: () => new Promise((r) => server.close(r)) })));
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const m = await startMock(Number(process.argv[2] || 8799));
  console.log(`mock LLM upstream on http://127.0.0.1:${m.port}  （仅测试用，输出是硬编码的）`);
}
