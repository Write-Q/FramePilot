# 帧喵 Frameow UI 升级 · 阶段 4 足迹：剪辑与互动故事

日期：2026-12-13　｜　分支：`codex/database-foundation`　｜　短标识：01a268

## 用户需求

交接包要求剪辑页按 05-edit 呈现媒体—监看—属性—时间线的联动观感，同时接回现有本地素材、字幕、声音与 FFmpeg 导出流程，失败/重试/成片打开状态可区分；互动故事页按 10-story 保持沉浸阅读与选项，不遮挡、不虚构播放能力。不得静默覆盖时间线，也不得把没有接口的拖拽编辑做成假交互。

## 决策与理由

- **剪辑页信息架构**：≥1440 三栏（左素材与输出设置、中预览与时间线、右确认与导出）；<1440 单列但保留全部真实控件；折叠结构（`studio-tools`）保持 adapter 可继续工作。
- **时间线轨道只做表现层**：新增 `#edit-timeline` 由 `editing.js` 用当前草稿的真实片段/字幕/音轨数据绘制；点击轨道段会展开对应折叠并定位真实控件。没有拖拽裁剪接口，卡内明确写「拖拽改时长暂缓，请在下方参数中修改」，不制造假拖拽。
- **右栏取舍**：每镜的裁切/增益等真实参数在现有 `#clips` 参数卡中（无法在无 JS 搬移时复制节点），因此右栏承担「成片确认 + 保存/导出/重新读取/回到创作板」，真实参数仍在中栏；不复制或伪造一套属性面板。
- **预览区真实状态**：`#export-preview` 空态为中性监看框；有成片时渲染真实导出视频与下载；渲染中/失败/未知仍只显示真实状态，不做自动重试。
- **互动故事沉浸式两栏**：左栏当前场景画面（使用真实 `ready` 插图；无图时用令牌渐变 + 真实场景/路线/回合信息，不伪造图片）、右栏叙述流 + 编号选项 + 行动输入；存档/开局在左栏，进场后窄屏沉到卡片下方。
- **顶栏走独立页 chrome**：`Frameow.chrome.mount({project:false,nav:false,current:'play',actions:[存档,刷新]})`，按钮复用真实 `#sessions`/`#refresh`/`#reload-list`；不显示制作阶段导航，保持沉浸。
- **不放探头猫**：卡片紧贴顶栏，猫会遮挡顶栏或输入；以角色/品牌顶栏与视觉卡代替，符合「装饰不遮挡操作」要求。
- **测试契约调整（需要说明）**：旧 `tests/editing-ux.test.cjs` 按「无共享外壳」编写，390 视口下工作区默认在「助手」页签内且折叠。整合时在 fixture 中先点击「工作区」并展开 `main details.studio-tools`（与 data-workbench/writer-ux 的既有做法一致），断言与业务流程未放宽；另外两处选择器随真实 DOM 变化更新：成片视频改查 `#export-preview video`、验收意见改查 `#exports textarea`（旧的无障碍名称在 12-12 起就不存在，属既有漂移）。

## 实际改动

| 文件 | 说明 |
| --- | --- |
| `app/static/editing.html` | 三栏布局、预览/时间线/确认容器；51 个既有 ID 保留 |
| `app/static/editing.css` | 页面基础层 |
| `app/static/editing.js` | 仅表现层：时间线轨道渲染/缩放/定位、折叠默认展开；业务请求与状态未改 |
| `app/static/frameow-editing.css`（新增） | 剪辑页皮肤与响应式/主题/减少动态效果 |
| `app/static/game.html` | 沉浸式两栏故事卡；35 个既有 ID 保留 |
| `app/static/game.css` | 页面基础层 |
| `app/static/game.js` | 仅表现层：故事画面渲染、按钮钩子、渲染事件；开局/行动/判定/存档/分支/重试/导出未改 |
| `app/static/frameow-game.css`（新增） | 互动故事页皮肤 |
| `app/static/frameow-game.js`（新增） | 独立页顶栏（品牌/主题/存档/刷新） |
| `tests/editing-ux.test.cjs` | 仅适配外壳与真实 DOM 的测试步骤/选择器，见上文 |

## 验证证据

- `node --check app/static/editing.js`、`game.js`、`frameow-game.js` 通过；页面 ID 自查：editing 51 个、game 35 个无重复，脚本引用全部存在。
- 剪辑页演示截图（真实 HTTP + 真实 PostgreSQL，模型替身）：`docs/qa/frameow-ui-phase1/demo/05-editing-desktop.png`（三栏 + 时间线轨道 + 确认栏）；空态真实服务截图 `real/42-editing-empty.png`、`real/43-editing-empty-mobile.png`。
- 互动故事截图：`real/30-play.png`、`real/31-play-mobile.png`；演示中的 `/play` 无存档数据，空白开局与真实空态一致。
- `tests/editing-ux.test.cjs` 在当前外壳下的运行结果见阶段验收报告（任务列表在通过时逐条记录）；`tests/editing-real-playback.cjs`、`test_editing_browser.py`、`test_game.py` 纳入同一轮回归。
- 页面在 1440/1024/390 的截图报告 `overflowX=false`，演示页 `errors: []`。

## 局限与未验证

- 未用真实 FFmpeg 成片验证预览播放、字幕烧录与音轨混合的实际效果；未触发真实媒体导出与人工验收。
- 剪辑时间线的拖拽裁剪、波形图、播放头精确逐帧控制未实现（无接口/无渲染产物）；轨道比例基于真实时长但缩放为视觉缩放。
- 互动故事的「有存档进行中 + ready 插图」状态未用真实模型图片验证（未生成付费插图）；空态与流程结构已覆盖。
- 移动端完整时间线编辑暂缓；<1024 以真实表单单列呈现。

## 下一步

阶段 5 设置/任务页与全局回归；真实媒体/成片效果与真实模型生成需在配置密钥后另做验收，不计入本轮 UI 验证。
