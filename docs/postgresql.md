# PostgreSQL 迁移说明

## 选型与边界

业务数据使用 PostgreSQL + SQLAlchemy；Alembic 管理业务表版本。LangGraph 使用官方 PostgresSaver，检查点表由 `setup()` 管理。两套表同库但职责分开。默认镜像仍为普通 PostgreSQL 17。DataAgent 检索需要 pgvector。

原稿、当前稿、暂停编号和历史问题仍保留在 JSONB 快照中，维持现有 API。项目标识、版本号、额度、时间和账本关联独立建列，并有主键、外键、检查约束和查询索引。此迁移没有把人物/场景拆成实体库。

## 独立知识库迁移 0018

先备份目标库。使用整合工作台时，`python -m scripts.start_data` 会将其独立数据库升级到最新版本。使用自行配置的 PostgreSQL 时，确认 `DATABASE_URL` 后执行 `python -m scripts.init_db`，再重启对应服务。两个启动方式可能指向不同数据库。

`0018_data_libraries` 新增独立库目录及文档归属。每个版本必须且只能属于一个项目或一个独立库。既有项目资料保留原归属，无需复制正文或重建向量。存在独立知识库时拒绝降级到 0017，以免丢失资料。独立库面向同一本机单用户实例内的所有项目，不提供多用户权限隔离，请勿向公网开放。

## 关键入口

- `app/database.py`：读取 DATABASE_URL，校验 PostgreSQL 协议，转换 psycopg 连接参数。
- `app/models.py`：SQLAlchemy 表定义，便于理解数据结构。
- `app/storage.py`：短事务与连接池；配额预占用 `SELECT ... FOR UPDATE` 串行化同一项目的检查和写入。
- `migrations/versions/0001_postgres.py`：初始业务表迁移。
- `scripts/init_db.py`：执行 Alembic upgrade head 和 PostgresSaver.setup；应用本身不隐式建表。
- `scripts/migrate_sqlite.py`：停服导入旧库，原文件保留。

## 导入与回退

1. 停止所有旧/新应用写入，确认没有 running 项目。不要仅复制 `.sqlite3` 主文件而漏掉 WAL。
2. 准备空 PostgreSQL 库，配置 DATABASE_URL，运行 `python -m scripts.init_db`。
3. 安装 requirements-migration.txt，执行 `python -m scripts.migrate_sqlite --source data --confirm-stopped`。
4. 工具在源目录 `backups/<时间_编号>/` 生成两个完整 SQLite 备份。
5. 业务记录、历史版本、调用记录、全部图检查点与待处理写入在同一 PostgreSQL 事务内导入。
6. 保留项目/检查点/暂停编号与调用累计数；核对检查点内容后提交。目标非空时拒绝重复导入。
7. 启动新版，核对旧项目的当前状态、版本和暂停信息；不要为验证而擅自确认或修订用户故事。

导入前失败可以继续使用旧程序和原 SQLite 库。新 PostgreSQL 已产生写入后，不能直接切回旧库而不丢失后续变化；当前没有反向迁移工具。不要把 Alembic downgrade 当成数据回退，它会删除业务表。

## 部署范围

Docker Compose 是本机学习配置，数据库只监听回环地址。部署到其他环境需单独设计账号权限、TLS、备份和认证。连接密码放在未提交的 .env，连接池不等于多用户功能。现有 operation_lock 是进程内锁，仍保持单进程运行。

## 验收

真实 PostgreSQL 用例覆盖并发调用预算、重启恢复、协作选择/修改/澄清、自由循环、流式接口、导出/差异及旧 SQLite 暂停迁移。模型全部使用替身，未向 DeepSeek 发送旧故事。每个测试创建独立随机数据库；没有测试配置时跳过集成用例，不能将跳过解释为通过。

## Codex 中启动 Docker 的本机约定

本机 Docker Desktop 4.89.0 从 Codex 直接启动曾因 AppData 下 `sailor-ingest.sock` 重命名返回 Windows 1920 而崩溃。2026-10-20保持版本和文件不变，改从 Explorer 启动后引擎、数据库容器恢复；见[排障证据](devlog/2026-10-20-docker-startup-01a151.md)及[对应上游问题](https://github.com/openai/codex/issues/52698)。这是启动方式的规避，不代表上游缺陷永久修复。

后续先用 `docker version` 检查服务；需要启动时使用开始菜单，或由 Codex 调用以下桌面入口，避免直接派生 Docker 可执行进程：

```powershell
Start-Process -FilePath "$env:WINDIR\explorer.exe" -ArgumentList '"C:\Users\blank\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe"' -WindowStyle Hidden
```

再检查 `docker version` 和 `docker ps`。若仍失败，先核对日志，不循环重启、删除 runtime/socket 或重置数据。

## DataAgent 独立试用

先启动 Docker Desktop 和 Ollama。在项目根目录运行下列命令，已下载并核对模型时跳过第一行。

```powershell
ollama pull qwen3-embedding:0.6b
.\.venv\Scripts\python.exe -m scripts.start_data
```

独立启动器使用 Compose 项目 framepilot-data-local、独立数据卷和随机回环端口，运行数据库迁移后启动 [试用工作台](http://127.0.0.1:8011)。首次运行在已忽略的 `.runtime/data-local.password` 生成独立库密码，请和数据卷一起妥善保留。启动器只在当前进程设置连接地址，原工作台仍使用原库，项目不会自动共享。使用 Ctrl+C 停止前台应用，`docker compose -p framepilot-data-local stop db` 停止独立库。

展开「创作输入与项目切换」，用原稿直接制作创建试用项目。点击项目编号下的「项目资料」，粘贴或选择 UTF-8 TXT、Markdown，保存后输入问题，点击「查看原文」。同名更新只检索最新版，旧引用仍可按项目、版本 UUID 和片段序号回查。

迁移 0015 在服务器提供 vector 时尝试创建扩展，需要相应权限。普通 PG 仍可存入资料，检索返回 503。若后续安装扩展包，请让库管理员在目标库执行 `CREATE EXTENSION IF NOT EXISTS vector;`，已运行的迁移不会重跑。变更已有业务库前先备份并验证恢复，不要直接替换运行中的数据库容器。

API 前缀为 `/api/projects/{project_id}/data`。GET /sources 查看最新版本，POST /sources 接收 title 和 body，POST /search 接收 query 和可选的 limit、mode，GET /versions/{version_id}/chunks/{ordinal} 返回原文与从零计数、左闭右开的字符区间。文本上限 5 万字符，默认按 480 字分块、重叠 64 字，跳过纯空白块。版本与分块同事务提交。向量以 real[] 保存，按模型标识过滤后转为 vector 做精确余弦计算，适合小规模验证。

### 模型与参数

默认通过本机 Ollama 的 [批量接口](https://docs.ollama.com/api/embed) 调用 [Qwen3-Embedding-0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B)。只对问题附加检索指令，正文按原文编码，禁止截断。服务不可用、摘要不符、向量异常时中止操作，无自动降级。模型只连接 127.0.0.1:11434，不走系统代理。相似度分数不表示事实可信度。

| 调整项 | 操作 | 已有资料 |
| --- | --- | --- |
| 最多返回片段数 | 页面填写 1～20，默认 5 | 下次查询生效 |
| 批量与超时 | .env 中 FRAMEPILOT_DATA_BATCH_SIZE 默认 8，FRAMEPILOT_DATA_TIMEOUT 默认每次读取 120 秒 | 重启应用即可 |
| 分块 | FRAMEPILOT_DATA_CHUNK_SIZE 默认 480，FRAMEPILOT_DATA_OVERLAP 默认 64，步长至少 32 | 重启后逐份点「重新分块并索引」，生成新版本，保留旧引用 |
| 模型版本 | 在 .env 设置 FRAMEPILOT_DATA_MODEL、FRAMEPILOT_DATA_DIGEST 和 FRAMEPILOT_DATA_DIMENSIONS，见 .env.example | 重启后逐份点「重建索引」，分块相同时复用版本和引用 |

0.6B 是模型规模。切换 Qwen3 的 4b 或 8b 标签需要先下载模型，用 `(Invoke-RestMethod http://127.0.0.1:11434/api/tags).models | Select-Object name,digest` 查看摘要，确认实际输出维度。维度配置用于校验输出，不会裁剪向量。只实测了 0.6b。需要复现离线基线时显式使用 FRAMEPILOT_DATA_MODEL=hash。

0016 从旧分块迁出向量，按版本、片段序号、模型标识保存。GET /settings 检查配置，GET /sources 的 indexed 表示当前模型索引是否齐全。POST /versions/{version_id}/reindex 只对本项目最新版生效。重建期间不持有项目行锁，提交前重新检查版本，失败不影响旧索引。存在未完成索引的资料时语义和混合检索返回 409，避免静默漏检。降级到 0015 遇到额外模型索引时会拒绝执行。

仅支持本机单用户，项目编号不具备身份认证能力。暂不支持 PDF 解析和资料删除。

### 比较三种检索方式

升级后用项目依赖文件安装 jieba 0.42.1 并重启服务。无需改表或重新导入资料。在「项目资料」中输入同一问题，切换模式后再次点击检索，按原文判断哪种方法找得更准。

| 页面模式 | POST /search 的 mode | 返回的 score |
| --- | --- | --- |
| 混合（页面默认） | hybrid | 两路各选前 20 个，按片段累加 1 / (60 + 名次)，再截取 limit |
| 语义（API 省略 mode 时默认） | semantic | 向量余弦相似度 |
| 关键词 | bm25 | BM25 分数，k1 为 1.2，b 为 0.75 |

分数不能跨模式比较。混合结果的 ranks 和 scores 给出各路名次与原始分，缺失表示该路未入选。关键词命中时用 matched_terms 返回分词结果中的匹配项。融合分相同时优先关键词名次。原文引用继续使用 version_id 和 ordinal。

关键词模式只查已导入的正文，不依赖 Ollama 或 vector 扩展。中文使用 jieba 搜索分词，英文、版本号和编号保留如 FP-429、1.5 等完整词项。内存只缓存最近一个项目的索引，按最新版本 ID 集合核验，切换项目或更新资料后首次查询会重建。适合小规模资料库，尚未做大库压测。

复验时将 TEST_DATABASE_URL 指向独立的 pgvector 测试服务器，启动 Ollama，设置 FRAMEPILOT_TEST_OLLAMA=1，执行 `python -m pytest -q -s tests/test_data_ranking.py`。每题标注一个相关片段，输出首位命中比例、Recall@3、MRR@3 和每题排名（0 表示前三名未命中）。

### DataAgent 首版问答与精排

在资料页使用「检索资料」只走检索；展开「向项目资料提问」并主动提交才调用远程 API。默认按资料回答；勾选自动决策时，先让独立路由模型判断是否需要查资料，自由创作会标记为未检索。两个用途均走现有 ChatPlanner 的 HTTPS Chat Completions JSON 接口，可在分镜页模型配置中分别保存，资料页按项目在当前浏览器记住选择。接口拒绝角色错用和过期配置，不回退到本地生成。

| 用途 | 默认模型 | 独立配置前缀 | 默认超时和输出上限 |
| --- | --- | --- | --- |
| data_route 只判断是否检索，只发送问题 | deepseek-chat | FRAMEPILOT_DATA_ROUTE_ | 30 秒、128 tokens |
| data_answer 使用问题和候选证据回答或自由创作 | deepseek-chat | FRAMEPILOT_DATA_ANSWER_ | 90 秒、1600 tokens |

两者默认使用项目的 DeepSeek API 和 DEEPSEEK_API_KEY，模型名、端点、密钥环境变量名和超时可分别配置。见 .env.example。编剧、分镜、审核与视频的原配置不变。每个实际请求预占一次项目账本额度（默认模式至多一次，自动模式至多两次），不自动重试。仅发送有权交给服务的内容。

POST /api/projects/{project_id}/data/ask 接收 query、mode、limit、rerank、auto、可选 route_profile 和 answer_profile（profile_id 与 version）。最多发送五个片段、每段前 600 字中至多八个句子。服务端把模型选中的编号映射为原句和固定版本引用；无证据、编号越界或新增未支持数字时拒答。校验无法保证每句推论都正确，仍须人工核对。回答状态为 answered、insufficient 或 creative。

可选精排使用 [BGE reranker base 的量化 ONNX 权重](https://huggingface.co/Xenova/bge-reranker-base/tree/280bcc27a84e0b898c251e06fddb25171bd9b101)，仅在本机 CPU 执行。安装 requirements-reranker.txt 后运行 `python -m scripts.setup_reranker`，权重存放于 .runtime，加载时校验摘要。勾选「BGE 精排」或传 rerank=true 对前 max(10, limit) 个片段二次排序，单对文本最多 512 tokens。未安装时关闭开关即可。设 FRAMEPILOT_TEST_RERANK=1 并准备测试库，运行 `python -m pytest -q -s tests/test_data_eval.py` 可复现 24 题对照，不调用问答 API。
