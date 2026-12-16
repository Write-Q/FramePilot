![Frameow](docs/showcase/frameow.svg)

# Frameow · AI video workspace

[中文](README.md) · [Complete product technical design](docs/frameow-complete-technical-design.md) · [Changes](CHANGELOG.md) · [License](LICENSE) · [Dependencies](docs/dependency-licenses.md) · [Notices](NOTICE) · [Brand](TRADEMARK.md)

Trace a detail from a source document into a storyboard, compare two takes and select a clip for editing. Frameow runs locally for one user. The repository and product both use the name Frameow.

- **Research** with BM25 and vector search. Inspect the source text and choose which excerpts to include.
- **Storyboard** with a snapshot of the selected evidence. Review adjacent shots and approve the draft.
- **Review** two candidates in sync. A shorter clip holds its final frame. Selecting a clip does not overwrite the saved timeline.

## Run locally

Use Python 3.12, Docker Desktop and PowerShell from the repository root.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-lock.txt
.\.venv\Scripts\python.exe -m scripts.start_data
```

Open [the local workspace](http://127.0.0.1:8011/home). The launcher uses a separate PostgreSQL volume with pgvector. Set up [embedding and provider configuration](docs/postgresql.md) before using the corresponding features. Media and export jobs require [separate workers](docs/data-video-v1.md). External providers may receive content and charge fees. Do not expose this single-user service to the public internet.

The original software is licensed under AGPL-3.0-only. See [contribution guidance](CONTRIBUTING.md), [security reporting](SECURITY.md) and [citation metadata](CITATION.cff).
