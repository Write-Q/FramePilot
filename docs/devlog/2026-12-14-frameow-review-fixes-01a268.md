# 帧喵 Frameow 复核反馈修复（P1/P2）足迹

日期：2026-12-14　｜　分支：`codex/database-foundation`　｜　短标识：01a268

## 用户需求

用户提交 `.runtime/frameow-check-01a268/REVIEW.md`：对照设计交接复核当前实现，评分约 70/100，要求「先处理 P1 再验收」。本文记录本轮修复的范围、根因、证据与暂缓项。

## 决策

- 本轮只修 REVIEW 的 **P1（3 项）与 P2（3 项）**，不动数据库、模型职责、API 与既有业务流程。
- REVIEW 的「十张设计稿差距」中需要新数据模型/接口的部分（创作板只读三栏与画布操作、双片同步比较、项目首页全局列表、移动端抽屉、任务历史范围）不在本轮硬做假交互，按 REVIEW 建议留到下一轮按可行性逐项实施，并保留现有真实入口。
- 修复均保持可逆：CSS 收窄选择器、导航补参数、新增方案选择区；旧入口与 URL 不变。

## 实际改动与根因

| 编号 | 问题 | 根因 | 修复 | 证据 |
| --- | --- | --- | --- | --- |
| P1-1 | 资料库导入表单被压扁（1440×900 高度 515 只剩 157，保存按钮被裁） | 桌面左右栏是限高 `overflow:auto` 的 flex 列，卡片默认 `flex-shrink:1`，被压缩后 `.fd-import-card{overflow:hidden}` 裁掉内容 | `frameow-data.css` 对 `.fd-col>*`/`.fd-col-main>*` 设 `flex:0 0 auto`，限高交给外层滚动 | 修复后 1440/1280 导入卡完整高 515px；滚轮滚动外层（scrollTop 357）后提交按钮 top=547 可见可点；截图 `final/20-data-import-1440.png`、`final/20b-data-import-scrolled.png` |
| P1-2 | 资料库点「剪辑」只带 project，丢失 board，到达后提示手填并停在「准备中」 | `frameow.js stageHref` 只接受 project；`mountPageChrome`/`paletteCommands` 未携带当前 board；`studio-ui` 的资料库链接未带 board；editing 页只有 project 时直接报错 | 新增 `currentBoardId()`，`stageHref(stage,project,board)` 对创作板/资料库/剪辑都带 board；指令面板、独立页顶栏、studio 外壳资料库链接同步；`data.html` 的「进入分镜」保留 board；editing 页在「有项目无分镜」时改为读取项目方案列表，展示方案选择 + 「回到创作板」，清理「准备中」、禁用刷新 | 创作板→资料库→剪辑两跳 href 均含 `board=f6d83…`；带 board 的剪辑页正常加载（无报错/无选择器）；只带 project 的剪辑页显示 1 个方案选项、message「请选择…」、refresh disabled；8011 无分镜项目显示空态引导；截图 `final/21-editing-board-picker.png`、`final/24-data-no-board-editing.png` |
| P1-3 | 助手草稿跨项目串用（同一标签 A→未绑定→B 仍保留原文） | `studio-ui.js` 全局只用一个 `framepilot:studio:composer-draft` 键，`bind()` 切换项目不回存取 | 改为按项目分键 `composer-draft:<project|unbound>`；初始绑定先恢复、切项目前保存旧键再恢复新键；项目创建迁移时同样保存/恢复；发送成功只清当前项目键 | 真实浏览器：A 输入「项目A草稿」→ 未绑定页为空 → 回 A 恢复原文 → 跨阶段（创作板）仍恢复；未绑定草稿与 A/B 互不影响 |
| P2-4 | 任务筛选四个按钮始终蓝底白字，选中态难辨 | `tasks.html` 筛选按钮无 class，命中 `frameow.css` 的通用 `[data-fw-theme] button:not([class])` 主按钮样式，压过 `tasks.css` | 给四个按钮加 `status-tab` class，脱离通用主按钮规则，沿用 `.status-tabs button[aria-pressed]` 样式 | 浅色 `全部` 选中白底蓝字、其余透明灰字；点 `已完成` 后选中态正确移动；夜间主题选中纸色底 `rgb(30,41,65)` + 蓝字，其余透明；截图 `final/22-tasks-filters.png`、`final/25-tasks-night-filter.png` |
| P2-5 | 探头猫被当作镜头缩略图：空镜头占位消失，猫图被裁成 16:9 深底矩形 | `storyboard-monitor.css` 用 `.shot-card img` / `:has(img)` 命中所有后代图片，包含 `.fw-peek` 装饰图 | 收窄为 `.shot-card > img` 与 `.shot-card:has(> img)`（storyboard.css 同步），只匹配真实缩略图 | 注入临时缩略图后占位 `::before` 隐藏、缩略图 248px/16:9；探头猫 img 仍 72px 且 `aspect-ratio:auto`；390 宽探头猫数量 0、无横向溢出 |
| P2-6 | 日常短版启动不一致：竹影绿/落日橙优先返回浅色完整版 | `boot.js media()` 在 quick 判断前先命中 bamboo/sunset 的浅色完整视频 | 调整顺序：`quick` 优先返回短版（深色短版缺失回退静态标志），再按深浅返回完整版 | 非强制开屏、人类上下文实测：竹影绿/落日橙/晴空蓝均 `frameow-quick.mp4`；夜幕蓝 `fallback=true` 静态标志 |

## 验证证据

- `node --test tests/studio-ui.test.cjs`：**14/14 passed**（含更新后的草稿隔离断言：切换到其他项目为空、返回原项目恢复、未绑定单独一档）。
- `node --test tests/editing-ux.test.cjs`：**12/12 passed**。
- `pytest tests/test_api.py tests/test_writer_browser.py tests/test_storyboard_browser.py tests/test_media_browser.py tests/test_editing_browser.py`：**7 passed**。
- `pytest tests/test_data_agent.py::test_data_browser`（pgvector 临时库）：**1 passed**（资料库同窗口、导入、检索、引用流程）。
- 浏览器复核脚本（本机 8000/8011/8013 + Edge）：P1/P2 六项逐项结果见上表；另有真实浏览器草稿隔离、指令面板 board 参数、夜间任务筛选、缩略图/探头猫、短版开屏实测。
- `scripts.test_local` 全量：**566 passed / 5 skipped**（10 分 14 秒，本机可抛弃 PostgreSQL + 模型替身 + Chromium，含 writer/storyboard/media/editing 真实浏览器流程）。

## 局限与未验证

- P1-1 只验证了滚动可到达提交按钮；未在长文档列表（>10 份资料）下单独压测桌面三栏滚动，但修复对所有卡片生效。
- P1-2 的方案选择来自现有 `GET /projects/{id}/storyboards`；空项目/无分镜、待确认方案分别显示引导，但真实「多个历史方案」列表的视觉密度未单独调优。
- P1-3 草稿按项目隔离，未再按助手会话细分；同一项目不同会话共享一份草稿，符合当前单用户单标签使用。
- P2-5 用真实页面 + 临时 DOM 缩略图验证，未触发真实首帧生成（不调用付费模型）。
- REVIEW 的十页差距中创作板只读三栏/平移缩放、双片同步比较、项目首页、移动端抽屉、任务历史范围仍未实现，需下一轮按数据模型与接口能力逐项确认。

## 下一步

1. 等全量测试结束，提交并推送本轮修复。
2. 下一轮按 REVIEW 的十页差距评估：优先做不改数据结构、可复用现有接口的「创作板只读三栏 + 首页最近项目」，再评估同步比较与移动端抽屉。
