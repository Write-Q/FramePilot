# 数据库复核与本地语义检索（2026-12-12）
用户希望评估两模块数据库设计，安全后接入嵌入模型。基线 edf6661，选用前期讨论的 Ollama + Qwen3-Embedding-0.6B，仅在独立数据库联调，不迁移视频库。
只读核对原库 0013_assistant，无 vector/资料表。VideoAgent 的 video_runtime_schema、inspection_schema 和 video_batch 覆盖项目归属、活动镜头唯一、幂等、批次事务和审核关联。隔离 PG17 上 test_video_batch、test_video_runtime、test_video_inspections 共 29 passed（使用视频替身），未验证 MySQL。DataAgent 0015 的版本只存单模型，换模型时旧资料会从结果消失，且资料表未注册 ORM 元数据。决定分开保存分块和各模型向量，保留引用 ID，补上缺失约束和重建机制。

阶段一：0016 按版本、序号和模型保存向量，迁移时读取原维度，支持原索引回退并防止丢弃多模型数据。app/data_schema.py 和 models.py 注册元数据，data_agent.py 新增受项目与最新版本约束的重建接口，检索前检查索引完整性。tests/test_data_agent.py、test_domain_schema.py、test_api.py 在独立库 19 passed（含 Edge），调整维度回填后另测迁移往返通过。下一步接入本机 Ollama，增加可调参数和页面入口。

阶段一已推送并核对 86d552e。阶段二随本记录归档。用户关心参数调整成本，已把 Top K 放到页面，.env.example 列出分块、批量、超时、名称、摘要与维度。模型参数量变更需更换权重；更换模型按原分块重建，调整分块保留旧版。依据 [Ollama embed](https://docs.ollama.com/api/embed) 和 [Qwen 模型卡](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) 实现本机分批调用、查询指令、禁止截断、摘要核对与异常处理。相关代码在 app/data_embedding.py、data_agent.py、main.py、static/data.html，独立启动入口 scripts/start_data.py，见 docs/postgresql.md。

验收：本机下载 639 MB 的 qwen3-embedding:0.6b，摘要前缀 ac6da0dfba84，Ollama 显示 GPU，批量实测两条各 1024 维。隔离 PG17，FRAMEPILOT_TEST_OLLAMA=1，test_data_embedding、test_data_agent、test_api、test_domain_schema、test_video_runtime、test_video_batch 和 test_video_inspections 共 57 passed，一条 Starlette 弃用告警。真实模型四问四份合成资料首位均命中，Edge 测界面使用哈希基线，异常协议通过模拟传输测试。未跑全量，未测 4B/8B 或真实业务语料，不作准确率推断。

临时测试容器已停。独立 framepilot-data-local 库和本机 8011 工作台已启动，原库未升级，未修改原 .env。试用库创建一个演示项目和三段合成资料，实测“怎样表现孤独感？”首位为站台构图，原文回查一致，页面 HTTP 200。单用户项目归属仍由 API 校验，尚无跨库权限同步；向量精确扫描尚无规模压测。下一步用标注语料评测，比较 BM25、向量和融合。未合并 main。
