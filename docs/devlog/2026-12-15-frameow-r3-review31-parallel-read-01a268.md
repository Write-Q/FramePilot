# R3.1 并发收尾：两镜连续选用时旧回读覆盖新状态

日期：2026-12-15　｜　分支：`codex/database-foundation`　｜　短标识：01a268

依据：`.runtime/check-d219c05/REVIEW.md` 与 `test_parallel.py` / `parallel.cjs`。UI 设计已由复核方确认冻结；本轮只修前端整板回读的并发一致性，不改数据库、API、审核或剪辑语义。

## 问题与根因

- `adoptRun` 的选用请求以镜头隔离，但收尾的 `syncReloadRuns` 把每次 GET 结果直接整份覆盖 `runs`，并清理该方案全部 `unverified` 待核对；它没有与常规 `refresh()` 共享防过期序号。
- 复现：列表采用第一镜 → 第一份真实 GET 已取得「仅第一镜选中」快照但延迟交付 → 采用第二镜，第二份 GET 返回（两镜均选中）→ 放行第一份旧 GET → 第二镜被旧快照改回未选中。服务端仍两镜各选一条；手动刷新可恢复。
- 需要同时保证：旧响应不覆盖更新过的镜头、不解除无关镜头待核对、不误报成功；忽略旧响应时仍用有效快照完成原请求核对，按钮不能卡在核对中。

## 修正

- **统一读取序号**：`readClock` 全局单调递增；每次整板 GET（`refresh()` 与 `syncReloadRuns()`）领一个序号。`readFloor` 记录最近一次整板 `refresh()` 的起始序号，早于 floor 的采用回读不写入界面；`shotReadClock` 记录每个镜头最近已应用快照的序号。身份切换时 `ensureReadScope()` 清空这些状态，避免跨方案污染。
- **按镜头合并快照**：`mergeRunsSnapshot(snapshotRuns, seq)` 按 `shot_key` 分组，只对 `seq >= shotReadClock[shot]` 的镜头应用该快照；其余镜头保留当前更新数据；保持列表顺序。`loadedFor` 仅在确有待应用快照时更新。
- **只清对应镜头待核对**：`syncReloadRuns` 与 `refresh` 成功时只为 `appliedShots`（真实被更新到界面的镜头）清除 `unverified`；陈旧快照不再解除其他镜头的待核对。
- **核对使用有效视图**：`syncReloadRuns(loadedIdentity, targetShotKey)` 在读取前记录目标镜头 `clockBefore`；返回 `{snapshot, readSeq, clockBefore, appliedShots, staleForTarget}`。若目标镜头已有更新快照（`clockBefore > readSeq`），`snapshotViewFor(result)` 返回当前合并后的 `runs` 完成核对，否则使用本次快照；只按 `run.id` 判断。这样忽略旧响应时仍能结束 pending、不会卡核对中，也不会拿旧快照误报成功。
- **弹窗与只读刷新同样按有效视图**：`adoptRun` 更新同镜头弹窗 pair、`syncRefresh` 更新 pair 的消息与状态均改用 `snapshotViewFor(result)`；`syncRefresh` 传入当前 `shotKey`。
- **常规刷新**：`refresh()` 起始 `readFloor=readSeq` 并清空 `shotReadClock`，响应按新序号合并；页面开始新整板读取后，更早的采用回读不会把旧数据写回列表。若采用回读在手动刷新之后发起，其序号更高，仍可保留并完成核对。
- 其他入口（列表/弹窗共享 `adoptRun`、待核对禁用、只读刷新、切项目隔离）保持上一轮行为，未新增 UI；仅 `storyboard-video.js` 改动。

## 验证

### 复核方原回归用例

`pytest .runtime/check-d219c05/test_parallel.py -q -s` → **1 passed（12.33s）**，使用其原 `parallel.cjs` 与真实 GET 延迟。日志：`after release 已选用此视频 已选用此视频 enabled false reads 2 posts 2`；`manual refresh 已选用此视频 已选用此视频 posts 2`；服务端两镜均选中。延迟旧回读不再回退第二镜。

### 正式回归（新增 `tests/test_video_parallel_browser.py` + `tests/video-parallel-playback.cjs`）

真实 FastAPI、Edge、H.264/AAC；两镜各两个候选（1–4 秒，共 4 条），两镜各一张已选首帧。仅延迟真实整板 GET 的交付时机（`route.fetch` 先取快照），不伪造业务响应。测试约 **17–22 秒**通过：

- **A 第一镜回读延迟、第二镜先完成**：第一镜 pending 时第二镜按钮仍启用且整页无 `busy`；第二镜核对完成；放行旧回读后无 pending、第二镜仍为「已选用此视频」且禁用、两镜各自另一候选可点；POST=2；服务端两镜各选一条；`/editing` 的 `selected_clips` 按 `run.id` 与两镜采用结果一致、`timeline === null`；重开两镜的同步弹窗均把当前采用候选排在 A（按 `run.id` 核对）并通过「当前已采用」断言。**未手动刷新**。
- **B 交换顺序**：第二镜回读延迟、第一镜先完成；放行后第一镜仍保持已选；POST 新增 2（累计 4）；列表、两镜重开弹窗、剪辑选片按 `run.id` 核对通过。
- **C 核对失败只读恢复**：第一镜采用后回读 503 → 第一镜全部选用按钮禁用/待核对，第二镜已选保持、另一候选仍可点；顶层「刷新视频状态与记录」只读恢复，POST 不增（5），列表/弹窗/剪辑正确。
- **D 手动整板刷新与在途采用回读重叠**：采用回读在途时点常规刷新；刷新快照生效后放行更早回读；旧回读被忽略但 pending 仍按有效视图完成核对，不变回未选、不卡「核对中」，POST 不增（6），列表/弹窗/剪辑正确。
- **E 旧回读不误报成功**：采用回读在途时经外部 API 把该镜头当前选用改为另一候选；手动刷新取得更新快照后放行旧快照（仍显示原被采用候选）；旧快照不得覆盖或报成功，列表保持更新后的选用，提示为「未显示该候选已被采用/核对」且不含「已采用」，POST 不增；列表/弹窗/剪辑按更新后的 `run.id` 一致。
- `tests/test_video_sync_browser.py` 与并发用例一起复跑通过；截图新增 `55-two-shots-selected.png`。

### 回归与其他

- 全量 `scripts.test_local`（含新增 `test_video_parallel_browser.py`）：**571 passed / 5 skipped**（11 分 38 秒，无归档截图写入）；资料库 pgvector 用例 **1 passed（12.10s）**；去脚本夹具 **6/6**；`studio-ui` + `editing-ux` **26/26**；R3 原复核探针 `test_extra.py` **1 passed（15.68s）**。
- 复核方边界/跨模块验收脚本本轮未重跑；真实长片、弱网、真机声音仍未验证。

## 下一步

更新报告与 README，全量回归后提交推送并核对远程 SHA。UI 专项按复核意见冻结，不再新增界面范围。
