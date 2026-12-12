# PostgreSQL 迁移说明

## 选型与边界

业务数据使用 PostgreSQL + SQLAlchemy；Alembic 管理业务表版本。LangGraph 使用官方 PostgresSaver，检查点表由 `setup()` 管理。两套表同库但职责分开。默认镜像仍为普通 PostgreSQL 17。DataAgent 检索需要 pgvector。

原稿、当前稿、暂停编号和历史问题仍保留在 JSONB 快照中，维持现有 API。项目标识、版本号、额度、时间和账本关联独立建列，并有主键、外键、检查约束和查询索引。此迁移没有把人物/场景拆成实体库。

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

在新的 PowerShell 窗口中运行下列命令。使用未占用的端口、全新的 Compose 项目名和独立数据卷。原工作台仍指向原数据库，两个库不会自动共享项目。先确认项目名未被使用，保留当前窗口中的密码以便后续连接。

```powershell
$env:FRAMEPILOT_POSTGRES_IMAGE='pgvector/pgvector:pg17'
$env:POSTGRES_PORT='55469'
$env:POSTGRES_PASSWORD=[guid]::NewGuid().ToString('N')
docker compose -p framepilot-data-demo up -d --wait db
$env:DATABASE_URL="postgresql://framepilot:$($env:POSTGRES_PASSWORD)@127.0.0.1:55469/framepilot"
.\.venv\Scripts\python.exe -m scripts.init_db
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8011
```

打开 http://127.0.0.1:8011 ，展开「创作输入与项目切换」，用原稿直接制作创建试用项目。点击项目编号下的「项目资料」，粘贴或选择 UTF-8 TXT、Markdown，保存后输入原文关键词，点击「查看原文」。同名更新只检索最新版，旧引用仍可按项目、版本 UUID 和片段序号回查。停止服务后可用同一窗口执行 `docker compose -p framepilot-data-demo stop db`。重复启动已有试用库时需复用初始密码。

迁移 0015 在服务器提供 vector 时尝试创建扩展，需要相应权限。普通 PG 仍可存入资料，检索返回 503。若后续安装扩展包，请让库管理员在目标库执行 `CREATE EXTENSION IF NOT EXISTS vector;`，已运行的迁移不会重跑。变更已有业务库前先备份并验证恢复，不要直接替换运行中的数据库容器。

API 前缀为 `/api/projects/{project_id}/data`。GET /sources 查看最新版本，POST /sources 接收 title 和 body，POST /search 接收 query 和可选 limit，GET /versions/{version_id}/chunks/{ordinal} 返回原文与从零计数、左闭右开的字符区间。文本上限 5 万字符，按 480 字分块、重叠 64 字，跳过纯空白块。版本与分块同事务提交。向量以 real[] 保存，按模型标识过滤后转为 vector 做精确余弦计算，适合小规模验证。

默认用本地单字与双字哈希，可能因碰撞误匹配，分数不表示事实可信度。替换 make_router 的模型需提供唯一 name（含版本）、dimensions 和 encode，变更后重新导入资料。仅支持本机单用户，项目编号不具备身份认证能力。未接入 PDF、问答、资料删除和视频生成。
