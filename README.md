# 《老板，不烧心！》

一个手机网页上的 AI 市井餐饮经营喜剧。**一万块，一辆三轮车，28 天。**

你在一条每局都不一样的街上摆摊：举着手机转一圈踩点，选地方、选卖什么，每天定价、备货，
应付钢筋班的老张、掐着午休的小林、8888 加盟的金经理、"格局打开"的表哥，
再被直播间的盘哥当众翻账本。用省钱料毛利最高，但会有人烧心——"吃了不烧心"到底能不能当生意做，你自己算。

> 钱由规则引擎算，话由模型说。没配模型也能完整玩（界面会标 `⚙️ 本地模拟`）；配了模型，
> 你可以用大白话谈生意、提点子，街上的人也会说出自己的腔调（标 `🤖 AI`）。

<img src="docs/screenshots/01-title.png" width="230" alt="标题"> <img src="docs/screenshots/03-observe.png" width="230" alt="踩点"> <img src="docs/screenshots/09-receipt.png" width="230" alt="小票">

更多截图见 [`docs/screenshots/`](docs/screenshots/)。

## 启动

需要 Node.js 18 或更高版本。不需要安装任何依赖就能玩。

```bash
npm start
```

然后用浏览器打开 `http://localhost:8787`（手机和电脑在同一个局域网时，用电脑的局域网 IP 就能在手机上玩；
电脑上建议把浏览器窗口调成手机宽度）。

### 接入真实模型（可选）

```bash
cp .env.example .env     # 按里面的注释填
npm install              # 只有用 Anthropic 上游时需要（装官方 SDK）
npm start
```

支持两种上游：Anthropic（官方 SDK）和任意 OpenAI 兼容接口（大陆可直连的模型服务一般都提供）。
密钥只存在于服务器进程的环境变量里，浏览器拿不到，也不会进仓库。启动日志第二行会写明 AI 是否启用。
协议、控费、失败降级见 [`docs/AI-PROTOCOL.md`](docs/AI-PROTOCOL.md)。

**真实模型模式未经实测**——开发时没有密钥，也没有获得产生费用的授权。详见"已知缺点"。

## 测试

```bash
npm test                         # 引擎不变量（账本恒等、存档往返）+ AI 代理协议测试（对着模拟上游）
node tests/sim-strategies.mjs 12 # 8 种经营策略 × 12 个街区的平衡报告
node tests/e2e-play.mjs --seed 4242 --spot office --cat zhujiao --days 28 --reload 6
                                 # 用真浏览器（手机视口）点完一整局；需要先 npm start，且本机有 Playwright
```

固定种子（街区编号）可以复现同一条街。文档里引用的种子：`4242`、`20261`、`777`、`31337`、`5150`、`9090`。
在标题页的"街区编号"里填同一个数字，就是同一条街、同样的天气和同行。

`tests/tools/` 里是迭代时用的分析脚本（组合矩阵、台词重复度、本地解析批量测试、失败路径、用时估算），用法写在各文件开头。

## 文档

| 文档 | 内容 |
|---|---|
| [`docs/DESIGN.md`](docs/DESIGN.md) | 设计目标、流程、三个核心玩法、人物与事件、幽默的来源、和任务书的出入 |
| [`docs/ECONOMY.md`](docs/ECONOMY.md) | 钱是怎么算出来的：需求漏斗、口碑熟客烧心、对手、扩张、保本点、点子定价 |
| [`docs/AI-PROTOCOL.md`](docs/AI-PROTOCOL.md) | 六个 AI 任务、校验、代理、配置、哪些验证过哪些没有 |
| [`docs/TEST-REPORT.md`](docs/TEST-REPORT.md) | 测试方法与结果：多种子、通关用时、失败原因、API 调用次数 |
| [`docs/ITERATIONS.md`](docs/ITERATIONS.md) | 三轮迭代：每轮发现了什么、改了什么、改前改后的数字 |
| [`docs/KNOWN-ISSUES.md`](docs/KNOWN-ISSUES.md) | 已知缺点与未验证项 |
| [`docs/RESEARCH.md`](docs/RESEARCH.md) | 背景调研与可信度分级 |
| [`docs/PROGRESS.md`](docs/PROGRESS.md) | 开发进度（中断后从这里恢复） |

## 目录

```
server/          Node 内置 http：静态文件 + /api/ai 代理（密钥只在这里）
public/          游戏本体，纯静态，可直接托管
  js/engine/     经济引擎：不碰 DOM，Node 里可直接跑
  js/ai/         AI 适配层：远程 / 本地模拟 / 输出校验
  js/ui/         界面
tests/           不变量、策略机器人、浏览器整局、代理协议、模拟上游
docs/            上表
```

技术上是零依赖：前端原生 ES Modules，没有构建步骤，没有 CDN 请求；服务端只用 Node 内置模块
（`@anthropic-ai/sdk` 是可选依赖，只在选 Anthropic 上游时加载）。

## 开发记录（如实）

- **时间**：全部在 2026-12-05 一天内完成。开发会话 12:32（UTC）开始，最后一次提交在 15:00 前后，
  墙上时间约两个半小时，包含阅读任务书、背景调研、开发、三轮迭代和回归测试（提交时间见 `git log`）。
- **工具与权限**：云端容器里的 Node 22、git、预装的 Playwright + Chromium（用来在手机视口下实机试玩和截图）、
  联网搜索（只用于背景调研，来源列在 `RESEARCH.md`）。只对本仓库的指定分支有写权限。没有部署权限，也没有部署。
- **花费**：没有购买任何素材；没有调用任何付费模型 API（游戏的 AI 通道只连过本仓库自带的模拟上游）。
  开发过程本身消耗的模型用量，在这个环境里拿不到准确数字，这里不估。
- **模型版本**：按仓库约定不写入代码库，见交付说明。
- **素材**：人物、台词、店名全部原创；画面只用 emoji 和 CSS。没有使用任何真人的姓名、肖像、声音或原话。

## 许可与声明

这是一个游戏。里面的经营数值是为了好玩而标定的估算，不是统计数据，不构成任何开店或投资建议。
