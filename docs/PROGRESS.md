# 开发进度（会话中断后从这里恢复）

> 规则：每完成一个重要阶段就更新本文件并 commit + push 到 `claude/lucid-gauss-flzbz8`。
> 任务书：`ssttmkkw-hue/kk-ai-project-management` → `ai-business-sim/Opus-Fable-统一开发提示词.md`

## 当前状态
- **阶段 0 ✅ 项目骨架**（2026-12-05）：目录、package.json、进度文档。
- **阶段 1 ✅ 引擎全量**（2026-12-05）：`public/js/engine/` 下 rng/data/world/sim/game/customers/rivals/events/ideas/advisor/ending/lines/flow。
  - `flow.js` 是唯一入口：`start → begin → [morning → resolveScene → open → resolveScene → night → advance]×28 → ending`。
  - 无头测试：`node tests/invariants.mjs`（账本/现金连续/利润恒等/存档往返，26350 项全过）、`node tests/sim-strategies.mjs 10`（策略平衡）、`node tests/story.mjs <seed> <bot>`（故事线）、`node tests/trace.mjs`（逐日明细）。
  - 当前平衡（10 种子均值净资产）：佛系 ≈1.9 万、精明 ≈2.4 万、低价高效 ≈1.9 万、良心高质 ≈1.8 万、赔本赚吆喝 ≈0.3 万、盲目扩张 ≈0.3 万（有破产）。
- 阶段 2 ⬜ 核心循环 UI（观察 → 备货定价 → 营业动画 → 算账）
- 阶段 3 ⬜ 重点顾客 / 对手 / 事件短剧 / 盘哥直播 / 自由点子 / 结局
- 阶段 4 ⬜ AI 服务端代理 + 协议 + 本地模拟模式
- 阶段 5 ⬜ 浏览器实机试玩与 ≥3 轮迭代、截图、文档

## 已定的关键设计决定（不要推翻，除非试玩证明不好玩）
- 技术栈：零依赖。前端原生 ES Modules（无构建、无 CDN，大陆可访问）；Node 内置 http 做静态服务 + `/api/ai` 代理。
- 引擎纯函数化、可在 Node 无头运行；所有随机来自 `seed + day + tag` 的派生流，存档只存 JSON 状态。
- 单局 28 天（4 周，周租/周末客流有节奏）；普通经营日目标 ≤30 秒。
- AI 只"提议"，引擎"定价 + 校验 + 执行"；无密钥时走明确标注的「本地模拟」。
- 运行时没有可用的模型密钥 → 真实模型模式只能用模拟上游验证协议，须在文档里如实记录"未验证"。

## 目录
```
server/        Node 静态服务 + AI 代理（密钥只在服务端环境变量）
public/        可直接静态部署的游戏本体
  js/engine/   经济引擎（与 UI/AI 无关，Node 可直接 import）
  js/ai/       AI 适配层：远程 / 本地模拟
  js/ui/       界面
tests/         无头模拟、策略机器人、不变量检查
docs/          设计、经济模型、AI 协议、测试、迭代记录
```

## 下一步（恢复开发时先看这里）
1. 写 UI：`public/index.html` + `public/css/style.css` + `public/js/ui/*`（标题 → 转一圈观察 → 备货 → 营业动画 → 算账 → 场景对话 → 夜间 → 结局/分享卡）。
2. 写 AI 层：`public/js/ai/`（本地模拟：自由文本解析；远程：`/api/ai`）和 `server/`。
3. 浏览器实机试玩（Playwright 已预装），至少三轮迭代。
