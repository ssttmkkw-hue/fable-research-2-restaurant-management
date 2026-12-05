# 开发进度（会话中断后从这里恢复）

> 规则：每完成一个重要阶段就更新本文件并 commit + push 到 `claude/lucid-gauss-flzbz8`。
> 任务书：`ssttmkkw-hue/kk-ai-project-management` → `ai-business-sim/Opus-Fable-统一开发提示词.md`

## 当前状态
- **阶段 0 ✅ 项目骨架**（2026-12-05）：目录、package.json、进度文档。
- **阶段 1 ✅ 引擎全量**（2026-12-05）：`public/js/engine/` 下 rng/data/world/sim/game/customers/rivals/events/ideas/advisor/ending/lines/flow。
  - `flow.js` 是唯一入口：`start → begin → [morning → resolveScene → open → resolveScene → night → advance]×28 → ending`。
  - 无头测试：`node tests/invariants.mjs`（账本/现金连续/利润恒等/存档往返，28391 项全过）、`node tests/sim-strategies.mjs 10`（策略平衡）、`node tests/story.mjs <seed> <bot>`（故事线）、`node tests/trace.mjs`（逐日明细）。
  - 平衡数字以 `docs/ITERATIONS.md` 最新一轮的表为准。
- **阶段 2 ✅ 核心循环 UI**（2026-12-05）：`public/index.html`、`public/css/style.css`、`public/js/ui/*`。
  - 标题 → 开场 → "转一圈"踩点（`engine/observe.js`，6 次机会、线索热点）→ 选址选品+预估 → 备货定价 → 营业动画 → 小票（漏斗/流失原因/客群对照）→ 场景对话 → 夜间 → 结局+分享图。
  - 弹层：💡点子（自由输入→原语→规则定价）、🛠️家当、👥熟人、🥊对手（交涉）、📒账本（资产负债/借还款）、🧭折腾（搬摊/踩点/开店/换品类/收摊）。
  - 存档：每步自动存 localStorage（`bsx_save_v3`），刷新后"继续上次"。
  - 实机试玩脚本：`node server/server.js` 后 `node tests/e2e-play.mjs --seed 20261 --days 28 --reload 6 [--shots dir]`（Playwright 手机视口，全程 28 天 + 刷新恢复，0 控制台错误）。
- **阶段 3 ✅（内容已在引擎内）**：重点顾客记忆、对手、事件短剧、盘哥直播、自由点子、多称号结局均已接入界面。
- **阶段 4 ✅ AI 代理**（2026-12-05）：`server/ai.js`（Anthropic 官方 SDK / OpenAI 兼容两种上游；任务白名单、每局/每日预算、限流、超时、用量统计）、`server/prompts.js`（6 个任务的提示词与输出结构）、`server/env.js`（读 `.env`）、`.env.example`、`docs/AI-PROTOCOL.md`。
  - 默认关闭：不设 `AI_PROVIDER` 就是本地模拟，不产生费用。
  - `npm test` = 引擎不变量 + `tests/ai-proxy.mjs`（对着 `tests/mock-llm.mjs` 模拟上游，90 项断言：两种上游的请求形状、密钥不外泄、坏输出被拦下、超时/5xx/拒答/预算用尽全部降级）。
  - 浏览器整局（真实模型模式 → 模拟上游）：种子 777，28 天，86 次调用（群聊 28 / 对白 14 / 对手 28 / 连麦 15 / 结局 1），0 错误。
  - **真实模型的台词质量、延迟、费用未验证**（没有密钥、未获授权付费），已在 AI-PROTOCOL.md 的"验证状态"里写明。
- **阶段 5 ✅ 三轮试玩迭代、截图、文档**（2026-12-05）
  - **第 1 轮 ✅**：需求重标定 + 开业新鲜感、每天 90 元"你自己的房租饭钱"、夜里无事直接天亮、小票上解释"压根没考虑你"（`engine/insight.js`）、固定开销明细、结局评分/称号重标 + 新结局"负资产经营学博士"、分享图加"名场面"。
  - **第 2 轮 ✅**：气泡分车道/限量/放慢 + 小票"摊前听到的"；路人台词约 330 句并按品类区分；本地群聊重写；本地点子/对白解析修错；失败路径三条实机走通；周末客流提示；新结局"光速考编选手"。
  - **第 3 轮 ✅**：里程碑（`engine/milestones.js`，16 个，小票上弹卡片并写进故事线）；小区门口和烧心惩罚重新平衡；多时段营业动画提速；标题页写明用时和自动存档；提示条挪到顶部；分享图标明点评来源；代理统计加 `rejected`。
  - 收尾回归：`npm test` 全过（不变量 28391 项 / 112 局，代理 90 项）；浏览器整局 5 个种子 × 28 天 0 错误；失败路径 3 条 0 错误；模拟上游整局 88 次调用 0 失败。
  - 文档齐全：`README.md`、`docs/` 下 DESIGN / ECONOMY / AI-PROTOCOL / TEST-REPORT / ITERATIONS / KNOWN-ISSUES / RESEARCH，截图 25 张在 `docs/screenshots/`。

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
任务书要求的交付物已齐。之后如果继续做，按价值排序：
1. **接一次真实模型**（需要密钥和付费授权）：按 `AI-PROTOCOL.md` 末尾的"首次验证建议"走，拿真实输出调 `server/prompts.js`。这是最大的未验证项。
2. **找真人试玩**：计时、看哪里读不懂、哪里不好笑；真机和微信内置浏览器过一遍。
3. `docs/KNOWN-ISSUES.md` 里的玩法项（两周短局、对手更主动、夜市/烧烤绑定过紧）和 `ITERATIONS.md` 末尾"还没做的"。
4. 公开部署前：给 `/api/ai` 加鉴权，限流/预算换共享存储（KNOWN-ISSUES 第 14、15 条）。未经确认不要部署。

常用命令：`npm start`（8787 端口）、`npm test`、`node tests/sim-strategies.mjs 12`、`tests/tools/` 下的分析脚本、`node tests/e2e-play.mjs --seed 4242 --spot office --cat zhujiao --days 28 [--shots dir] [--style free]`。
