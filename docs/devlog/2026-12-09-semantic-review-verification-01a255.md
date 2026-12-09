# 视频语义审核验收接续

- 用户要求继续推进。上一轮功能已推送至 `e06d04e`。全量测试会话在工具环境切换后无法取回结果，本轮重跑并将日志保存到忽略目录 `.runtime`。
- 在无头 Edge、FastAPI、临时 PostgreSQL 和实际本地 MP4 环境补测，审核 worker 使用替身视觉模型。`tests/test_semantic_video_review_browser.py` 通过 1 项，覆盖提交、刷新异步结果、跳转至视频的 0.300 秒、单独保存人工审核结论，以及报告生成后仍待人工选用。
- 首次全量回归通过 535 项、失败 1 项。既有播放测试通过通用样式定位人工结论，新审核面板引入了同样式的候选选择框。将定位限制在当前视频的人工检查区后，新旧视频流程的定向回归通过 3 项。
- 最终将 57 个 pytest 测试文件分四组复跑，分别通过 167、182、51、137 项，共 537 项通过。浏览器使用无头 Edge，各组使用随机临时库。每组均记录同一 Starlette 弃用提示。最终日志保存在 `.runtime/semantic-review-final-20261209-*.log`。
- 本机未配置方舟 API 密钥与审核模型 ID。本次使用替身验收，真实供应商账户、实际费用和视觉准确性仍待确认。后续使用同组三镜案例比对正常交接、动作漏拍、道具换手、合理换角度和遮挡，记录误报、漏报、时间定位和用量，再依据差错决定是否对疑点补抽帧。见[实施计划](../superpowers/plans/2026-12-08-semantic-video-review-01a255.md)。
- 接续时五小时共享额度约余 99%，周窗口约余 24%。
- 随本次验收提交到 `codex/database-foundation`。操作说明见[视频审核](../video-inspection.md)，浏览器场景见 `tests/storyboard-semantic-review-integration.cjs`，已有播放测试修正在 `tests/video-real-playback.cjs`。
