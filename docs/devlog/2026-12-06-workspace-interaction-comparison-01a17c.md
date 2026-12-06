# FramePilot 工作台交互对照

用户同意按上轮调研结论做两个交互试稿，暂不沿用原来的配色与布局偏好。比较同一条任务路径：从剧本文字选择镜头、核对或替换首帧、展开 Agent 差异、采用或撤销。

- 镜头工作台：镜头是选择对象，左侧镜头列表与中央剧本同步，右侧属性承接镜头设置、素材和建议。以 [Figma Design 对象属性](https://help.figma.com/hc/en-us/articles/360039832014-Design-prototype-and-explore-layer-properties-in-the-right-sidebar) 为结构参考。
- 制作流程：主区随定位、素材、审核切换，显示当前镜头上下文和明确的下一步。参考 [CapCut 的生成到编辑流程](https://www.capcut.com/resource/ai-generation-and-full-timeline-editing-in-capcut-desktop) 和 [Premiere 按任务划分工作区](https://helpx.adobe.com/au/premiere/desktop/get-started/tour-the-workspace/what-are-workspaces.html)。榜单入口沿用上轮的 [Product Hunt 视频榜](https://www.producthunt.com/products?parentTopic=photo-video&period=2026-11&topic=video) 和 [UX Design Awards 的 Zingtree 案例](https://ux-design-award.com/winners/2026-2-zingtree-ai-authoring-for-complex-cx)；未将网站日榜用于决定编辑布局。
- 对照试稿 `framepilot-workflow-comparison.html` 存于本聊天可视化目录。沿用同一组示例文字，无生成配图和真实项目数据；本地选择的图片仅在试稿里解码、显示，不上传。建议是预设的时长改动，明确采用才更新示例草稿；可撤销。未动正式工作台和后端。
- 浏览器核对两套布局的 1024、736、390、320 宽度：轮播、键盘选镜、素材类型错误和选择/替换/移除、建议对照与撤销、状态保留和暗色切换通过，无脚本错误。以 [WCAG 2.2](https://www.w3.org/TR/WCAG22/) 为验收参考，检查了选中态与主要文字的色彩组合；未宣称通过完整无障碍审计。未运行生产回归。
- 起始共享额度约剩 98%（5 小时）/90%（每周）。建议主界面沿用对象式布局，阶段式用于首轮引导或批量处理；是否接入正式应用待试稿反馈。
