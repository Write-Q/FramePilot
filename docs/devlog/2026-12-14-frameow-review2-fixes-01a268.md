# 帧喵二轮复验 REVIEW-2 修复足迹

日期：2026-12-14　｜　分支：`codex/database-foundation`　｜　短标识：01a268

## 用户需求

用户提交 `.runtime/frameow-recheck-01a268/REVIEW-2.md`：上轮六项中五项通过、一项部分通过（约 77/100），要求下一轮先处理三项：统一资料库入口、失效链接恢复动作、区分历史确认与当前可用。本文记录这三项的修复、证据与仍待产品化的内容。

## 决策

- 交付 REVIEW-2 指定的三项闭环修复，不改数据库结构、模型职责、API 语义与既有业务流程。
- 资料库地址统一由「当前项目 + 当前有效方案」计算：分镜载入/切换、项目切换时由上下文事件同步，避免页面初始挂载时还没分镜就固化成缺 board 的链接。
- 剪辑页对「分镜不存在 / 无权限 / 网络失败」分别给出恢复动作；不自动替换用户选定的版本，必须由用户重新选择或回创作板。
- 方案选择器只用 `confirmation_effective` 表示当前可用；`confirmed` 但 `confirmation_effective=false` 显示「上游已更新 · 需重新确认」，不显示「已确认」。
- REVIEW-2 的「产品后续」三项（只读三栏创作板、本机最近打开首页、同镜头同步审片与移动端抽屉）留到下一轮，不在本轮伪造交互。

## 实际改动

| 编号 | 根因 | 修复 | 文件 |
| --- | --- | --- | --- |
| 1 统一资料库入口 | `data-bridge.js` 挂载时只传 project，且创作板首次挂载早于分镜载入；`studio-ui.js` 设置弹层用 `FW.projects.current()` 计算资料库链接，缺少 board | data-bridge 增加 `dataHref(project,board)`、监听 `framepilot:studio-context` 用 `FramePilotWorkspace.getContext()` 同步链接、点击前再同步一次；setting 弹层保存资料库链接引用，在 `updateLinks()` 用当前 `ctx.storyboard_id` 更新；storyboard 切换项目时清理 URL 上不属于新项目的 board 参数 | app/static/data-bridge.js、studio-ui.js、storyboard.js |
| 2 失效链接恢复动作 | 初始 HTML 固定「正在准备后期工作台」；load 失败只弹错误，不清理加载文案、不提供重选 | 进入剪辑先显示「正在读取剪辑数据…」；`initialLoadFailure` 按 404/403/401/网络分别处理：分镜不存在时清空加载文案、显示方案选择与回创作板；无权限/网络失败给出可重试文案并保留“重新读取” | app/static/editing.js |
| 3 区分历史确认与当前可用 | 方案选择器只读 `board.confirmed`，历史确认但来源已切换时仍显示「已确认」 | 改为 `confirmation_effective ? 已确认 : confirmed ? 上游已更新 · 需重新确认 : source_current===false ? 上游剧本已更新 : 待确认` | app/static/editing.js |

## 验证证据

- 浏览器（8013 演示库，真实 HTTP + 演示模型替身）：
  - 创作板展开「创作依据」→「检索资料与提问」、设置弹层「项目资料与检索配置」、顶栏资料库三处 href 均带 `board=f6d83…`；点进资料库后顶栏「剪辑」仍带同一 board，剪辑页正常加载（无选择器、无错误）。
  - 切换方案 `#board-series` 到第二个方案后，依据链接/顶栏资料库链接同步为新 board。
  - 带旧项目 board 直接进入另一项目：URL 上的 board 被清理，依据链接和顶栏链接只保留新 project，不携带旧方案。
  - 有效 project + 不存在的 board：加载文案被替换为「没有找到这个分镜方案…」，出现方案选择器与有效方案选项；403 显示「没有权限读取…」；网络中断显示「暂时无法读取剪辑数据…点击重新读取重试」。
  - 模拟方案列表：`confirmed=true & confirmation_effective=false` → 「上游已更新 · 需重新确认」；`confirmation_effective=true` → 「已确认」；未确认 → 「待确认」。
- `node --test tests/studio-ui.test.cjs tests/editing-ux.test.cjs`：**26/26 passed**。
- `pytest tests/test_api.py tests/test_writer_browser.py tests/test_storyboard_browser.py tests/test_media_browser.py tests/test_editing_browser.py`：**7 passed**。
- 资料库浏览器用例（pgvector 临时库）：**1 passed**。
- 全量 `scripts.test_local` 首跑 **565 passed / 5 skipped / 1 failed**：唯一失败为 `test_video_playback.py::test_browser_actually_plays_and_selects_video`（`.video-inspection-frames img` 未在断言时完成加载）。单独重跑该文件 **2 passed**；随后全量复跑 **566 passed / 5 skipped**（10 分 56 秒），确认首跑为媒体加载时序抖动，记录未掩盖。
- 截图：`docs/qa/frameow-ui-phase1/final/26-editing-invalid-board.png`、`27-editing-board-history.png`。

## 局限与未验证

- 未用真实「上游剧本被重新确认后旧分镜失效」的数据库状态验证，仅用列表接口的模拟字段验证展示逻辑；可写限制仍由后端返回字段控制，未发现越权导出。
- 分镜不存在时同时保留后端错误详情（`#error`）与恢复引导，未隐藏错误详情；如果希望更轻的错误呈现可再调整。
- 项目切换只在「直接带旧 board 访问新项目」场景验证，未点选项目下拉框的完整交互路径；链接计算统一走 `FramePilotWorkspace.getContext()`。
- REVIEW-2 的产品后续（只读三栏、最近打开首页、同步审片、移动端抽屉）未实现。

## 下一步

1. 测试通过后提交并推送本轮三项修复。
2. 下一轮按 REVIEW-2「产品后续」实施：只读三栏创作板 → 本机最近打开首页 → 移动端单镜头抽屉；同步审片需先确认真实候选素材与播放能力。
