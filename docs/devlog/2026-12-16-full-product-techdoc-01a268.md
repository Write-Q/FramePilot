# 完整产品技术文档正文：按新提示词重写

2026-12-16　｜　证据快照 `0d5de25ef486068e324758ad3c3b4db85e73ccc8`　｜　短标识 01a268

## 需求与决策

用户说明“附件不用换”，把上一条关于概念宣传片的提示词替换为完整技术文档正文的新要求：以固定提交的 README、模块文档和源码为现版依据，覆盖完整产品设计，逐项区分现版已实现、已接入待实测和完整版规划，写入附件 A 区的完整产品范围，并在文末按 A 区逐项自检、集中列「待核实事项」。

本轮不改之前的 26 页 PDF/DOCX、概念片或应用代码，只新增完整产品技术文档正文。正文不写答辩提纲、演示话术、问答流程或个人贡献；文中的“独立知识库问答”是模块功能，不是答辩问答。

## 实际改动

- 新增 `docs/frameow-complete-technical-design.md`，约 4.2 万字符、21 章、13 个 Markdown 表格。
- 正文以一条从立项/选库、检索与依据、编剧、文字分镜、共用资产、首帧、视频、审核、选片、时间线、导出验收到归档反馈的链路贯穿；每个模块给出职责、输入输出、依赖、人工确认点和失败处理，并在 §14 汇总端到端交接表。
- 完整版重点单列：多库、偏好卡、行业包、项目级共用资产工作台、AI 风格粗剪、经验反馈与归档；另覆盖独立知识库问答、制作助手、互动故事及高风险边界。
- 对关键现版结论使用 `path::函数名` 或文档路径定位，例如 `app/workflow.py::build_graph/decide/review/human`、`app/data_pins.py::resolve`、`app/production/generation.py::StoryboardGenerator.generate`、`app/production/editing_service.py::EditingService`、`app/assistant_service.py::AssistantService`。
- 重点写明 LangGraph 多层循环：`ask` 的结构/引文最多一次纠正、`pending_generation` 候选保护、问题 ID 与 `stagnant_rounds`、`decide` 的固定优先级、`review→decide→revise→accept_revision→review` 和 `human` 的 confirm/revise/clarify 与版本校验。
- 显式区分**现版手动勾选 `data_refs` + 独立文字分镜审核**与**完整版生成前自动检索、生成后按需补查**；后者标为完整版规划，未写成已有接口。
- `§20 待核实事项` 集中列出材料范围、环境/迁移口径、历史报告旧描述（566 与暂缓表述）、制作助手验收缺口、多库/偏好/资产/AI 粗剪/经验反馈的契约缺口、真实供应商/长片弱网及跨库团队边界。

## 验证

- 重新核对附件 B/C/D 的 README、data-video、writer、workflow、storyboard、shot-media、video-inspection、postproduction、story-game、architecture 与设计草案；关键现版事实均有文档/源码路径。
- 引用的源码路径与 `path::class/function` 符号逐一检查存在：31 个带函数定位的引用、36 个普通仓库路径无缺失；Markdown 13 个表格逐行列数一致。
- 全文没有“耳机/潮汐之间/降噪/续航/答辩/个人贡献”等词。文章仅将 `docs/architecture.md` 的 MySQL 目标、`docs/superpowers/specs/2026-09-25-database-domain-design-draft.md` 的资产/章节草案写为规划或待评审，没有说它们已实现。
- 本轮为文档任务，未改应用、数据库或测试，未重新运行全量回归、未调用外部模型或供应商。文中完整版阶段为实施建议，不带日期承诺。

## 文件与下一步

新正文：`docs/frameow-complete-technical-design.md`。待作者审阅措辞、补足第 20 节列出的决策/材料后，可按需排版为新的 DOCX/PDF 或替换某一版提交文档；本轮没有覆盖先前课程提交包。
