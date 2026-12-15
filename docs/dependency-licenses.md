# Frameow 依赖与随附资源

2026-12-15 核对。下表按 [锁定环境](../requirements-lock.txt)、[基础依赖](../requirements.txt)、[迁移](../requirements-migration.txt)和[可选精排](../requirements-reranker.txt)去重，以本机已安装发行包的许可表达式、分类或 License 字段为准。包名链接指向对应版本。分类可能没有精确到许可版本，分发前请查阅发行包内原始条款。

[项目授权范围](../NOTICE)仅覆盖其中说明的原创代码。仓库随附 [Swagger UI](../app/static/swagger/README.md) 的 [Apache 2.0 许可](../app/static/swagger/LICENSE)及[声明](../app/static/swagger/NOTICE)，[Lucide 图标](../app/static/brand/Lucide-LICENSE.txt)保留 ISC 和适用的 MIT 声明。[品牌与展示图](../TRADEMARK.md)单列。

本清单针对 Python 源码安装。PyAV 和 imageio-ffmpeg 的包元数据无法代替具体 FFmpeg 构建所含组件的许可核对。若制作安装包，还要盘点实际打包的可执行文件、编解码库、模型权重和相应的许可、声明及源码提供义务。PostgreSQL、pgvector、浏览器、模型服务和外部工具需另行准备。未将这些软件打包进当前仓库。

| Python 发行包 | 核对版本 | 包许可元数据 |
| --- | --- | --- |
| [alembic](https://pypi.org/project/alembic/1.20.0/) | 1.20.0 | MIT |
| [annotated-doc](https://pypi.org/project/annotated-doc/0.0.5/) | 0.0.5 | MIT |
| [annotated-types](https://pypi.org/project/annotated-types/0.8.0/) | 0.8.0 | MIT |
| [anyio](https://pypi.org/project/anyio/4.15.1/) | 4.15.1 | MIT |
| [av](https://pypi.org/project/av/19.0.2/) | 19.0.2 | BSD-3-Clause |
| [certifi](https://pypi.org/project/certifi/2026.7.22/) | 2026.7.22 | Mozilla Public License 2.0 (MPL 2.0) |
| [charset-normalizer](https://pypi.org/project/charset-normalizer/3.5.1/) | 3.5.1 | MIT |
| [click](https://pypi.org/project/click/8.5.0/) | 8.5.0 | BSD-3-Clause |
| [colorama](https://pypi.org/project/colorama/0.4.6/) | 0.4.6 | BSD License |
| [distro](https://pypi.org/project/distro/1.9.0/) | 1.9.0 | Apache Software License |
| [fastapi](https://pypi.org/project/fastapi/0.141.1/) | 0.141.1 | MIT |
| [greenlet](https://pypi.org/project/greenlet/3.5.6/) | 3.5.6 | MIT AND PSF-2.0 |
| [h11](https://pypi.org/project/h11/0.16.0/) | 0.16.0 | MIT License |
| [httpcore](https://pypi.org/project/httpcore/1.0.9/) | 1.0.9 | BSD-3-Clause |
| [httpcore2](https://pypi.org/project/httpcore2/2.13.0/) | 2.13.0 | BSD-3-Clause |
| [httpx](https://pypi.org/project/httpx/0.28.1/) | 0.28.1 | BSD License |
| [httpx2](https://pypi.org/project/httpx2/2.13.0/) | 2.13.0 | BSD-3-Clause |
| [idna](https://pypi.org/project/idna/3.19/) | 3.19 | BSD-3-Clause |
| [imageio-ffmpeg](https://pypi.org/project/imageio-ffmpeg/0.6.0/) | 0.6.0 | BSD License |
| [iniconfig](https://pypi.org/project/iniconfig/2.3.0/) | 2.3.0 | MIT |
| [jieba](https://pypi.org/project/jieba/0.42.1/) | 0.42.1 | MIT License |
| [jiter](https://pypi.org/project/jiter/0.17.0/) | 0.17.0 | MIT |
| [jsonpatch](https://pypi.org/project/jsonpatch/1.33/) | 1.33 | BSD License |
| [jsonpointer](https://pypi.org/project/jsonpointer/3.1.1/) | 3.1.1 | BSD License |
| [langchain-core](https://pypi.org/project/langchain-core/1.6.3/) | 1.6.3 | MIT License |
| [langchain-deepseek](https://pypi.org/project/langchain-deepseek/1.1.0/) | 1.1.0 | MIT License |
| [langchain-openai](https://pypi.org/project/langchain-openai/1.6.2/) | 1.6.2 | MIT License |
| [langchain-protocol](https://pypi.org/project/langchain-protocol/0.0.19/) | 0.0.19 | MIT License |
| [langgraph](https://pypi.org/project/langgraph/1.2.11/) | 1.2.11 | MIT |
| [langgraph-checkpoint](https://pypi.org/project/langgraph-checkpoint/4.2.0/) | 4.2.0 | MIT |
| [langgraph-checkpoint-postgres](https://pypi.org/project/langgraph-checkpoint-postgres/3.1.2/) | 3.1.2 | MIT |
| [langgraph-checkpoint-sqlite](https://pypi.org/project/langgraph-checkpoint-sqlite/3.1.1/) | 3.1.1 | MIT |
| [langgraph-prebuilt](https://pypi.org/project/langgraph-prebuilt/1.1.0/) | 1.1.0 | MIT |
| [langgraph-sdk](https://pypi.org/project/langgraph-sdk/0.4.4/) | 0.4.4 | MIT |
| [langsmith](https://pypi.org/project/langsmith/0.12.5/) | 0.12.5 | MIT |
| [Mako](https://pypi.org/project/Mako/1.4.1/) | 1.4.1 | MIT |
| [MarkupSafe](https://pypi.org/project/MarkupSafe/3.0.3/) | 3.0.3 | BSD-3-Clause |
| [onnxruntime](https://pypi.org/project/onnxruntime/1.23.2/) | 1.23.2 | MIT License |
| [openai](https://pypi.org/project/openai/3.14.1/) | 3.14.1 | Apache-2.0 |
| [orjson](https://pypi.org/project/orjson/3.12.0/) | 3.12.0 | MPL-2.0 AND (Apache-2.0 OR MIT) |
| [ormsgpack](https://pypi.org/project/ormsgpack/1.12.2/) | 1.12.2 | Apache-2.0 OR MIT |
| [packaging](https://pypi.org/project/packaging/26.3/) | 26.3 | Apache-2.0 OR BSD-2-Clause |
| [Pillow](https://pypi.org/project/Pillow/13.0.0/) | 13.0.0 | MIT-CMU |
| [pluggy](https://pypi.org/project/pluggy/1.6.0/) | 1.6.0 | MIT License |
| [psycopg](https://pypi.org/project/psycopg/3.3.6/) | 3.3.6 | LGPL-3.0-only |
| [psycopg-binary](https://pypi.org/project/psycopg-binary/3.3.6/) | 3.3.6 | LGPL-3.0-only |
| [psycopg-pool](https://pypi.org/project/psycopg-pool/3.3.2/) | 3.3.2 | LGPL-3.0-only |
| [pydantic](https://pypi.org/project/pydantic/2.13.5/) | 2.13.5 | MIT |
| [pydantic_core](https://pypi.org/project/pydantic_core/2.46.5/) | 2.46.5 | MIT |
| [Pygments](https://pypi.org/project/Pygments/2.21.0/) | 2.21.0 | BSD-2-Clause |
| [pytest](https://pypi.org/project/pytest/9.1.1/) | 9.1.1 | MIT |
| [python-dotenv](https://pypi.org/project/python-dotenv/1.2.3/) | 1.2.3 | BSD-3-Clause |
| [PyYAML](https://pypi.org/project/PyYAML/6.0.3/) | 6.0.3 | MIT License |
| [regex](https://pypi.org/project/regex/2026.9.10/) | 2026.9.10 | Apache-2.0 AND CNRI-Python |
| [requests](https://pypi.org/project/requests/2.34.2/) | 2.34.2 | Apache Software License |
| [requests-toolbelt](https://pypi.org/project/requests-toolbelt/1.0.0/) | 1.0.0 | Apache Software License |
| [sniffio](https://pypi.org/project/sniffio/1.3.1/) | 1.3.1 | MIT License, Apache Software License |
| [SQLAlchemy](https://pypi.org/project/SQLAlchemy/2.0.54/) | 2.0.54 | MIT |
| [starlette](https://pypi.org/project/starlette/1.6.0/) | 1.6.0 | BSD-3-Clause |
| [tenacity](https://pypi.org/project/tenacity/9.1.4/) | 9.1.4 | Apache Software License |
| [tiktoken](https://pypi.org/project/tiktoken/0.14.0/) | 0.14.0 | MIT License |
| [tokenizers](https://pypi.org/project/tokenizers/0.21.4/) | 0.21.4 | Apache Software License |
| [truststore](https://pypi.org/project/truststore/0.10.4/) | 0.10.4 | MIT |
| [typing-inspection](https://pypi.org/project/typing-inspection/0.4.4/) | 0.4.4 | MIT |
| [typing_extensions](https://pypi.org/project/typing_extensions/4.16.0/) | 4.16.0 | PSF-2.0 |
| [tzdata](https://pypi.org/project/tzdata/2026.4/) | 2026.4 | Apache-2.0 |
| [urllib3](https://pypi.org/project/urllib3/2.8.0/) | 2.8.0 | MIT |
| [uuid_utils](https://pypi.org/project/uuid_utils/0.17.1/) | 0.17.1 | BSD-3-Clause |
| [uvicorn](https://pypi.org/project/uvicorn/0.52.4/) | 0.52.4 | BSD-3-Clause |
| [websockets](https://pypi.org/project/websockets/16.1.1/) | 16.1.1 | BSD-3-Clause |
| [xxhash](https://pypi.org/project/xxhash/4.0.1/) | 4.0.1 | BSD-2-Clause |
| [zstandard](https://pypi.org/project/zstandard/0.25.0/) | 0.25.0 | BSD-3-Clause |
