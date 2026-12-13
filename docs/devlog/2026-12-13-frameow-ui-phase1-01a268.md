# 帧喵 Frameow UI 升级 · 阶段 1 足迹

日期：2026-12-13　｜　分支：`codex/database-foundation`　｜　短标识：01a268

## 用户需求

按交接包 `DEEPSEEK.md` / `README.md` 与已确认的帧喵 Frameow 品牌设计，对 FramePilot 现有界面做全面升级：优先设计还原度、交互流畅性与现有业务完整性；分阶段开发、测试与归档；不得修改数据库架构、模型职责与已有业务流程。

## 决策与取舍

- **共享设计层单独建立**：`app/static/frameow/boot.js` + `frameow.css` + `frameow.js` 提供六主题、品牌元素、开屏、探头猫、指令面板与独立页顶栏；页面 CSS 只负责各自布局。理由：六个页面共享一套令牌，避免全局替换 `FramePilot` 代码标识（交接包明确禁止）。
- **旧外壳保留可回退**：`studio-ui.js/css` 保留所有既有 DOM ID、辅助功能名称与布局机制，只更换视觉与顶栏结构；`tests/studio-ui.test.cjs` 的 14 条行为约束不改断言直接通过。
- **开屏可跳过且不阻塞**：首次冷启动按主题播放完整版，日常短版；深链接、刷新/前进后退、减少动态效果、自动化浏览器直接进入；视频失败/超时回退静态标志；点击、Esc、「跳过」立即进入。
- **探头猫克制使用**：每个视口至多一只，只在容器上沿探头，`pointer-events:none`、`aria-hidden`；<768 宽隐藏。
- **剧本页重排以现有节点为原料**：`studio-adapter.js` 只在剧本页把结果区整理为「左卡片/中剧本/右依据」三栏，移动的仍是原节点；新增浮动工具条全部映射到真实的刷新/版本/依据/导出动作，不新增假按钮。
- **模型配置读取失败属真实状态**：本机业务库没有 `fp_model_profiles` 记录，界面如实显示读取失败/先配置，不用假数据填充。
- **暂缓**：项目首页全局项目枚举/收藏（无服务端接口）、创作板自由连线与缩放（无数据模型）、审片跨镜影响分析（无可靠关联）、移动端完整时间线编辑，均按交接包要求保留原入口并在后续阶段说明。

## 实际改动

- 新增 `app/static/brand/**`：交接包原样 Logo、图标、开屏视频、探头猫、头像。
- 新增 `app/static/frameow/boot.js`、`frameow.css`、`frameow.js`。
- 新增 `app/static/frameow-writer.css`；改造 `app/static/index.html`、`workbench.js` 的展示上下文。
- 重写 `app/static/studio-ui.css` 外壳布局；`studio-ui.js` 顶栏接入品牌、项目切换、阶段胶囊（创作板/剧本/资料库/剪辑）、任务、设置、主题、指令面板、助手品牌化，保留全部会话恢复逻辑。
- `studio-adapter.js` 增加剧本页三栏整理、浮动工具栏与探头猫；其它页面适配保持原逻辑。
- `app/main.py` 预留 `/settings`、`/tasks` 页面路由（页面在阶段 5 交付）。
- 新增 `docs/design/2026-12-13-frameow-implementation-01a268.md` 实施契约。

## 验证证据（阶段 1 当时）

- `node --test tests/studio-ui.test.cjs`：14 passed / 0 failed（1440 与 390/320 断点、未知结果重试、模型固定版本、引用、宽度记忆均通过）。
- `pytest tests/test_api.py tests/test_writer_browser.py`：3 passed（真实 PostgreSQL 临时库 + 浏览器，模型替身）。
- 真实业务库项目 `4b2ff84e...` 截图：三栏剧本页、六主题、开屏浅/深、指令面板、移动端；报告见 `docs/qa/frameow-ui-phase1/real/report.json`。
- 浏览器控制台无 JS 报错；1440/1024/390 均无横向溢出。

## 局限与未验证

- 业务库没有已确认分镜/图片/视频/成片数据，分镜、剪辑、任务、设置页面的真实数据截图需用测试专用数据库或新页面验证，阶段 3–5 单独记录。
- 真实模型调用、付费生成、真实媒体导出未验证（本阶段不触发）。
- 开屏视频在 Edge/Chromium 无头环境验证；其他浏览器仅按静态回退设计实现，未逐一实测。
- 截图中的项目为仓库本机已有开发项目，不是新造业务数据；资料库截图使用独立集成数据服务的真实 3 份资料。

## 下一步

阶段 2 资料库、阶段 3 创作板/分镜、阶段 4 剪辑与互动故事、阶段 5 设置/任务/窄屏与回归，分别补齐测试、截图和提交。

## 整合验收与复核修复（同日收尾）

独立审查与跨断点回归期间发现并修复：

- **剧本页右栏依据面板未挂载**：`studio-adapter.js` 在 grid 仍处于 detached 状态时用 `document.getElementById` 找 `#identifier` 返回 null，导致项目编号、资料链接、创作依据面板全落到中栏。改为提前保存节点引用后再在右栏挂载；8011 真实项目实测 `dataLinkInSide/evidenceInSide/identifierInSide=true`，截图 `docs/qa/frameow-ui-phase1/final/07-writer-pins-side.png`。
- **同一会话内开屏重播**：深链接跳过分支没有写会话标记；所有跳过分支统一写 `sessionStorage` 后，实测深链接进入→回首页不再重播，首访真人冷启动仍会播放，Esc 跳过正常。
- **768–1023 顶栏阶段导航被压扁**：为平板断点补紧凑规则（隐藏项目 chip、英文副标与按钮文字、缩小胶囊），实测 768 宽导航宽 478px、所需 247px、无横向溢出；四阶段均可点。
- **独立页面滚动后主题/项目弹层跑到视口外**：弹层改为按触发器包围盒的 fixed 定位，滚动或缩放自动收起；settings 页滚到底后主题弹层仍完整可见（截图 `final/09-settings-scrolled-popover.png`）。
- **资料库页项目切换跳到剧本页**：资料库 mount 共享顶栏时补 `stage:'data'`，实测载入项目后仍停留在 `/static/data.html?project=…`。
- **创作板选中镜头卡整卡被染成主色**：收窄页面皮肤的按钮主色选择器，排除镜头卡/候选卡/监看器帧位按钮；选中态恢复 2px 主色描边 + 浅色底。
- **互动故事独立顶栏被隐藏**：修正 `.game-page.fw-has-chrome>header` 把新顶栏一并隐藏的规则，改为排除 `.fw-topbar` 后才隐藏旧页头。
- 测试脚本 `tests/editing-ux.test.cjs` 更新：先展开工作区与折叠项、预览视频选择器改为 `#export-preview video`、验收意见继续用可访问名 `getByLabel(/^验收时间线/)`。这是修正 10–12 月遗留、在 HEAD 即失败的交互步骤，不降低业务断言；在 HEAD 基线上同样 9 项失败、修复后 12/12 通过。
- 复核清理：移除探针文件；`Lucide-LICENSE.txt` 随图标带入 `app/static/brand/`；未引用的品牌合成图不纳入；助手空态使用 `portrait.png`，避免资产闲置。

最终验证：`scripts.test_local` 全量 **566 passed / 5 skipped**（12–13 分钟，本机可抛弃 PostgreSQL + 模型替身 + Chromium；含 writer/storyboard/editing 真实浏览器流程）；`node --test tests/studio-ui.test.cjs` 14/14；`node --test tests/editing-ux.test.cjs` 12/12；独立审查浏览器回归 29/29。未验证：真实模型质量与计费、真实媒体导出效果（另有既有脚本覆盖但本轮未用真实供应商）、Firefox/Safari（`color-mix()` 与 `:has()` 依赖 Chromium 现代版本）。

## 验收后用户反馈修复（顶栏稳定与项目下拉）

用户试用时反馈「头部导航栏乱跳、导航栏左侧项目下拉展开不完整」，复现并修复：

- **导航栏乱跳**：项目 chip 宽度原为内容自适应（初始 96px，上下文绑定后变成 230px），把居中的阶段导航从 x≈412 推到 x≈501，PerformanceObserver 捕获到一次布局偏移。改为固定 210px 宽（窄屏 112px、平板断点隐藏），标签用省略号截断。修复后 0–1800ms 采样导航 x 恒为 488，LayoutShift 记录为空。
- **项目下拉展开不完整/被打断**：弹层此前在任意 scroll（包括助手消息自动滚动、工作区滚动）时直接关闭，并且固定在打开瞬间的位置。改为滚动时跟随触发器重新定位、不关闭；下方空间不足时自动翻到上方；打开时按触发器包围盒定位并限制最大高度。实测打开后滚动工作区仍保持 `data-open=true`，高度 286px 完整可见；短视口（500/600px 高）也不裁切。
- **主导航胶囊宽度**：核对 writer/board/editing 三页，四个胶囊宽度与位置完全一致（93.5/80/93.5/80，x 不动），排除切换页面时的跳动。
- 回归：`node --test tests/studio-ui.test.cjs tests/editing-ux.test.cjs` → **26/26 passed**。证据截图 `docs/qa/frameow-ui-phase1/final/13-topbar-stable-popover.png`。

### 资料库改为同窗口导航

用户反馈「为什么要在新窗口创建界面」。原因是旧资料库页原为独立页面，历史入口用 `target="_blank"` 打开；本次已接入共享外壳与同一项目上下文，继续新开窗口会割裂阶段导航。已把顶栏「资料库」、剧本页「项目资料」和右栏「检索资料与提问」改为当前窗口跳转，页面地址与深链接 `/static/data.html?project=…` 保持不变。`tests/data-workbench.cjs` 相应改为同窗口断言并复跑：pgvector 临时库下 **1 passed**；`studio-ui` 14/14 通过。浏览器实测点击「资料库」无新开页面，URL 变为同源数据页。

用户再次反馈「一点资料库还会跳新窗口」，核对服务端已无 `_blank`，判断为旧标签页/浏览器缓存继续使用旧 `studio-ui.js`。补充两项防缓存措施：`app/main.py` 为页面返回 `Cache-Control: no-store`、`/static/*` 返回 `no-cache`；七个页面 HTML 的 CSS/JS 引用统一加 `?v=20261213b`。重启 8000/8011 后实测：首页 `no-store`、静态资源 `no-cache`、页面引用均带版本号；浏览器子集回归（writer/storyboard/media/editing 共 7 项）通过。此后修改外壳无需用户强制刷新。

### 页面切换动效

用户反馈「界面之间切换不够丝滑，动态效果没加吗」。此前只有组件级动效（开屏、弹层、悬停、主题切换、探头猫），阶段之间的整页导航仍是硬刷新。本轮补充：

- **自定义页面过渡**：同源链接先让当前页淡出 170ms，加载期间显示主题底色 + 帧喵图标脉冲，目标页外壳就绪后淡入 280ms；表单提交、脚本跳转与浏览器前进后退不拦截。全链路受 `prefers-reduced-motion` 约束。
- **首绘主题底色**：`boot.js` 在 CSS 加载前按主题写入根背景；`frameow.css` 用 `:root[data-fw-theme]` 提高优先级，压过各页旧 `:root` 背景色，避免淡出/淡入时露出不一致底色（用户反馈的「闪黑屏」根因之一）。
- **放弃整页 View Transition**：首版用 `@view-transition` 交叉淡入时，新页快照可能只含空白首绘，暗色主题下会先露出黑/空白底再跳内容；改为上述可控过渡 + 载入图标，实测明暗主题截帧均为连续主题色，无黑屏/白闪。
- **换主题 240ms 颜色过渡**：切换瞬间临时给元素加颜色/边框过渡，避免整套配色瞬跳；`prefers-reduced-motion` 时不加。
- **分镜内部视图切换**：镜头/文字审核/图片素材/视频与检查面板出现时 260ms 淡入上移。
- 不是 SPA，目标页数据仍按页加载，外壳先到、内容后填，下一步可考虑骨架屏或同文档局部切换。
- 回归：浏览器子集 writer/storyboard/media/editing/api **7 passed**；资料库同窗口用例（pgvector 临时库）**1 passed**。
