# 分镜、Seedance 提示词与视频审核整合方案

2026-12-08。开发提案。以一条三镜头短片串起文字分镜、Seedream 首帧、Seedance 视频和人工验收。只有当一条外部规则能解决当前流程中的具体问题，并能写出验收样例时，才纳入运行时。

## 当前起点

- 文字分镜已使用 K001–K003 规划、连续性与分帧规则。独立文字审核已有带出处的报告。`visual_style` 是可选文本，已经传入分镜、默认静态帧提示词和视频输入。 [分镜规则](../storyboard-skill-refinement.md) · [规划器](../../app/production/planning.py) · [静态帧组装](../../app/production/frame_prompt.py) · [视频输入](../../app/production/video_input.py)
- 方舟适配器支持 Seedream 单张文生图和 Seedance 单首帧视频。图片选用、请求快照、独立任务与恢复沿用现有流程。真实账号出片与一致性效果待验收。 [火山方舟接入范围](../volcengine-ark.md)
- 视频已有技术检查、实际抽帧、时间戳定位、人工问题记录与版本追溯。第 2 层单镜内容、第 3 层跨镜连续性仍需人看。第 4 层在剪辑导出后人工验收成片。 [视频审核](../video-inspection.md) · [后期成片](../postproduction.md)

## 取舍与来源

| 开发问题 | 本方案采用的做法 | 原始参考 |
| --- | --- | --- |
| 风格名太宽泛，资产细节容易被覆盖 | 项目风格只约定媒介、色彩、主光与材质。人物服装、道具归属和场景结构沿用已确认内容。首批试两种预设，用同一个场景比较。 | [Toonflow 画风规则](https://github.com/HBAI-Ltd/Toonflow-app/blob/d2e94aca7b59659ff6b4ca15f03cf134ec7f0e1d/packages/skills/v118workflow/references/knowledge/visualStyles.md) · [Toonflow 资产设计](https://github.com/HBAI-Ltd/Toonflow-app/blob/d2e94aca7b59659ff6b4ca15f03cf134ec7f0e1d/packages/skills/v118workflow/references/knowledge/assetDesign.md#L153) · [Storyboard Scavenger 场景建立帧](https://github.com/ouxxyy/storyboard-scavenger/blob/96b871904d4a1217375de89653706e67bac4c807/SKILL.md#L169) |
| 首帧提前做完动作，视频只写气氛 | 静态帧写一个瞬间。视频写动作顺序、镜头和可见的落幅。明确当前适配器传进去了哪一张已选首帧。 | [Toonflow 静态帧模板](https://github.com/HBAI-Ltd/Toonflow-app/blob/d2e94aca7b59659ff6b4ca15f03cf134ec7f0e1d/packages/skills/v118workflow/references/knowledge/imagePromptCraft.md) · [Jellyfish 分帧代码](https://github.com/Forget-C/Jellyfish/blob/a9678194ddf2d9be3ccbe78d4287d87d5089e123/backend/app/chains/agents/shot_frame_prompt_agents.py#L105) · [Standed 单段与修复模板](https://github.com/Standed/Seedance2.5/blob/06e32c4c80ee9b33480fdbd31f2d80e4922871b2/references/prompt-patterns.md) · [方舟 Seedance 2.5 提示词指南](https://console.volcengine.com/ark/region:cn-beijing/docs/seedance-2-5-prompt-guide) · [方舟 sd2-pe 与 sd25-pe](https://console.volcengine.com/ark/region:cn-beijing/docs/ark-document-skills) |
| 相邻镜头的道具、服装或朝向漂移 | 复用分镜起止状态生成一段短交接说明。真实视频证据分别保存，待审核阶段核对实际变化。 | [Seedance Studio 状态胶囊模板](https://github.com/MrYHM/seedance-studio/blob/e313dd663a5c9221f07919fed8e935ecf8322370/templates/%E7%8A%B6%E6%80%81%E8%83%B6%E5%9B%8A%E6%A8%A1%E6%9D%BF.md) · [Jellyfish 视频 Prompt 组装](https://github.com/Forget-C/Jellyfish/blob/a9678194ddf2d9be3ccbe78d4287d87d5089e123/backend/app/services/studio/shot_video_prompt_pack.py#L337-L382) |
| 审核描述太空泛，问题无法回到具体镜头 | 按镜头给出观察结果、时间和证据，只建议必要的修复范围。案例库挑与动作和道具交接相关的少量样例用于对照。 | [LearnPrompt 视频审核量表](https://github.com/LearnPrompt/awesome-seedance/blob/3f76192d1f74a3e2c7462e3acd7fc7e3de5f0d40/agents/skills/seedance-production-workflow/references/qa-rubric.md) · [Prompt 案例索引](https://github.com/LearnPrompt/awesome-seedance/blob/3f76192d1f74a3e2c7462e3acd7fc7e3de5f0d40/docs/gallery.md) · [T2V-CompBench 评测样例](https://github.com/KaiyueSun98/T2V-CompBench/blob/V2/README.md#-t2v-compbench-prompt-suite) · [Gemini 视频时间戳与采样](https://docs.cloud.google.com/gemini/platform/models/capabilities/video-understanding) |
| 未来需要用多张图锁定人物与场景 | 保留整张分镜网格、角色参考图和多素材映射的入口，等项目接通对应模型请求，再用真实图片验证。 | [AtlasCloudAI Seedream 到 Seedance 工作流](https://github.com/AtlasCloudAI/awesome-seedance-2.5-prompts-skills/blob/2d3d23b243d115523d6ade91355e52e681dd1581/docs/workflow-seedream5-seedance2.5.md) · [中文分模式模板](https://github.com/AtlasCloudAI/awesome-seedance-2.5-prompts-skills/blob/2d3d23b243d115523d6ade91355e52e681dd1581/skills/seedance-2-5-skill/references/prompt-templates.zh-CN.md) |

## 实施顺序

### 1. 沿用现有入口，先打通风格到可执行 Prompt

在分镜的「视觉风格」自由输入旁提供两个候选预设，先用下列自拟文本。选择后将内容填入可编辑文本框，随后沿用 `visual_style` 字段保存实际文字。历史分镜、空值、自填风格和已有手动 Prompt 覆盖继续按原有契约处理。

| 候选预设 | 可编辑的初始内容 |
| --- | --- |
| 都市写实 | 实景摄影感，偏灰的都市基底色，室内灯光局部偏暖。光源来自场景中实际存在的窗或灯，保留皮肤、衣料和道具的使用痕迹。 |
| 手绘赛璐璐 | 手绘二维轮廓，清楚的平涂色块，明暗各有少量层次。室内用柔和的暖色，关键道具保留清晰轮廓，纹理细节集中在主体。 |

沿用已确认资产和分镜字段。每镜静态帧写构图、主体、当前动作瞬间和必要风格。单首帧视频写可见的动作顺序、摄像机运动、最终姿态及要保留的声音。参考编号只对应实际请求中的媒体。若已明确要求声音，沿用当前适配器的声音校验。方舟 Skill 作为开发时的对照参考，规则由本项目维护及版本化。

验收先核对预览与默认提交使用同一份展开内容，手动覆盖按预览值提交，风格向图片和视频请求传递，旧分镜仍可读取。生图对照固定分镜版本和模型配置。比较视频 Prompt 写法时再固定已选首帧。每次只改一个因素，记录输入、Prompt 版本和输出，样本量不足时只报告观察。 [Seedream 生图提示词建议](https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-tutorial)

### 2. 先做单镜审核，再做相邻镜头审核

沿用当前技术检查、抽帧和播放器。单镜审核输入为已确认分镜与一个实际视频候选，检查动作是否发生、素材主体与道具是否符合分镜、起止状态是否正确。跨镜审核输入为同一分镜版本的相邻候选，检查前镜尾部和后镜开头之间的人物、服装、道具归属、朝向及空间关系，并允许分镜明确规定的变化。实际证据应能回到单个候选的时间轴。

审核建议至少包含候选 ID、镜头、检查项、按候选计的起止毫秒、分镜预期、实际观察与状态。状态采用「符合」「有偏差」「证据不足」。抽帧不足或被遮挡时保留「证据不足」，由人工复查或对相关区间加密采样。保存 AI 建议时标明来源，沿用独立的人工结论，用户确认后才修改或选用素材。修改分镜、替换候选或更换素材后，过期结果只用于追溯。

### 3. 用同一个三镜头案例收敛

第一镜是小禾右手持钥匙。第二镜拍她把钥匙递到阿林左掌。第三镜阿林左手持钥匙离开。已确认的窗光、服装和钥匙外观在同场沿用。

| 对照样例 | 预期 |
| --- | --- |
| 正常交接 | 第二镜动作完成，第三镜持有者、持物手和外观一致。 |
| 单镜动作缺失 | 第二镜掩盖交接，应定位第二镜的问题区间。 |
| 跨镜持物漂移 | 第二镜结束正确，第三镜钥匙换手或回到小禾手中，应定位切点两侧的证据。 |
| 证据不足 | 切点被遮挡或采样错过接触瞬间，应返回「证据不足」。 |
| 用户确认修正一镜 | 用新候选重新审核受影响的相邻镜头，核对其他镜头的选用记录与素材校验值。 |

可以先用人工制作或本地短片验证证据、时间戳和版本契约，再用实际配置验证模型生成和审核结果。模型评价按问题是否找对镜头、时间证据是否准确、正常例是否被误报分别记录。真实素材效果受模型与采样影响，少量个案只能提供定性结论。首尾帧、多参考素材和 Asset 变体在现有链路遇到可复现的具体问题、且实际接入支持以后再扩展。
