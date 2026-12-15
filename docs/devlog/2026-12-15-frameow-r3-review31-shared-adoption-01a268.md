# R3.1 复核收尾：统一同步审片弹窗与视频列表的选用入口

日期：2026-12-15　｜　分支：`codex/database-foundation`　｜　短标识：01a268

依据：`.runtime/check-r31-01a268/REVIEW-3.1.md`。只修同镜头重复选用入口，保留立即关闭、暂停与媒体清理；不改数据库、API、审核、剪辑语义，不新增 UI 功能。

## 问题与根因

- `syncAdopt` 已检查 `syncAdoptions`，但 `availability()` 的列表按钮禁用循环与 `showRuns()` 的 `action('select')` 点击处理器没有读取该表。弹窗关闭或核对进行中时，下方常规视频列表仍可点击「选用此视频」，同一 `run.id` 会再发第二个 POST。
- 列表选用原先包在全局 `busy()` 中：等待核对期间整页按钮都被禁用，无法保留其他镜头的独立操作，也不能在列表请求未结算时打开/操作同步审片弹窗。

## 修正

**一个共享入口 `adoptRun({run, shotKey, loadedIdentity, side, source, session})`**：

- 同步弹窗（`syncAdopt`）与视频列表（`showRuns` 的 `select` 按钮）都调用它；继续按 `identity|shotKey`（项目+方案+版本+镜头）管理 `syncAdoptions`。
- 请求开始：写入 `pending`；同步更新列表（禁用该镜头所有选用按钮、逐卡提示、列表级提示）与已打开的弹窗（按钮禁用、待核对消息）；`availability()` 与 `syncUpdate()` 均从同一状态派生。
- 核对成功：重读视频记录；删除 `pending`；按 `run.id` 恢复可选项并更新已选文案；若有同镜头弹窗则按 ID 更新候选对象与消息；列表显示「已采用…／已重新读取…」结果。
- 409/网络中断仍按重读结果反馈；重读失败：保留 `unverified`，禁用该镜头所有选用按钮；列表显示「有镜头的选用请求结果待核对：请点击上方「刷新视频状态与记录」只读刷新，核对前不要重复选用。」，每张候选卡有对应提示；弹窗提供只读「刷新核对」。**不重发 POST**；顶层「刷新视频状态与记录」或弹窗刷新成功读取后清理待核对状态。
- 其他镜头独立：键含 `shot_key`；只有受影响镜头的选用按钮被禁用/改文案，其他镜头按钮与检查/审核等其他操作保持可用。
- 点击处理函数自检：列表按钮点击先检查 `loadedIdentity`、`working`、`syncAdoptions.has(key)`、`canSelect()`、`selected/applicable/version`，旧节点/重复点击不会发 POST；弹窗按钮同样在 `syncAdopt` 入口检查 `syncAdoptions`。
- 列表 `select` 不再占用全局 `busy()`：交给 `adoptRun` 后立即释放，因此核对期间可以打开同步审片弹窗、操作其他镜头；成功/失败由列表提示与重读结果负责呈现；取消排队、检查、人工结论等其他动作仍沿用原 `busy()` 路径。
- 弹窗关闭/Esc/切镜仍走原 `closeSync`：立即暂停并释放媒体；核对由 `adoptRun` 独立收尾，不因弹窗关闭而提前返回。
- 列表按钮新增 `data-adoption`（`pending`/`unverified`）；每个候选卡 `data-adoption-state`；列表级提示 `#video-adoption-note`；样式在 `storyboard-sync-review.css`。

改动文件：`app/static/storyboard-video.js`、`app/static/storyboard-sync-review.css`。

## 验证（`tests/test_video_sync_browser.py` + `tests/video-sync-playback.cjs`）

同步测试扩为两项目（原项目及另一个真实项目/方案）与 3 个镜头候选视图，实测约 35 秒：

1. **弹窗采用 + 关闭**（主流程沿用并加列表断言）：
   - 重读 503：弹窗标待核对；Esc 关闭后，列表 shot-1 的两个「选用」按钮都禁用（`data-adoption="unverified"`），逐卡提示「…刷新视频状态与记录…」，列表级提示可见；重开弹窗点只读刷新后恢复：目标 run 为「已选用此视频」、另一条为可点「选用此视频」，没有新增 POST。
   - 延迟响应 + Esc / 关闭按钮 / 切镜：弹窗关闭后列表 shot-1 全部选用按钮为 `pending` 禁用；延迟结算后按 `run.id` 恢复（目标为已选，其余可点）；每次仍只有 1 个 POST。
2. **列表发起选用**（路由替身给 shot-2 一条候选，验证镜头独立）：
   - 延迟列表 POST：shot-1 两个选用按钮全部禁用（已选按钮保持「已选用此视频」，另一条改「选用核对中…」），**shot-2 按钮仍启用**；列表提示「正在核对中」。
   - 此时打开 shot-1 同步弹窗：两枚采用按钮禁用、消息提示核对中；放行响应后弹窗消息「已采用该视频…」，按 run.id 目标侧为「当前已采用」，另一侧可点；列表按 run.id 更新，shot-2 仍可点；只有 1 次 POST。
   - 列表发起 + 重读 503：列表标 `unverified`、全部 shot-1 选用按钮禁用、提示只读刷新，shot-2 仍可点；强制解除旧按钮禁用并点击，点击处理器拒绝且 POST 数不变；点顶层「刷新视频状态与记录」只读读取后恢复（目标 run 已选、另一条可点、提示消失），POST 数不变。
3. **切项目不污染新项目**：旧项目列表 POST 延迟未结算时导航到另一个真实项目/方案；新项目页无待核对提示、无列表禁用状态、0 条视频；放行旧响应后新项目仍干净，旧项目服务端选中正确 run；返回旧项目显示已选状态、无待核对残留。
4. 原同步播放/拖动/短末帧/声音/冲突 409/网络中断/空候选/加载失败/390 吸顶等断言保持通过；`storyboard-video-ux` 等去脚本夹具 6/6；`test_ark_integration.py` 因列表选用不再占 `busy`，等待条件从 `!busy` 改为等待「已选用此视频」按钮，测试通过。
5. 截图：`53-list-adoption-pending.png`、`54-list-adoption-unverified.png`（列表级提示与逐卡提示）。

- 全量 `scripts.test_local`：**570 passed / 5 skipped**（12 分 10 秒，无归档截图写入）；资料库 pgvector 用例 **1 passed**；去脚本夹具 **6/6**；`studio-ui` + `editing-ux` **26/26**；复核方 R3 原探针 `test_extra.py` 复跑 **1 passed（18.51s）**。
- 迭代记录：合并子集回归时 `test_video_playback.py` 曾失败 1 次（断言在列表选用之前的媒体加载/时长阶段，具体行未再复现），单文件复跑 2 次、后续子集与全量均通过；R3 阶段也出现过同类时序波动。保留如实记录，不把它当作本轮选用逻辑失败或已根因修复。

## 局限

- 选用仍是先 POST 再只读重读的既有契约；本轮未改服务端幂等/事务，也未改 `video_runtime.py` 的已选去重语义。
- 核对失败后必须经只读刷新恢复；不会自动定时重试。真实弱网、长片、真机声音仍未验证。
- 复核提到的 `test_chain.py` / `test_boundary.py` 等独立验收脚本本轮未重跑；本轮以自建真实浏览器用例与既有回归为准。
- 列表 `select` 不再显示全局 busy 遮罩；改用按钮禁用、逐卡/列表级提示表达状态（`test_ark_integration.py` 的等待已改为等待「已选用此视频」按钮）。
