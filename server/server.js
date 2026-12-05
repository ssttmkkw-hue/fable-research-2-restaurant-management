// 零依赖服务：静态文件 + AI 代理（/api/ai）。密钥只从环境变量读取，绝不下发到前端。
import './env.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiStatus, aiStats, describeConfig, handleAI } from './ai.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 8787);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const LOOPBACK = /^(::1|127\.|::ffff:127\.)/;
// 只有明确声明"前面有反向代理"时才信任 X-Forwarded-For，否则限流会被伪造的头绕过
function clientIp(req) {
  const fwd = process.env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  return fwd || req.socket.remoteAddress || '?';
}

function send(res, code, body, headers = {}) {
  res.writeHead(code, { 'x-content-type-options': 'nosniff', ...headers });
  res.end(body);
}
function json(res, code, obj) { send(res, code, JSON.stringify(obj), { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); }

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/ai/status' && req.method === 'GET') return json(res, 200, aiStatus());
    if (url.pathname === '/api/ai' && req.method === 'POST') {
      let size = 0; const chunks = [];
      for await (const c of req) { size += c.length; if (size > 24 * 1024) return json(res, 413, { ok: false, error: 'payload-too-large' }); chunks.push(c); }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return json(res, 400, { ok: false, error: 'bad-json' }); }
      const out = await handleAI(body, clientIp(req));
      return json(res, out.status || 200, out.body);
    }
    if (url.pathname === '/api/ai/stats' && req.method === 'GET') {
      // 用量统计只给本机看（部署时在服务器上 curl），不对外
      return LOOPBACK.test(req.socket.remoteAddress || '') && !req.headers['x-forwarded-for'] ? json(res, 200, aiStats()) : json(res, 403, { ok: false, error: 'local-only' });
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, { ok: false, error: 'not-found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.normalize(path.join(ROOT, p));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(res, 403, 'forbidden');
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return send(res, 404, 'not found');
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'content-length': st.size, 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300', 'x-content-type-options': 'nosniff' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  } catch (e) {
    console.error('[server]', e);
    json(res, 500, { ok: false, error: 'server-error' });
  }
});

server.listen(PORT, () => {
  console.log(`《老板，不烧心！》 http://localhost:${PORT}`);
  console.log(describeConfig());
});
