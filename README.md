![Frameow · 帧知喵见](docs/showcase/frameow.svg)

<h1 align="center">帧知喵见 · Frameow</h1>
<p align="center"><strong>让每一帧创作，都有据可循。</strong></p>
<p align="center">查回一句原文，把它带进分镜，再并排挑出最合适的镜头。</p>
<p align="center"><a href="#快速上手">快速上手</a>　·　<a href="docs/data-video-v1.md">创作指南</a>　·　<a href="docs/architecture.md">架构</a>　·　<a href="docs/frameow-complete-technical-design.md">完整产品技术文档</a>　·　<a href="CHANGELOG.md">更新日志</a>　·　<a href="README_EN.md">English</a>　·　<a href="LICENSE">AGPL-3.0-only</a></p>

---

帧喵是一个本机单用户 AI 视频创作工作台。**DataAgent** 负责资料检索、问答和原文定位，**VideoAgent** 把确认过的剧本与资料带进分镜、视频任务和剪辑。仓库与产品名称统一为 Frameow。

## 跟着一个镜头走

**01　查到依据**　剧本只写了“递出钥匙”。钥匙是什么材质？用关键词与向量混合检索找到道具说明，回看原文，再决定是否将它加入创作依据。

**02　排好分镜**　在关系视图中对照剧本原句、生成时的资料快照和前后镜头。资料快照记录本次生成的输入，具体镜头仍需人工核对。

![创作板关系视图](docs/qa/frameow-ui-phase1/final/31-relations-1440.png)

<p align="center"><a href="docs/storyboard-workbench.md">分镜工作台</a>　·　<a href="docs/qa/frameow-ui-phase1/final/33-relations-390-first.png">手机端预览</a>　·　<a href="docs/postproduction.md">剪辑与导出</a></p>

**03　选定画面**　同时播放两条候选，短片停在末帧，声音只听一路。点选后重新核对服务端记录，进入剪辑继续调整节奏。

| [项目资料库](docs/data-video-v1.md) | [同步审片](docs/video-inspection.md) |
| --- | --- |
| ![混合检索与原文定位](docs/qa/frameow-ui-phase1/final/20-data-import-1440.png) | ![两路测试片同步播放](docs/qa/frameow-ui-phase1/final/50-sync-review.png) |

<sub>截图来自工作台验收。审片画面使用测试片，展示的是播放与选用流程。外部模型的生成质量需另行验证。</sub>

图片加载困难时，可查看[带操作说明的验收记录](docs/qa/frameow-ui-phase1/report.md)，或下载仓库后在 [final 目录](docs/qa/frameow-ui-phase1/final/) 打开原图。

## 快速上手

当前提供源码。准备 Git、Python 3.12 和已启动的 Docker Desktop。在 PowerShell 中获取项目并启动独立的 PostgreSQL + pgvector 环境。已有仓库可从第三行开始。

```powershell
git clone https://github.com/Write-Q/Frameow.git
cd Frameow
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-lock.txt
.\.venv\Scripts\python.exe -m scripts.start_data
```

打开 [项目首页](http://127.0.0.1:8011/home)。首次使用前请按[配置说明](docs/postgresql.md)准备嵌入模型及所需的服务凭据。图像、视频和导出任务需要[独立启动对应队列](docs/data-video-v1.md)。调用外部服务可能发送项目资料并产生费用。

> 当前没有多用户认证，请仅在本机使用。请勿公开密钥、项目数据或数据库端口。

## 开发与授权

[贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [引用项目](CITATION.cff) · [依赖清单](docs/dependency-licenses.md) · [测试记录](docs/qa/frameow-ui-phase1/report.md)

项目原创软件代码采用 [GNU AGPL 第 3 版](LICENSE)（仅此版本）。[授权范围和第三方声明](NOTICE)与[品牌使用说明](TRADEMARK.md)分别列出。发布修改版或通过网络提供修改版服务时，请核对许可证中的对应源码提供义务。

<details>
<summary><strong>展开完整手册 · 工作台、传统启动方式、数据迁移与测试</strong></summary>

## 帧喵 Frameow 界面（2026-12 升级）

工作台采用「帧知喵见 / 帧喵 / Frameow」品牌与六套外观主题：项目首页 `/home`（本机最近打开）、剧本 `/`、创作板 `/storyboard`、资料库 `/static/data.html?project=…`、剪辑 `/editing`、互动故事 `/play`，以及模型设置 `/settings` 与项目任务 `/tasks?project=…`。顶栏提供项目切换、阶段导航、指令面板（Ctrl / ⌘ K）、主题和设置入口；首次冷启动播放可跳过的品牌开屏，深链接、刷新与减少动态效果直接进入。主题选择保存在本机 `framepilot:frameow:theme`。

2026-12-15 新增：创作板可切换「关系视图 / 参数编辑」，关系视图只读呈现剧本原句、生成时参考资料、已有视觉参考与前后镜头（390/320 紧凑首屏 + 底部抽屉，预览与返回编辑/去审查首屏可见）；`/home` 只列本机确认过的最近记录，项目可读与方案可用分开确认（方案 403/失效去 board 并提示重选，超时/5xx 可重试或仅打开项目，不清本机历史），并显示已校验方案名；视频面板提供同镜头两条当前版本成功视频的同步审片（较长片为时钟、短片持末帧、单路有声、就绪条不遮画面、移动端控制条吸顶）。采用请求的核对独立于弹窗生命周期：关窗/切镜后仍按项目+方案+版本+镜头核对并刷新，重读失败标为待核对、禁用重复采用并提供只读「刷新核对」。同步审片弹窗与下方常规视频列表共用同一个选用入口和待确认状态：核对期间该镜头的所有「选用」按钮禁用并提示只读刷新，其他镜头保持独立可用；从列表发起选用时弹窗同样只读/禁用，重读失败不重发 POST。整板视频回读按镜头与递增序号合并，常规刷新与采用回读共享防过期策略：旧快照不覆盖更新过的镜头、不解除无关镜头待核对、不误报成功，但忽略旧回读时仍按最新有效状态完成原采用核对。入口与操作均不新增写接口，仍保留原编辑/确认/审查/保存/选用路径。

设计与文案依据见 [`docs/design/2026-12-13-frameow-ui-kit-01a268`](docs/design/2026-12-13-frameow-ui-kit-01a268/README.md)，实施边界与暂缓项见[实施说明](docs/design/2026-12-13-frameow-implementation-01a268.md)。界面资产（Logo、图标、开屏视频、探头猫）位于 `app/static/brand/`，共享主题与外壳位于 `app/static/frameow/`。仍暂缓：全局项目目录与权限、创作板自由连线/平移缩放、移动端完整时间线编辑（缺少服务端数据模型或接口，保留原入口）；同步审片未做长视频与弱网实测，静音提示为浏览器端最佳努力判断。

## DataAgent 与 VideoAgent 整合首版

本机运行 `python -m scripts.start_data`，打开 [整合工作台](http://127.0.0.1:8011)。它使用独立的 PostgreSQL + pgvector 数据卷，不切换原有业务库。首次配置、模型角色和独立队列启动见[整合使用说明](docs/data-video-v1.md)。

剧本页可在「知识库与偏好卡」中选用独立知识库，填写检索重点、拍摄倾向和审核关注点。点原有创作按钮即可从构思阶段使用资料。历史参考保留当时的原文和版本。已有数据库需先[升级到 0018](docs/postgresql.md)，详见[编剧使用说明](docs/writer-module.md)。

载入项目后点击「资料」，检索原文或向远程问答服务提问，将核对过的片段加入创作依据。分镜可沿用编剧选库和偏好、仅检索本项目，或只用手选原文。运行记录保存当次参考片段，文字审核可复用生成时的快照。确认分镜后进入原有图片、视频、审核与剪辑流程。

## 视频制作

第二版新增[分镜工作台](docs/storyboard-workbench.md)：已确认剧本 → 通用文本 API 生成文字分镜 → 逐镜编辑 → 版本保存与人工确认。支持独立文字审核、型号与思考等级选择、专业规则提醒、生成追溯和重复请求保护。现有[静态帧制作、视频任务、播放与选用](docs/shot-media.md)，图片与视频需各自启动独立worker，使用方式见[火山接入说明](docs/volcengine-ark.md)。真实媒体效果未验证；[文字模型评测](docs/qa/storyboard-real-20261020-01a151/report.md)与[审核控制组](docs/qa/review-controls-20261022-01a151/report.md)单独记录。现有编剧模型配置保持原样。

视频审核提供[技术报告、真实帧证据及人工时间段记录](docs/video-inspection.md)。工作台可手动提交方舟单镜内容和跨镜连续性审核，结论可定位到原视频。方舟真实审核效果待验收，选片及成片验收由用户确认。

新增[本地后期成片第一版](docs/postproduction.md)：时间线版本、裁切排序、WAV音轨、字幕和独立FFmpeg导出队列。支持独立本地视频上传、明确加入时间线和成片验收，需单独启动本地导出worker。业务库已升级0012，具体边界及证据见[接入前验收说明](docs/pre-model-readiness.md)。

研发参考统一从[AIGC 视频资料库](docs/knowledge/aigc-video/README.md)进入：按制作领域、开发问题和来源编号定位专业知识、官方接口、参考实现与评测案例，减少重复广域搜索。

编剧与文字游戏的整合范围、验证结果和未完成事项见 [整合版收尾说明](docs/writer-game-release.md)。

## 首次安装与启动

需要 Python 3.12、Docker Desktop（或自行准备 PostgreSQL）。在项目目录运行：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-lock.txt
Copy-Item .env.example .env
```

编辑 `.env`：设置随机 `POSTGRES_PASSWORD` 并同步更新 `DATABASE_URL`；填写 `DEEPSEEK_API_KEY`，也可继续使用系统环境变量。已有 `.env` 时不要用模板覆盖。

```powershell
docker compose up -d --wait db
.\.venv\Scripts\python.exe -m scripts.init_db
.\start.ps1
```

工作台：http://127.0.0.1:8000/ ；离线 Swagger：http://127.0.0.1:8000/docs 。
后续使用时确保数据库容器运行，再执行 `start.ps1`。表结构升级显式运行 `scripts.init_db`，应用启动不自动建表。
数据库端口只绑定本机 `127.0.0.1:5433`，数据保存在 Docker 命名卷。`docker compose down` 不删除卷；不要对有数据的实例使用 `down -v`。

当前仍只支持单个应用进程，不使用多个 workers；换数据库没有同时完成多用户并发改造。

## 当前功能

- 互动故事：`/play` 提供三种背景开局、主角行动、轻量随机判定、死亡规则、存档和回溯分支；可配置参考图生图网关，详见 [互动故事说明](docs/story-game.md)。真实生图质量需配置后验证。

- 协作模式：完整故事直接审核；标题/片段先提取、提出候选方向，用户选择后写稿。
- 自由编剧：构思 → 编写 → 审核 → 有限自动修订，需要用户或达到限制时暂停。
- 原稿直接制作：零模型调用保留原稿并导出交接文件，尚未接视频平台。
- 审核问题关联十维卡片；可采用建议、用用户方案替换或解释为何保留。
- 仅澄清只复审，不改正文；确认时接受现状与采用修改建议是不同操作。
- 查看历史版本、正文差异、决策记录，导出 Markdown；失败时手动重试失败节点。
- SSE 展示阶段和未校验的生成预览；最后通过结构与引用检查才保存正式结果。

每个项目最多 3 次正文修订、10 次模型请求；失败请求及澄清也占额度。停止或重启不会清零。
真实模型质量仍需标注评测；引用存在不等于模型判断正确。详见 [编剧模块说明](docs/writer-module.md)。

## 数据存储

业务表使用 SQLAlchemy，表结构通过 Alembic 管理：

| 表 | 职责 |
| --- | --- |
| fp_projects | 当前状态与暂停信息 JSONB、额度、创建时间 |
| fp_versions | 不可覆盖的正文版本和十维卡片 |
| fp_calls | 持久化模型调用账本与 token 用量 |
| checkpoints / checkpoint_blobs / checkpoint_writes | LangGraph 执行检查点，由 PostgresSaver 管理 |

业务和检查点使用同一个 PostgreSQL 数据库中的独立表与连接池。预占调用额度时锁住项目行，事务提交后才发模型请求。
正常暂停支持重启恢复；进程在执行中突然退出仍不具备可靠后台队列的自动恢复能力。

## 从旧 SQLite 迁移

先停止旧应用并确认没有执行中的项目。准备**空的 PostgreSQL 目标库**，设置 `DATABASE_URL` 并初始化，然后执行：

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-migration.txt
.\.venv\Scripts\python.exe -m scripts.init_db
.\.venv\Scripts\python.exe -m scripts.migrate_sqlite --source data --confirm-stopped
```

工具用 SQLite backup API 创建含 WAL 的一致性备份，再在一个 PostgreSQL 事务中导入项目、版本、账本和全部检查点，核验后提交。拒绝覆盖非空库；失败整体回滚，原文件不删除。双库备份要求先停服。
迁移后 `FRAMEPILOT_DATA_DIR` 不再作为运行配置；`data/` 仅保留旧数据和备份。详见 [数据库迁移说明](docs/postgresql.md)。

## 测试与阅读

完整测试需要真实 PostgreSQL、可创建临时数据库的测试账号，以及迁移测试依赖：

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-migration.txt
# 本地学习环境可复用 DATABASE_URL 的服务器，但测试会创建独立随机库。
.\.venv\Scripts\python.exe -m scripts.test_local
```

`scripts.test_local` 使用 `TEST_DATABASE_URL`，未配置时显式选用本机配置；拒绝非本机自动回退。
每个数据库用例独立创建 `fp_test_<随机编号>`，结束只删除自己创建的库。模型使用替身，不产生 API 费用。
直接运行 pytest 而未配置 `TEST_DATABASE_URL` 时数据库测试会跳过，不代表数据库迁移验收通过。

可选的真实浏览器回归使用独立测试数据库和模型替身，覆盖意见隔离、刷新/重新载入、提交后草稿失效、桌面及手机操作提示。需要 Node.js、Playwright 和 Chromium；未安装时会明确跳过这一项。可将测试依赖装在忽略目录中：

```powershell
npm install --prefix .runtime/browser-tests playwright
node .runtime/browser-tests/node_modules/playwright/cli.js install chromium
$env:NODE_PATH = (Resolve-Path .runtime/browser-tests/node_modules).Path
.\.venv\Scripts\python.exe -m scripts.test_local
```

如需使用已有 Chromium，可设置 `FRAMEPILOT_CHROME` 为可执行文件路径；`FRAMEPILOT_UI_ARTIFACTS` 可指定浏览器截图输出目录。

界面新增的独立浏览器用例（均用临时数据库、模型替身与本地 Edge/Chromium，不产生模型费用）：`tests/test_frameow_recent.py`（项目下拉 board 与最近记录）、`tests/test_frameow_home.py`（本机首页）、`tests/test_storyboard_relations.py`（关系视图与移动抽屉）、`tests/test_video_sync_browser.py`（1s/2s 真实 H.264/AAC 测试片的同步审片、冲突/未知核对与清理）、`tests/test_video_parallel_browser.py`（两镜各两候选的并发选用、回读乱序、重开弹窗/剪辑按 run.id 与只读恢复）。
浏览器用例默认把截图写到 `.runtime/frameow-evidence`（pytest 包装写临时目录），不会改动归档；需要更新 `docs/qa/frameow-ui-phase1/final` 时显式设置 `FRAMEPILOT_EVIDENCE_DIR`。

阅读顺序：`domain.py → workflow.py → service.py → models.py/storage.py → provider.py → main.py`。
字段与关键函数已补充中文注释。当前按本页和[迁移说明](docs/postgresql.md)使用 PostgreSQL 单库。已确定的[双数据库架构](docs/architecture.md)由 MySQL 承载 VideoAgent，PostgreSQL 承载 DataAgent，按阶段实施。

可选的 `scripts/smoke_deepseek.py` 会真实调用 DeepSeek，使用独立 `SMOKE_DATABASE_URL`，最多两次请求；不是质量评测。本轮迁移没有执行该付费脚本。
`.env`、`data/`、`.runtime/` 不进入 Git；连接密码和故事数据不要提交到仓库。

</details>
