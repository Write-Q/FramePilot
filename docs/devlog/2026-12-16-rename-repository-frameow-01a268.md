# GitHub 仓库更名为 Frameow

2026-12-16　｜　短标识 01a268

## 需求与确认

用户询问能否把现有库改成当前产品名称。确认选项为“GitHub 仓库改为 Write-Q/Frameow（推荐）”：保留现有历史和分支，同步更新文档中的仓库链接与本地 remote；本地目录名暂不动。

## 实际改动

- GitHub 仓库 `Write-Q/FramePilot` 已重命名为 `Write-Q/Frameow`（REST API 返回 `full_name=Write-Q/Frameow`）。首次 `gh repo rename` 报 EOF，核对旧名仍存在后改走 GitHub API Patch；没有在未确认状态下重复执行。
- 本地 `origin` 更新为 `https://github.com/Write-Q/Frameow.git`。
- 更新仓库级文档里的旧 URL：`README.md`、`README_EN.md`、`CITATION.cff`、`SECURITY.md`、`NOTICE`，以及现有新完整产品技术文档和三条包含旧 URL 的历史开发记录。
- 将 `README.md` 的克隆命令“cd FramePilot”改为“cd Frameow”；把“项目沿用仓库名 FramePilot”“repository retains its original name”等仓库名说明改为当前统一名称 Frameow。`NOTICE` 的 repository 标识改为 `Write-Q/Frameow`。
- `docs/frameow-complete-technical-design.md` 的仓库字段和正文名称同步更新，随之重新生成 Word 与 PDF（PDF 仍 31 页，Word 内不再含旧仓库名）。
- 没有改本地目录 `D:\VScode\Python\FramePilot`，也没有改 `FRAMEPILOT_*` 环境变量、`framepilot:*` 本机存储键、`framepilot-data-local` 等内部标识。

## 验证

- `gh repo view Write-Q/Frameow --json name,nameWithOwner,url` 返回新名称和 `https://github.com/Write-Q/Frameow`。
- 全仓文本搜索不再有 `Write-Q/FramePilot` URL 或 `仓库名 FramePilot` / `repository name: FramePilot` 文案；剩余 `FramePilot` 字样属内部标识或历史项目名，未批量替换。
- Word 遍历段落及表格无旧仓库名；PDF 由新 Word 经 LibreOffice 导出，渲染检查沿用上一轮版式，31 页。
- 旧课程提交包 `.runtime/course-643be68/full` 与旧 26 页 PDF/DOCX 未重排，内部仍可能出现旧 URL；GitHub 在仓库重命名后保留旧地址重定向。后续若要提交旧包，应按需重新生成其中链接。

## 后续

新仓库地址：https://github.com/Write-Q/Frameow 。提交本记录后按 GitHub API 核对远程 SHA；不改 main，不强推。
