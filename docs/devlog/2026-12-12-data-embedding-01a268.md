# 数据库复核与本地语义检索（2026-12-12）
用户希望评估两模块数据库设计，安全后接入嵌入模型。基线 edf6661，选用前期讨论的 Ollama + Qwen3-Embedding-0.6B，仅在独立数据库联调，不迁移视频库。
只读核对原库 0013_assistant，无 vector/资料表。VideoAgent 的 video_runtime_schema、inspection_schema 和 video_batch 覆盖项目归属、活动镜头唯一、幂等、批次事务和审核关联。隔离 PG17 上 test_video_batch、test_video_runtime、test_video_inspections 共 29 passed（使用视频替身），未验证 MySQL。DataAgent 0015 的版本只存单模型，换模型时旧资料会从结果消失，且资料表未注册 ORM 元数据。决定分开保存分块和各模型向量，保留引用 ID，补上缺失约束和重建机制。

阶段一：0016 按版本、序号和模型保存向量，迁移时读取原维度，支持原索引回退并防止丢弃多模型数据。app/data_schema.py 和 models.py 注册元数据，data_agent.py 新增受项目与最新版本约束的重建接口，检索前检查索引完整性。tests/test_data_agent.py、test_domain_schema.py、test_api.py 在独立库 19 passed（含 Edge），调整维度回填后另测迁移往返通过。下一步接入本机 Ollama，增加可调参数和页面入口。
