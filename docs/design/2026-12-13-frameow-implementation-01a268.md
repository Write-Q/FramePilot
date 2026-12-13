# 帧喵 Frameow UI 升级实施说明（DeepSeek 实施版）

2026-12-13　｜　依据 [DEEPSEEK.md](2026-12-13-frameow-ui-kit-01a268/DEEPSEEK.md)、[README.md](2026-12-13-frameow-ui-kit-01a268/README.md) 与十页设计稿　｜　实现基线 `codex/database-foundation`

本文是本轮 UI 升级的实施契约与阶段计划，不是新的品牌提案。品牌、页面组合、主题与交互以交接包为准；本文只记录如何落到现有代码、哪些必须保持、哪些暂缓。

## 0　不可破坏的边界

- 不改数据库结构、模型职责、环境变量、API 路径与字段、`framepilot:*` 存储键、事件名、DOM ID、既有业务流程。
- 不把设计稿里的虚构项目、素材、评审底栏、绝对定位和播放器搬进应用；页面数据一律来自服务端真实响应。
- 每个页面必须保留现有入口、深链接（`?project`、`?board`、`?thread`）、未保存保护、失败/未知状态入口。
- 现有测试是契约：`tests/studio-ui.test.cjs`、`tests/data-workbench.cjs`、`tests/writer-ux.test.cjs`、`tests/storyboard-*.cjs`、`tests/editing-ux.test.cjs`、`tests/video-batch-ui.test.cjs` 等不得因样式升级而失败或弱化断言。
- 共享外壳文件由整合者统一维护；分段开发者只改自己的页面文件，新增装饰节点不得移动业务节点、不得改变控件可访问名称。

## 1　共享设计层

### 1.1 文件与加载顺序

| 文件 | 作用 | 归属 |
| --- | --- | --- |
| `app/static/frameow/boot.js` | 首帧前设主题、注入开屏、跳过与失败回退 | 整合者 |
| `app/static/frameow/frameow.css` | 六主题令牌、基础排版、组件、顶栏、开屏、探头猫、旧类名皮肤 | 整合者 |
| `app/static/frameow/frameow.js` | `Frameow.theme / chrome / peek / palette / brand` 公共 API | 整合者 |
| `app/static/brand/**` | 交接包原样资产（Logo、图标、开屏视频、探头猫、头像） | 整合者 |
| `studio-ui.css/js`、`studio-adapter.js` | 共享外壳与适配器 | 整合者 |
| 各页 HTML/CSS/JS | 页面布局与组件 | 对应页面负责人 |

每页 `<head>` 内加载顺序：页面 CSS → `studio-ui.css`（仅挂外壳的页面）→ `frameow.css`（最后，负责皮肤覆盖）。`boot.js` 用阻塞脚本放在所有 CSS 之前；`frameow.js` 用 `defer`，必须在 `studio-ui.js` 之前加载。

### 1.2 主题令牌（来自交接包 themes.json）

HTML 根节点 `data-fw-theme` 取值：`sky`（晴空蓝，浅色默认）、`dusk`（暮霞紫）、`bamboo`（竹影绿）、`sunset`（落日橙）、`night`（夜幕蓝，深色默认）、`gold`（黑金）。`data-fw-scheme` 为 `light`/`dark`，供图片、阴影与品牌切换。

可用变量（其余颜色一律从变量派生，不写死）：

`--fw-pri --fw-hi --fw-glow --fw-ref --fw-alt --fw-lime --fw-bg --fw-paper --fw-ink --fw-sub --fw-tool --fw-cover --fw-fg --fw-line --fw-soft --fw-tint --fw-mix --fw-faint --fw-dots --fw-audio --fw-sound`

- `--fw-bg` 页面底色；`--fw-paper` 面板；`--fw-line` 边界；`--fw-ink/--fw-sub` 文字；`--fw-pri/--fw-fg` 主按钮；`--fw-ref/--fw-tint` 依据与引用；`--fw-tool` 深色浮动工具条。
- 猫、视频、封面、Logo 保持原色，不参与主题着色。
- 成功/失败/警告同时用图形、文字和颜色，不只靠颜色区分。
- 主题偏好 `localStorage: framepilot:frameow:theme`，缺省跟随系统；首屏绘制前由 `boot.js` 应用；用户选择优先并持久化。

### 1.3 排版、间距与动效

- 中文系统黑体栈；正文 15–18px，辅助 13–14px，标题 24–32px；时间码用等宽数字（`font-variant-numeric: tabular-nums`）。
- 8px 间距基准、细节 4px；桌面顶栏 72px；卡片圆角 14–18px，按钮 10px，选中边框 2px；触控区 ≥ 44px。
- 动效只优先 `transform`/`opacity`：换视图与选中 300–320ms、卡片间隔 45ms、连线 240ms；弹层 140ms、面板 220ms、引用高亮 260ms；换主题 240ms，不改变播放位置、不自动提交。
- `prefers-reduced-motion: reduce` 时取消位移、循环与开屏播放。

### 1.4 断点

- ≥1200：多栏（资料/剪辑/分镜按页定义）。
- 768–1199：主区 + 可切换侧栏。
- <768：单栏 + 底部抽屉；页面整体不横向滚动；真实重排，不整体缩放桌面版。

### 1.5 品牌与猫元素

- 全称组合 `brand/frameow-full.svg` 仅首次进入/关于使用；顶栏用 `frameow-short.svg`（浅色）与 `frameow-dark.svg`（深色），或应用图标 + 「帧喵」文字。
- 顶栏标志 32–36px，四周至少留图形宽度 1/8；功能区图标 20–24px，使用 `brand/icons/*.svg`（Lucide 许可保留在交接目录）。
- SVG 优先 `<img>` 引用，不内联重复多份；`frameow-app.svg` 用于头像/应用图标。
- 探头猫 `brand/look-down.svg`：贴在当前容器上边线，爪根跨过容器上沿；每个视口最多一只；宽 72–90px（首页卡片可 120px）；首次稳定选中后 240ms 出现，先露眼再落爪；空间不足、拖动、缩小、全屏播放或 <768 宽时隐藏；`pointer-events:none`、`aria-hidden="true"`。
- 助手统一使用 `brand/icons/assistant.svg` 与新头像，不再用旧文字头像。

### 1.6 开屏

- 首次冷启动按当前主题播放完整版 5.6s（浅/深各一），之后日常冷启动用短版 1.8s；深色短版未提供，用深色静态标志代替。
- 跳过：点击、Esc、「跳过」按钮；恢复会话、深链接（带 project/board/thread）、刷新/前进后退、减少动态效果、自动化浏览器（`navigator.webdriver`）直接进入。
- 应用并行加载；视频静音、按 contain 等比显示；视频失败/超时（≥6.5s）显示静灰底静态标志；不阻塞目标项目与操作。
- 本轮文件位于 `app/static/brand/splash/`。

## 2　页面实施顺序与映射

| 阶段 | 页面 | 关键还原点 | 现有能力映射 |
| --- | --- | --- | --- |
| 1 | 共享外壳、`/` 剧本 | 顶栏品牌/项目切换/阶段胶囊/搜索/主题/操作区；剧本纸面卡片、审核建议、引用核对栏、历史版本；可跳过开屏与探头猫 | `studio-ui.js` 外壳、`workbench.js` 现有 create/load/resume/stream/versions；`#evidence-panel` 引用栏 |
| 2 | `/static/data.html` 资料库 | 左来源与版本、中检索/问答、右原文定位；导入、索引中、失败重建、无结果、证据不足 | `data.html` 既有 inline 逻辑与 `/api/projects/{id}/data`；新增共享顶栏，保持独立入口 |
| 3 | `/storyboard` 创作板 | 镜头卡与选中态、首帧/关键帧/尾帧监看、版本与确认、图片/视频候选、A/B 对比、任务记录 | 现有分镜生成、媒体、视频、审核全部保留；画布平移缩放等无接口能力暂缓 |
| 4 | `/editing` 剪辑、`/play` 互动故事 | 媒体—监看—属性—时间线观感；互动故事沉浸式阅读与选项 | 现有时间线/字幕/音轨/导出与存档/分支流程 |
| 5 | 设置、任务、窄屏 | 按职责模型配置、任务状态与回源、<768 单栏与底部抽屉 | `/api/production/model-profiles`、各模块队列读取；缺全局项目列表时保留原入口并注明 |

暂缓项（明确记录、不伪造）：项目首页全局项目枚举与收藏（无接口）、创作板自由连线/分支编辑（无数据模型）、审片跨镜影响分析（无可靠关联）、移动端时间线完整编辑（保留预览与范围说明）。

## 3　验证与归档

- 每个阶段：`node --check`/页面加载检查 → 相关既有测试 → 1440×900、1024×768、390、320 截图 → 六主题抽查 → 减少动态效果抽查。
- 数据库相关测试只使用 `scripts.test_local` 与 `TEST_DATABASE_URL` 指向的本机可抛弃测试库，不用现有业务库跑清库测试。
- 每阶段提交：改动清单、截图路径、执行过的验证命令与结果、跳过项、风险与回退方式；提交按仓库约定只包含本任务文件。
- 视觉验收截图和对照记录放 `docs/qa/frameow-ui-<阶段>/`；足迹放 `docs/devlog/2026-12-13-frameow-ui-<阶段>-01a268.md`。
