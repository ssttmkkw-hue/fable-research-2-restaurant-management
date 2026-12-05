// 在其它模块读取 process.env 之前加载项目根目录的 .env（如果有）。.env 已在 .gitignore 里，不会进仓库。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (fs.existsSync(file) && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile(file); } catch (e) { console.warn('[env] .env 读取失败：', e.message); }
}
