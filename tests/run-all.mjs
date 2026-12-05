// npm test：不需要浏览器、不需要密钥的全部自动检查。
//   1) 引擎不变量（多随机种子 × 多策略：账平、无负库存、存档可往返……）
//   2) AI 代理协议（对着模拟上游；验证形状、校验、失败降级）
// 浏览器整局试玩另见：node tests/e2e-play.mjs（需要先 npm start）
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let bad = 0;
for (const f of ['invariants.mjs', 'ai-proxy.mjs']) {
  console.log(`\n──── ${f} ────`);
  const r = spawnSync(process.execPath, [path.join(here, f)], { stdio: 'inherit' });
  if (r.status !== 0) bad++;
}
console.log(bad ? `\n${bad} 组检查失败` : '\n全部通过');
process.exit(bad ? 1 : 0);
