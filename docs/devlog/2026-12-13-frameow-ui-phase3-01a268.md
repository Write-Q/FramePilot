# 帧喵 Frameow UI 升级 · 阶段 3 足迹：创作板与分镜

日期：2026-12-13　｜　分支：`codex/database-foundation`　｜　短标识：01a268

## 用户需求

交接包要求把 `/storyboard` 的镜头、文字审核、图片素材、视频与检查整合为创作板体验：选中镜头、监看画面、候选对比、人工确认都要保留真实能力；不得把设计稿的虚构素材、连线或播放器搬进应用；未支持的分支编辑先隐藏。01-board、04-compare 与 08-mobile 是验收参照。

## 决策与理由

- **装饰层独立**：新增 `frameow-storyboard.js` 只做 `data-*` 标记、卡片类、浮动工具条与探头猫；不读取或改写业务状态、不发请求。`frameow-storyboard.css` 负责画布质感。共享外壳与 `studio-adapter.js` 不改，避免影响其它阶段。
- **DOM 不动，业务不动**：镜头生成、排序、版本、保存、程序提醒、人工确认、图片任务、视频任务与批次流程仍由既有 `storyboard*.js` 驱动；装饰层用 `MutationObserver` 跟随动态渲染的镜头卡/候选卡补样式。
- **浮动工具条只映射真实动作**：加镜头、保存新版本、导出 JSON、图片候选、审核报告、视频任务，全部通过点击既有按钮实现；没有新增假业务。
- **A/B 观感用真实候选**：图片候选与视频运行记录只按服务端返回的真实条目排成对比卡（状态、帧位置、选用结果来自真实状态）；没有数据时显示真实空态，不填充示意图。
- **探头猫跟随选中镜头**：只在 `.shot-card[aria-pressed=true]` 上出现，切镜 260ms 后出现，每个视口最多一只，`pointer-events:none`、`aria-hidden`，<768 宽由共享 helper 隐藏；不遮挡按钮与监看器。
- **暂缓**：自由连线、拖拽节点、画布平移缩放、分支编辑与跨镜影响分析没有可靠数据模型，本轮不做假交互；画布以点阵背景与镜头卡带表达视觉，不宣称支持自由编辑。
- **测试兼容**：既有 `storyboard-ux` / `storyboard-review-ux` / 媒体与批次测试依赖的 ID、可访问名称、状态文案与流程全部保留；页面自检与测试结果见阶段验收报告。

## 实际改动

| 文件 | 说明 |
| --- | --- |
| `app/static/storyboard.html` | head 接入共享层与 `frameow-storyboard.css`；页面结构沿用真实表单/面板 |
| `app/static/storyboard.css` | 页面基础层与画布/卡带/工具栏布局 |
| `app/static/storyboard-monitor.css` | 监看器、候选、移动端与主题适配替换旧硬编码配色 |
| `app/static/frameow-storyboard.css`（新增） | 创作板皮肤：点阵画布、镜头卡选中态、对比卡、任务状态、浮动工具条、响应式与减少动态效果 |
| `app/static/frameow-storyboard.js`（新增） | 装饰层：标记、工具条映射、探头猫、DOM 变化监听、失败静默 |

## 验证证据

- `node --check app/static/frameow-storyboard.js` 通过；页面/脚本中引用的节点缺失时静默跳过。
- 演示环境（真实 HTTP + 真实 PostgreSQL，模型为确定性测试替身，不产生付费调用）截图：
  `docs/qa/frameow-ui-phase1/demo/01-board-desktop.png`（创作板 + 3 镜 + 选中镜头 + 工具条）、`02-board-review.png`（文字审核视图）、`03-board-mobile.png`（390）、`04-board-night.png`（深色主题）、`09-board-tablet.png`（1024）。
- 真实服务空态截图：`real/40-board-empty.png`、`real/41-board-empty-mobile.png`，`overflowX=false`。
- 既有分镜浏览器回归（`tests/storyboard-ux.test.cjs`、`storyboard-review-ux.test.cjs`、媒体/批次相关用例）的通过数量与证据见阶段验收报告；测试运行产出的原始截图在 `.runtime/storyboard-qa/`、`.runtime/storyboard-review-qa/`、`.runtime/storyboard-media-qa/`（未提交）。
- 演示报告中 9 个页面均 `errors: []`，`board` 已渲染 3 个真实镜头卡。

## 局限与未验证

- 演示数据只覆盖文字分镜与监看空态；真实首帧图片、视频候选、审核报告的视觉对比未用真实模型产物验证（未触发付费生成）。
- 自由连线/平移缩放/分支编辑按交接包要求暂缓；画布视觉不包含这些交互。
- 设计稿中「下一镜候选」以现有镜头序列与编辑区代替；没有新增跨镜关联数据。
- 子任务会话无法启动浏览器，本阶段视觉由整合者在演示环境统一截图确认。

## 下一步

阶段 4 剪辑页与互动故事页；阶段 5 设置/任务页与窗口、键盘、减少动态效果的全局回归。分镜画布的自由编辑能力需要在有数据模型与接口后再评估。
