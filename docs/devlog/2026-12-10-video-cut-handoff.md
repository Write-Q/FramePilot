# VideoAgent 局部换镜收尾

- 用户要求参考主流工具完善视频制作，尽快切入 DataAgent。共享五小时额度约余 81%，周额度约余 7%。本轮选用可独立验收的单镜返工场景。
- 现有后期已能从选片建立时间线，但同版本更换候选后，旧时间线只剩重建入口。按 [Premiere Elements 的片段替换说明](https://helpx.adobe.com/premiere-elements/desktop/arranging-clips/arranging-clips-expert-view-timeline.html) 核对保留剪辑时长等行为，遵循资料库 R013 的时间线与素材分离原则。使用项目自身的时间线素材清单匹配同一分镜版本的同一镜头。
- `app/static/editing.js` 加入片段级换镜。新候选能覆盖原裁切区间时，仅修改草稿的素材引用，沿用现有校验与另存入口。原裁切终点超出新素材时提示先调整。没有增加业务迁移。
- 无头 Edge 新增用例先确认缺少换镜入口时失败，实现后通过。该用例使用模拟 HTTP，检查短素材、保留轨道、换镜后无隐式写入及显式另存。后期 Python 定向回归 21 项通过，含临时 PostgreSQL、真实本地素材、Edge 和 FFmpeg 导出。没有重跑全量套件或调用方舟。
- 本轮完成低成本的局部返工入口，方舟真实三镜出片、多参考和批量制作留在 VideoAgent 后续事项，可独立于 DataAgent 推进。提交目标为已确认的开发分支 `codex/database-foundation`。
