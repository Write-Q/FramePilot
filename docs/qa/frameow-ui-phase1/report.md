# 帧喵 Frameow UI 升级 · 阶段验收报告

日期：2026-12-13　｜　分支：`codex/database-foundation`　｜　短标识：01a268
依据：[DEEPSEEK.md](../../design/2026-12-13-frameow-ui-kit-01a268/DEEPSEEK.md)、[README.md](../../design/2026-12-13-frameow-ui-kit-01a268/README.md)、[实施契约](../../design/2026-12-13-frameow-implementation-01a268.md)

本报告记录本轮界面升级的交付范围、页面与截图索引、真实跑过的验证、未验证项与回退方式。**未触发真实模型、付费生成、真实媒体导出**；演示数据使用真实 HTTP + 真实 PostgreSQL + 确定性模型替身。

## 1　交付范围

按交接包分阶段落地，保留现有 FastAPI、静态前端、PostgreSQL/pgvector、数据库结构、模型职责、API 与业务流程：

| 阶段 | 范围 | 状态 |
| --- | --- | --- |
| 1 | 品牌资产、共享设计层（六主题/开屏/顶栏/指令面板/探头猫）、共享外壳、剧本页三栏 | 完成 |
| 2 | 资料库页（三栏、原文抽屉、真实状态） | 完成 |
| 3 | 创作板/分镜页（画布观感、镜头卡、对比卡、浮动工具条、探头猫） | 完成（自由连线/平移缩放暂缓） |
| 4 | 剪辑页（素材/预览/时间线观感/确认）与互动故事页沉浸式两栏 | 完成（真实媒体渲染未触发） |
| 5 | 模型设置页、项目任务页、窄屏/键盘/减少动态效果、全局回归 | 完成 |

未交付/暂缓（交接包允许调整，均已保留原入口）：项目首页的全局项目枚举/收藏/搜索（无服务端接口）、创作板自由连线与画布平移缩放（无数据模型）、审片 A/B 同步播放（无可靠关联数据）、移动端完整时间线编辑。

## 2　页面清单与实现文件

| 页面 | 入口 | 主要文件 |
| --- | --- | --- |
| 剧本 | `/`、`/?project=` | `index.html`、`workbench.js`、`workbench.css`、`frameow-writer.css` |
| 资料库 | `/static/data.html?project=` | `data.html`、`frameow-data.css`、`frameow-data.js` |
| 创作板/分镜 | `/storyboard?project=&board=` | `storyboard.html`、`storyboard.css`、`storyboard-monitor.css`、`frameow-storyboard.css`、`frameow-storyboard.js` |
| 剪辑 | `/editing?project=&board=` | `editing.html`、`editing.css`、`editing.js`、`frameow-editing.css` |
| 互动故事 | `/play` | `game.html`、`game.css`、`game.js`、`frameow-game.css`、`frameow-game.js` |
| 模型设置 | `/settings?project=`（新增） | `settings.html`、`settings.css`、`settings.js` |
| 项目任务 | `/tasks?project=`（新增） | `tasks.html`、`tasks.css`、`tasks.js` |
| 共享层 | 全部页面 | `studio-ui.css/js`、`studio-adapter.js`、`frameow/boot.js`、`frameow/frameow.css`、`frameow/frameow.js`、`brand/**` |

后端仅 `app/main.py` 增加 `/settings`、`/tasks` 两个静态页面路由；未改数据库、模型职责、API 字段与存储键。品牌资产按交接包原样放入 `app/static/brand/`（Logo、12 个线性图标、探头猫、头像、开屏浅/深/短版）。

## 3　截图索引

目录：`docs/qa/frameow-ui-phase1/`

**A. 真实业务服务（真实 PostgreSQL，本机已有项目）— `real/`**

> 说明：`real/` 与 `demo/` 在修复「剧本页右栏依据面板挂载」缺陷之前采集；修复后的右栏依据面板以 `final/07-writer-pins-side.png` 为准，其余页面不受该缺陷影响。为控制仓库体积，`real/` 仅保留关键页面，未保留的旧采集以 `report.json` 记录为准。

| 文件 | 内容 |
| --- | --- |
| `02-writer-direct.png` | 原稿直接制作项目 `cb9e2d2f…` |
| `03-writer-empty.png` | `/` 空态 |
| `05-command-palette.png` | Ctrl/⌘+K 指令面板 |
| `06-writer-mobile.png` | 390×844 工作区 |
| `10-theme-{sky,night}.png` | 浅色 / 深色主题抽查（其余四主题见 `demo/04-board-night.png` 与浏览器回归） |
| `20-data-real.png` / `21-data-reader.png` / `22-data-mobile.png` | 集成资料服务的真实 3 份资料：检索结果 / 原文抽屉 / 390 单栏 |
| `50-splash-light.png` / `51-splash-dark.png` | 开屏浅色/深色完整版（强制 `?splash=1`） |
| `report.json` | 上述截图的主题、`overflowX`、控制台错误与关键 DOM 状态；`errors: []` |

**B. 演示服务（真实 HTTP + 真实 PostgreSQL + 确定性模型替身，无付费调用）— `demo/`**

| 文件 | 内容 |
| --- | --- |
| `01-board-desktop.png` | 创作板：3 个真实镜头卡、选中态、探头猫、浮动工具条、监看空态 |
| `02-board-review.png` | 文字审核视图 |
| `03-board-mobile.png` / `09-board-tablet.png` | 390 / 1024 |
| `04-board-night.png` | 夜间主题 |
| `05-editing-desktop.png` | 剪辑：三栏 + 时间线轨道（视频/字幕/音乐三轨）+ 确认栏 |
| `06-tasks-desktop.png` | 任务页：真实聚合 1 条已完成分镜任务，其余模块「暂无可用记录」 |
| `07-settings-desktop.png` | 设置页：职责导航 + 真实配置空态 + 新建表单 |
| `08-writer-demo.png` | 演示项目的剧本页 |
| `report.json` | 9 个页面 `errors: []`、`overflowX=false`，创作板 3 镜 |

**C. 修复后补充采集 — `final/`**

| 文件 | 内容 |
| --- | --- |
| `07-writer-pins-side.png` | 修复后剧本页：右栏正确挂载「项目资料 / 创作依据 / 项目编号」，探头猫在依据卡上沿；集成资料服务真实 pin |
| `02-theme-popover.png` / `03-project-popover.png` | 修复后主题面板 / 项目切换弹层 |
| `05-play-topbar.png` / `06-editing-mobile.png` | 互动故事顶栏 / 剪辑页 390 宽 |
| `08-tablet-topbar.png` / `09-settings-scrolled-popover.png` | 768 平板顶栏紧凑导航 / 独立页滚动后主题弹层仍可见 |
| `10-play-clip-check.png` | 互动故事左栏开局卡修复后完整显示到「确认背景，进入故事」 |
| `report-review-fixes.json` | 审查后修复项的开屏会话、平板导航、滚动弹层、资料库项目切换实测值 |
| `report-interactions.json` | 上述交互采集的结果记录 |

**E. 独立 QA 浏览器回归 — `agent-qa/`**：跨 1440/1024/768/390/320 与六主题的逐页截图与 `summary.json`（含静态文件 MD5 快照）；仅保留摘要与代表截图，完整采集脚本与首轮记录在本机 `.runtime`/忽略目录，不入库。

**D. 测试运行产物（未提交，在忽略目录）**：`.runtime/storyboard-qa/`、`.runtime/storyboard-review-qa/`、`.runtime/storyboard-media-qa/`、`.runtime/ark-browser/`、`browser-artifacts/`（pytest 浏览器用例截图）。

## 4　测试与验证

### 4.1 全量回归（Python + PostgreSQL 临时库）

命令（在已启动 Docker PostgreSQL、`TEST_DATABASE_URL` 指向本机库、Node/Playwright 可用时）：

```powershell
$env:TEST_DATABASE_URL = <本机 TEST_DATABASE_URL>
$env:NODE_PATH = <playwright node_modules>
$env:FRAMEPILOT_CHROME = <Chromium 内核浏览器路径>
.\.venv\Scripts\python.exe -m scripts.test_local
```

本轮执行环境：Docker `framepilot-db-1`（PostgreSQL 17，127.0.0.1:5433），Playwright 1.55 + 系统 Edge，模型全部走测试替身。

- `pytest --collect-only`：571 项收集成功（收集本身无数据库写入）。
- 最终整合全量运行记录：**566 passed / 5 skipped**（共 571 项收集；跑完于审查修复之后，耗时 10 分 41 秒；5 项为既有环境/条件跳过）。
- 该轮包含 pytest 包装调用的 Node 浏览器回归：`tests/data-workbench.cjs`（资料库）、`writer-ux.test.cjs`（剧本）、`storyboard-ux.test.cjs` + `storyboard-review-ux.test.cjs`（分镜）、`storyboard-media-integration.test.cjs`（媒体）、`ark-workbench.test.cjs`（视频面板）等。
- 审查与修复期间先后两次全量运行均为 566 passed / 5 skipped；最近一次在全部修复落地后执行，作为最终数字。

### 4.2 Node 浏览器测试（共享外壳与编辑页）

```powershell
node --test tests\studio-ui.test.cjs
node --test --experimental-test-isolation=none tests\editing-ux.test.cjs
```

- 本轮合并运行（`--experimental-test-isolation=none`）：**26 tests / 26 passed / 0 failed / 0 skipped**。
  - `studio-ui.test.cjs`：14 条共享外壳行为（分栏/宽度记忆/收起恢复/模型固定版本/未知结果重试/跨项目会话/中文输入法/长草稿/320 窄屏/引用选区等）全部通过。
  - `editing-ux.test.cjs`：12 条剪辑流程（选片排序/原声默认/字幕音轨/不可变保存、批次粗剪、来源过期与版本冲突、导出幂等恢复、验收分离、非法裁切不提交、本地视频上传与恢复、历史只读）全部通过。测试文件改动仅为适配共享外壳 + 真实 DOM 选择器，业务断言未放宽。

### 4.3 开屏/主题/减少动态效果（浏览器脚本核查）

`frameow-boot-check.cjs`（未提交）实测结果：首次访问播放 `frameow-light.mp4`，深色主题播放 `frameow-dark.mp4`；Esc 跳过并写入会话标记；深链接带 `?project` 直接进入；主题选择持久化到 `framepilot:frameow:theme`；`prefers-reduced-motion` 下不出现开屏（修正后复测）；跟随系统时无本地存储键。

### 4.4 演示与真实数据说明

- 业务库 13 个历史项目：剧本页真实验证；分镜/媒体/视频/导出记录为空，故分镜与剪辑的「有数据」截图来自演示服务。
- 演示服务的数据库为真实 PostgreSQL 临时库，剧本、分镜、模型配置、任务均由真实 HTTP API 写入；模型层注入测试替身（`FakeModel`、`Planner`、`Reviewer`），**没有调用真实模型或产生费用**。
- 资料库截图使用独立集成数据服务（`127.0.0.1:8011`）的真实资料与本地 Ollama `qwen3-embedding:0.6b` 检索结果；问答（`/ask`）未配置远程模型，未调用。
- 截图均在本机 Edge/Chromium 无头环境采集，未做多浏览器兼容性验证。

### 4.5 逐项确认

| 检查 | 结果 |
| --- | --- |
| 1440/1024/390 无横向溢出 | 通过（`real/report.json`、`demo/report.json` 全部 `overflowX=false`） |
| 六主题切换与持久化 | 通过（六主题截图 + 持久化脚本） |
| 开屏可跳过、深链接/刷新/减少动态不播放 | 通过（脚本核查，见 4.3） |
| 既有 shell/writer/storyboard/editing 浏览器流程 | 以 4.1/4.2 通过项为准 |
| 既有 DOM ID/可访问名称/API 不变 | 通过（各阶段静态审计 + 既有测试断言） |
| 真实模型/付费生成/真实媒体导出 | **未验证**（本机未配置密钥，且本轮不触发） |

### 4.6 验收期间发现并修复的缺陷

| 缺陷 | 发现方式 | 修复 | 证据 |
| --- | --- | --- | --- |
| 剧本页右栏只有标题与提示，`#identifier`/`#data-link`/`#evidence-panel` 落在中栏末尾 | 真实项目截图 + Playwright 调试（`identifier at move=false`） | `studio-adapter.js` 在 detached grid 之前先保存 `#identifier` 节点引用，再挂载到 `.writer-side`；无业务逻辑变化 | `final/07-writer-pins-side.png` 与 `dataLinkInSide/evidenceInSide/identifierInSide=true` 的实测记录 |
| 同一会话内从深链接回首页会重播短版开屏 | 独立审查脚本，非 webdriver 模拟真人 | `boot.js` 所有跳过分支统一写 `sessionStorage` 会话标记 | 深链接进入 `session=1`、回首页 `splash=false`；首访真人冷启动与 Esc 跳过仍通过 |
| 768–1023 顶栏阶段导航被压扁、资料库/剪辑不可见 | 独立审查 768 宽实测 | 平板断点隐藏项目 chip 与按钮文字、压缩胶囊 | 768 宽导航容器 478px、所需 247px、无横向溢出；`final/08-tablet-topbar.png` |
| 独立页面滚动后主题/项目弹层跑到视口外 | 审查在 settings 页滚到底复现 | 弹层改为按触发器包围盒的 fixed 定位，滚动/缩放自动收起 | `final/09-settings-scrolled-popover.png`、`report-review-fixes.json` |
| 资料库页切换项目跳到剧本页 | 审查阅读 `frameow-data.js` 挂载参数 | mount 补 `stage:'data'` | 实测仍停留在 `/static/data.html?project=…` |
| 创作板选中镜头卡整卡变主色（低对比） | 截图与计算样式核查 | 收窄页面皮肤按钮主色选择器，排除镜头卡/候选卡/帧位按钮 | `demo/01-board-desktop.png` 选中态恢复浅底 + 2px 主色描边 |
| 互动故事独立顶栏被页面 CSS 一并隐藏 | 截图核查 | 旧页头隐藏规则排除 `.fw-topbar` | `final/05-play-topbar.png` |
| 互动故事左栏开局卡 flex 压缩后裁掉勾选框与提交按钮 | 独立 QA 1440×900 复现 | `.game-rail>*{flex:0 0 auto}` 让详情卡按内容展开、侧栏滚动 | `final/10-play-clip-check.png`，提交按钮可见可点 |
| 剧本页右栏 `h2` 标题文字为空（class 被误传成「核对依据」） | 独立 QA `focused-checks.json` 抓取 `.writer-side h2` | `studio-adapter.js` 改为 `el('h2','','核对依据')` | `final/11-writer-evidence-title.png`，实测 `textContent="核对依据"` 且可见 |

### 4.7 用户试用反馈修复（验收后）

用户试用时反馈「头部导航栏乱跳、导航栏左侧项目下拉展开不完整」，已在最终提交前修复：

| 现象 | 根因 | 修复 | 验证 |
| --- | --- | --- | --- |
| 阶段导航在加载时整体向右跳 | 项目 chip 宽度随标签内容从 96px 变为 230px，居中导航被推动约 89px | chip 固定 210px 宽（≤767 为 112px，平板断点隐藏），标签省略号截断 | PerformanceObserver 0–1800ms 无 layout-shift，导航 x 恒为 488；`final/13-topbar-stable-popover.png` |
| 项目下拉展开被打断/只打开一部分 | 弹层在任意 scroll（包括助手消息自动滚动）时立即关闭，且固定在打开瞬间位置 | 滚动时跟随触发器重新定位不关闭；空间不足自动上翻；按触发器包围盒计算位置与最大高度 | 打开后滚动工作区仍 `data-open=true` 且 286px 完整可见；500/600px 短视口不裁切 |
| 切换页面时导航胶囊位移 | 逐页核对胶囊宽度/位置 | 四页宽度与位置一致（93.5/80/93.5/80，x 不变） | 实测记录 |

回归：`node --test tests/studio-ui.test.cjs tests/editing-ux.test.cjs` → **26/26 passed**。

### 4.8 用户反馈：资料库不再新开窗口

旧资料库页是独立页面，历史入口使用 `target="_blank"`。接入共享外壳并共享项目上下文后，继续新开窗口会打断阶段导航；用户反馈后已改为同窗口跳转：

- 顶栏「资料库」、剧本页「项目资料」、右栏「检索资料与提问」均移除 `target="_blank"`，保留 `/static/data.html?project=…` 地址与深链接。
- 浏览器实测点击后无新页面，当前页 URL 变为同源数据页。
- `tests/data-workbench.cjs` 更新为同窗口断言，在 pgvector 临时库下 **1 passed**；`studio-ui.test.cjs` 14/14 通过。
- 资料库依赖集成数据服务：请按 README 用 `python -m scripts.start_data` 启动 8011；只用 8000 旧业务库时资料库接口会如实提示检查迁移状态。

修复后仍有用户反馈「还会跳新窗口」。核对服务端返回的 `studio-ui.js` / 页面 DOM 已无 `_blank`，判断为旧标签页或浏览器缓存继续执行旧脚本。已进一步加固：

- 页面响应 `Cache-Control: no-store`，`/static/*` 响应 `no-cache`（`app/main.py` 中间件）；
- 七个 HTML 的 CSS/JS 引用统一带 `?v=20261213b` 版本号；
- 重启服务后实测首页 `no-store`、静态资源 `no-cache`、HTML 引用全部带版本号；浏览器回归子集 7 passed。

### 4.9 用户反馈：页面切换动效

用户反馈阶段页面切换不够丝滑。此前只有组件级动效，页面间仍是整页硬刷新。本轮补充：

- 自定义页面过渡：同源链接旧页淡出 170ms → 主题底色 + 帧喵图标脉冲等待 → 新页外壳就绪后淡入 280ms；表单提交、脚本跳转和浏览器前进后退不拦截。
- `boot.js` 在 CSS 前写入主题底色，并用 `:root[data-fw-theme]` 覆盖各页旧 `:root` 背景，修复暗色主题下过渡时露出浅色/黑色画布的「闪黑屏」。
- 首版基于整页 View Transition 的交叉淡入已被替换：新页空白首绘快照在暗色主题下会先露出黑底，改为可控的主题底色过渡 + 载入图标；截帧实测明暗主题全程主题色连续。
- 主题切换 240ms 颜色过渡；分镜内部视图切换 260ms 入场。
- 全部动效在 `prefers-reduced-motion` 下关闭。
- 回归：浏览器子集 7 passed，资料库同窗口用例 1 passed。仍为多页应用，目标页数据按页加载；骨架屏/同文档局部切换可留作后续优化。

### 4.10 复核 REVIEW.md 的 P1/P2（2026-12-14）

用户提交 `.runtime/frameow-check-01a268/REVIEW.md`（约 70/100，先修 P1）。本轮已修复全部 P1、P2：

| 编号 | 修复 | 实测证据 |
| --- | --- | --- |
| P1-1 资料库导入被压扁 | 桌面限高列内的卡片改为 `flex:0 0 auto`，由外栏滚动 | 1440/1280 导入卡完整 515px；滚动后提交按钮 top=547 可见可点；`final/20-data-import-1440.png`、`final/20b-data-import-scrolled.png` |
| P1-2 资料库到剪辑丢 board | 阶段链接与指令面板统一携带 board；editing 只有 project 时列出方案选择/回到创作板并清理加载状态 | 创作板→资料库→剪辑两跳均带 board；只带 project 的剪辑页显示方案选择，无「准备中」；`final/21-editing-board-picker.png`、`final/24-data-no-board-editing.png` |
| P1-3 助手草稿跨项目串用 | 草稿按项目（含未绑定）分键，切换先保存后恢复 | 真实浏览器 A→未绑定→A→跨阶段均按预期；`studio-ui` 14/14 |
| P2-4 任务筛选选中态不明 | 筛选按钮加专用 class，脱离通用主按钮规则 | 浅色/夜间主题选中与未选中对比明显；`final/22-tasks-filters.png`、`final/25-tasks-night-filter.png` |
| P2-5 探头猫被当缩略图 | 缩略图选择器收窄为直接子图 `> img` / `:has(> img)` | 真实缩略图 248px/16:9，探头猫 72px 原比例，390 宽不显示；`final/23-board-peek.png` |
| P2-6 日常短版不一致 | `boot.js` 先判断 quick，再按深浅主题选完整版 | 竹影绿/落日橙/晴空蓝短版为 `frameow-quick.mp4`，夜幕蓝回退静态标志 |

回归：`scripts.test_local` **566 passed / 5 skipped**；`studio-ui` 14/14、`editing-ux` 12/12；writer/storyboard/media/editing 浏览器子集 7 passed；资料库浏览器用例（pgvector 临时库）1 passed。

未处理（REVIEW 的十页差距，需下一轮按数据模型/接口评估）：创作板只读三栏与平移缩放、双片同步比较、项目首页全局列表、移动端抽屉、任务历史范围。对应记录见 `docs/devlog/2026-12-14-frameow-review-fixes-01a268.md`。

### 4.11 二轮复验 REVIEW-2 的三项（2026-12-14）

用户提交 `.runtime/frameow-recheck-01a268/REVIEW-2.md`（77/100，上轮五项通过、一项部分通过）。本轮补齐三项：

| 编号 | 修复 | 实测证据 |
| --- | --- | --- |
| 1 统一资料库入口 | 依据面板、设置弹层、顶栏资料库统一按「当前项目 + 当前方案」生成；分镜载入/切换与项目切换由上下文事件同步，换项目清理旧 board | 创作板三处资料库链接均带同一 board；切到第二个方案后链接跟随；换项目后 URL 与链接都不再携带旧方案 |
| 2 失效链接恢复动作 | 初始加载文案改为「正在读取剪辑数据…」；分镜不存在时清空加载态并显示方案选择/回创作板；403/401 与网络失败分别提示，保留重新读取 | 不存在的 board：显示恢复引导 + 有效方案列表；403：「没有权限读取…」；网络中断：「暂时无法读取剪辑数据…点击重新读取重试」；`final/26-editing-invalid-board.png` |
| 3 区分历史确认与当前可用 | 方案选择器按 `confirmation_effective` 标注：有效→已确认；仅历史确认→上游已更新 · 需重新确认；来源失效→上游剧本已更新；否则待确认 | 模拟列表三种状态文案正确；`final/27-editing-board-history.png` |

回归：`studio-ui` + `editing-ux` **26/26 passed**；writer/storyboard/media/editing/api 浏览器子集 **7 passed**；资料库浏览器用例 **1 passed**（pgvector 临时库）；全量 `scripts.test_local` 首跑 565 passed / 5 skipped / 1 failed（媒体帧加载时序断言），单个文件重跑 2 passed，全量复跑 **566 passed / 5 skipped**，确认首跑为抖动并如实记录。

### 4.12 R3 用户批准的四段实施（2026-12-15）

按 `.runtime/frameow-r3-01a268/NEXT.md` 分四段独立提交，均未改数据库结构、模型职责与既有写接口：

| 阶段 | 提交 | 内容与证据 |
| --- | --- | --- |
| 0 项目下拉 + 最近记录 | `9643a74`、`283420c` | 项目下拉「打开项目资料库」带当前有效 board；换项目丢弃旧 board/thread；最近记录改由真实加载成功的 `project-loaded` 事件写入，归一化阶段、真实标题、按项目保存自己的 board，失败/无权不写入；`test_frameow_recent.py` 1 passed；`final/30-project-menu-board.png` |
| 1 关系视图 | `72e316c` | 创作板新增可切换只读三栏（依据 / 当前镜 / 前后镜），生成时参考资料严格按 `provenance.run_id` 匹配；剧本原句/历史来源、空素材、历史只读、手工方案、草稿、校验阻断、方向键与邻镜原选镜逻辑、收起助手、390/320 单镜头+抽屉；`test_storyboard_relations.py` 1 passed；`final/31`–`36` |
| 2 本机最近打开首页 | `83e34d3` | 新增 `/home`（`/` 仍为剧本页）；复用本机记录，逐项 GET 确认、失效/无权/身份变更/网络异常/方案失效分类、重试/移除、按编号打开与新建、存储禁用恢复；品牌/菜单/指令面板入口；`test_frameow_home.py` 1 passed；`final/40`–`42` |
| 3 同步审片 | 见本轮提交 | 同镜头当前版本成功视频配对；0/1/多条降级与显式选择；两路就绪才播放、较长片为时钟、短片末帧、拖回同步、单路有声、加载失败禁用与提示；冲突/未知先重读核对；采用复用原 select；切镜/刷新/Esc/退出清理；`test_video_sync_browser.py` 1 passed（真实 1s/2s H.264/AAC）；`final/50`–`52` |

阶段 0–2 回归：`test_api`、`test_frameow_recent`、`test_frameow_home`、writer/storyboard/editing 浏览器测试 8 passed；relations 浏览器 1 passed；`studio-ui` + `editing-ux` 26/26；storyboard 去脚本夹具 6/6；video/ark/semantic/storyboard/recent/home/relations 子集 15 passed；资料库 pgvector 用例 1 passed。

同步审片实测：稳定播放段（约 70 个 rAF 样本）`currentTime` 偏差多次运行最大约 **12–23ms**、均值约 6–17ms（目标 ≤80ms）；拖回 0.45s、拖到 1.5s 持末帧、再拖回 0.3s 恢复；冲突 409 与网络中断均重读且不自动重试；先后采用 A/B 后服务端只保留一个当前选用。局限：未做长视频/弱网真实缓冲、未用静音测试片验证音轨提示、偏差按 `currentTime` 而非呈现帧测量；详见 `docs/devlog/2026-12-15-frameow-r3-phase3-01a268.md`。

全量 `scripts.test_local`（含新增 4 个浏览器用例）：**570 passed / 5 skipped**（11 分 11 秒）；另资料库 pgvector 用例 1 passed、`studio-ui` + `editing-ux` 26/26、storyboard 去脚本夹具 6/6。环境与测试片说明见各阶段 devlog。

### 4.13 R3 复核修正（REVIEW-3，2026-12-15）

复核结论：四段主流程可进入内部试用；本轮按清单完成三项修正与测试维护，未新增功能/API/数据结构。详见 `docs/devlog/2026-12-15-frameow-r3-review3-fixes-01a268.md`。

1. **选用待核对独立于弹窗**：采用请求按 `identity|shotKey` 保持待确认；Esc/关闭/切镜不取消核对，响应后按原上下文重读并更新候选、入口及同镜头弹窗；重读失败标为待核对、禁用重复采用，提供只读「刷新核对」。测试覆盖重读 503→刷新、延迟 POST 下 Esc 后立即重开、关闭后核对再重开、切镜后返回；按 `run.id` 断言（重开时已选候选重排 A），每次明确采用只发 1 次 POST。
2. **项目可读 / 方案可用分离**：新增项目 200 + 方案 A 403 / B 503 组合用例；保留入口、去 board、分别提示无权/暂时无法确认，可重试或仅打开项目；不清本机历史；重试恢复带 board 链接与已校验方案名；正常状态不再重复长确认句；卡片/继续卡显示「方案 标题 · Vn」与项目短尾号/完整编号。
3. **首屏与审片体验**：关系模式收起重复标题/工具/说明，窄屏再收起页签并让关系视图回到滚动区顶部；抽屉贴工作区底边。390×844 预览约 y=301–493、抽屉栏 727–786，中心命中镜头区；320×700 同样通过；切镜与关抽屉后再次通过；1440×900 预览约 y=440（此前约 613）。审片就绪条移到视频下方；≤700px 控件吸顶，390 首屏播放与进度条可见，滚动后仍可见。
4. **测试产物**：首页/关系/同步三个浏览器脚本默认写 `.runtime/frameow-evidence`，pytest 包装默认写 `tmp_path/evidence`；仅显式 `FRAMEPILOT_EVIDENCE_DIR` 时更新归档截图。归档截图更新 31/33-34/36/40-43/50-52；服务端采用结果已核对进入 `/editing` 的 `selected_clips`（shot-1 恰一条、run_id 为最终采用 run，`timeline` 仍 null，未自动建时间线）。

本轮验证：`test_frameow_home.py`、`test_storyboard_relations.py`、`test_video_sync_browser.py` 3 passed（79s，归档显式更新）；同步测试后续含编辑页核对再次通过（26.6s）。复核方原探针 `test_extra.py`（7s 有声 / 4s 无音轨，原 `probe.cjs`）复跑 **1 passed（14.77s）**：响应丢失后 1 POST / 1 核对 GET / 页面与服务端均选 A；B 延迟响应 + Esc 后 `reads 1 calls 2`，重开 `pair order BA`、服务端 B、无 pageerror；静音片提示判定 true。全量 `scripts.test_local` **570 passed / 5 skipped**（10 分 23 秒）；资料库 pgvector 1 passed；fixtures 6/6；`studio-ui` + `editing-ux` 26/26。默认跑测试不再写入或改动归档截图（显式 `FRAMEPILOT_EVIDENCE_DIR` 才更新）。

### 4.14 R3.1 复核收尾：统一弹窗与视频列表选用入口

依据 `REVIEW-3.1.md`，只修同镜头重复选用入口，保留关闭/暂停/清理，不改 API/数据库/审核/剪辑语义。详见 `docs/devlog/2026-12-15-frameow-r3-review31-shared-adoption-01a268.md`。

- 列表 `availability()`/`showRuns()` 现与同步弹窗共用 `adoptRun` 与按 `identity|shotKey` 管理的 `syncAdoptions`：核对中/核对失败时该镜头所有列表「选用」按钮禁用并显示逐卡与列表级提示；其他镜头保持可点；点击处理器自检状态，旧节点不会二次 POST；重读失败只读刷新恢复，不重发 POST。
- 列表 `select` 不再占用全局 `busy()`；核对期间可打开同镜头同步弹窗（采用按钮同样禁用），也可操作其他镜头；结算后按 `run.id` 更新列表与弹窗。原 `test_ark_integration.py` 的等待从 `!busy` 改为等待「已选用此视频」。
- 新增浏览器断言：延迟列表 POST + 同镜头列表全禁用 + shot-2 独立；列表发起时打开弹窗只读/禁用、结算后按 run.id 恢复；列表发起 + 重读 503 → 列表全禁用/待核对提示/旧节点强点无第二个 POST/顶层只读刷新恢复；未结算时切到另一真实项目/方案 → 新项目无残留、旧项目结果正确。截图 `53-list-adoption-pending.png`、`54-list-adoption-unverified.png`。
- `tests/test_video_sync_browser.py` 1 passed（约 35s）；`storyboard-video/media-ux` 等夹具 6/6；`test_ark_integration.py`（等待改为「已选用此视频」）、`test_video_playback.py`（单独与全量通过；一次合并子集出现选用前媒体加载时序失败，已如实记录）、`test_semantic_video_review_browser.py`、`test_storyboard_browser.py` 等通过。
- 全量 `scripts.test_local`：**570 passed / 5 skipped**（12 分 10 秒）；资料库 pgvector 1 passed（12.75s）；`studio-ui` + `editing-ux` 26/26；R3 原探针 `test_extra.py` 18.51s 通过。默认测试未改动任何归档截图；归档截图更新/新增 50–54（53/54 为列表选用核对中/待核对态）。

### 4.15 R3.1 并发收尾：两镜回读乱序（d219c05 复核）

复核方确认重复选用问题已解决、UI 可冻结，同时发现并复现：两个镜头连续选用时，第一镜的整板 GET 比第二镜更晚返回，会把第二镜已选状态改回未选（服务端正确）。详见 `docs/devlog/2026-12-15-frameow-r3-review31-parallel-read-01a268.md`。

- 根因：`syncReloadRuns` 用整份快照覆盖 `runs` 并清理该方案全部 `unverified`，且未与 `refresh()` 共享防过期序号。
- 修正（仅 `app/static/storyboard-video.js`）：整板 GET 共享递增 `readClock` 与 `readFloor`；`shotReadClock` + `mergeRunsSnapshot` 按镜头合并快照，旧快照不覆盖较新镜头、不为已应用镜头以外清除待核对；`syncReloadRuns` 返回目标镜头 `clockBefore/readSeq/staleForTarget`，采用/只读刷新用 `snapshotViewFor` 选择「本次快照」或「当前最新合并状态」完成核对，既不卡 pending 也不用旧快照误报成功；常规 `refresh()` 起始设 floor、清空镜头时钟，之后更早的采用回读不写回列表。无 API/数据库/界面结构调整。
- 验证：复核原 `test_parallel.py` + `parallel.cjs` **1 passed（12.33s）**：`after release 已选用此视频 已选用此视频 enabled false reads 2 posts 2`；手动刷新后仍两镜已选、posts 2。新增正式用例 `tests/test_video_parallel_browser.py` + `video-parallel-playback.cjs`（两镜各两候选 1–4s、真实 FastAPI/Edge）**1 passed（约 17–22s）**，覆盖：A 第一镜回读延迟→放行后第二镜保持；B 交换顺序→第一镜保持；A/B 均断言无 `busy`、不手动刷新、POST 只 2 次、列表＋两镜重开弹窗＋剪辑 `selected_clips` 按 run.id 一致、`timeline===null`；C 核对 503 只读恢复；D 手动刷新与在途回读重叠；E 外部改选后旧快照不得覆盖或误报成功。截图 `55-two-shots-selected.png`。
- 回归：`test_video_sync_browser.py` 与并发用例复跑通过；去脚本夹具 6/6、`studio-ui` + `editing-ux` 26/26、R3 原探针 `test_extra.py` 15.68s 通过；全量 `scripts.test_local`（含新增并发用例）**571 passed / 5 skipped**（11 分 38 秒）；资料库 pgvector 1 passed（12.10s）；默认测试未改动归档截图，新增 `55-two-shots-selected.png`。

其余页面与修复前截图不受影响。

## 5　风险与已知问题

1. **最终测试数字**：全部修复落地后 `scripts.test_local` 为 566 passed / 5 skipped；`studio-ui` + `editing-ux` 26/26；独立审查浏览器回归 29/29。真实模型、付费生成与真实媒体导出仍未触发。
2. **演示数据不进入仓库**：演示数据库、`.runtime/` 产物与 `.impeccable/` 截图脚本均为本地临时物，不随功能提交；`docs/qa/` 仅保留本报告引用的截图。
3. **设置页真实保存在演示临时库执行**：已在演示临时库完成一次 PUT 版本更新（V1→V2，`expected_version` 生效）；未在业务库保存、未做删除（无删除接口），避免污染。
4. **任务页为当前项目范围**：无全局项目列表接口；方案多时聚合较慢（最多 6 个方案）；未加载缩略图。
5. **共享外壳的助手面板在桌面占 360px**：与设计稿满宽画布相比，分镜/剪辑页中栏实际宽度更小；这是保留既有「制作助手」交互的取舍，可在后续产品确认后改为默认收起。
6. **创作板自由连线、审片 A/B 同步播放、移动端完整时间线编辑**按交接包暂缓，未实现也未宣称。
7. **真实数据状态**：业务库当前无 `fp_model_profiles` 记录，模型选择器在真实库显示「先配置文本模型/读取失败」，属真实状态而非缺陷。
8. **验证范围**：只在本机 Edge/Chromium 无头环境采集；真实模型调用、付费生成与真实媒体导出均未触发，需另行验收。

## 6　回退方式（可逆）

- **整体回退**：本阶段改动分阶段提交在 `codex/database-foundation`（共享层/剧本 `303b8c1`、资料库 `abb3532`、创作板 `9b09f0e`、剪辑与互动故事 `f00c20a`，其余以最终提交为准）；可用 `git revert <sha>` 或从提交前基线 `2d89d14` 取回。品牌资源与共享层均为新增文件，删除即可恢复旧界面（旧页面 CSS/JS 逻辑未被替换）。
- **只回退某个页面**：移除该页 head 中的 `frameow.css` / 页面皮肤 / `frameow.js` / `boot.js` 引用即可回到旧样式，业务 JS 不需要回滚。
- **只关闭新外观**：删除 `studio-ui.css/js`、`studio-adapter.js` 的页面引用可恢复旧页面；不改数据。
- **关闭开屏**：访问任意页面加 `?splash=0`；或系统 `prefers-reduced-motion`；或删除 `frameow/boot.js` 引用。
- **回退设置/任务页**：删除 `app/main.py` 的两个路由与 `settings.*`、`tasks.*` 文件即可，其它页面不依赖。
- **数据回退**：本轮没有迁移/表结构/业务数据写入，无需数据库回滚；演示数据库可整体删除。

## 7　归档状态

- 改动文件与截图目录如第 2、3 节；阶段足迹：`docs/devlog/2026-12-13-frameow-ui-phase1…phase5-01a268.md`。
- 提交：已按阶段提交并推送 `codex/database-foundation`（`303b8c1` 共享层/剧本 → `abb3532` 资料库 → `9b09f0e` 创作板 → `f00c20a` 剪辑/互动故事 → `eabb84f` 设置/任务 → `c37964c` 审查修复 → `1b119fb` 验收归档；报告内最后一次小修以最终提交为准）。全量测试结果为修复后复跑，未把整合前结果当作最终结果。
- 本报告与阶段 2–5 足迹由文档整理者在整合验收阶段编写，内容区分「已验证 / 仅静态检查 / 未验证」，未把模拟或未触发的结果写成已验证。
