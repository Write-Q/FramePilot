# 完整产品技术文档：Word 与 PDF 排版版

2026-12-16　｜　证据快照 `0d5de25`　｜　短标识 01a268

## 需求与范围

用户询问是否有 Word 或 PDF 版。此前的 26 页 `Frameow.pdf/.docx` 是另一套按旧要求编写的课程提交文档；本轮以 `docs/frameow-complete-technical-design.md`（提交 `1f5b997`）为唯一内容源，另外生成并排入 `docs/` 的 Word 与 PDF，不改 Markdown 正文，也不覆盖 `.runtime/course-643be68/full` 中的 26 页提交文档或 ZIP。

## 产物

- `docs/frameow-complete-technical-design.docx`：A4、封面（含 `docs/showcase/social-preview.png`）、21 章章节目录、页眉/页脚和页码；正文使用微软雅黑、代码使用 Consolas；Markdown 的 13 个表转为 Word 表格，表头深蓝、行间浅色、跨页重复表头并禁止单行拆页；代码块与引文加浅底色。
- `docs/frameow-complete-technical-design.pdf`：由上述 DOCX 经 LibreOffice 导出，31 页（1 页封面、1 页目录、29 页正文）。
- 排版脚本保留在 `.runtime/course-643be68/md_to_frameow_docx.py`（忽略目录，不提交）。
- Word 文件因仓库 `.gitignore` 的 `*.docx` 规则保持为本地文件，不强制加入 Git；PDF 与本记录提交到开发分支。

## 验证

- 重新读取 DOCX：294 个段落、13 个表格；Markdown 内 21 个 `##` 章节均进入目录。
- PDF 共 31 页；渲染检查第 1–8、12、13、21、30、31 页，确认封面、目录、中文文本、代码块、宽表、跨页表头、最后补充主题表和页码均可见，无字符缺失或越界。首次排版时 Normal 样式的 eastAsia 字体误设成 Calibri 导致中文缺字，已改为微软雅黑并重新生成，本文只记录修正后的版本。
- PDF 转换提示 Courier 替换（Consolas 在导出的字体映射中回退），不影响正文。未重跑应用测试、未调用外部模型；排版版本是 Markdown 正文的展示副本，正文事实与状态标记未变。

## 下一步

可用 Word 版继续改文字，改后应重新生成 PDF 并检查分页；若最终提交统一改用这版，需要另行确认是否替换原课程提交包中的 PDF，避免两份同名文档口径混淆。
