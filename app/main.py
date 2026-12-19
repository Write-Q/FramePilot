"""FramePilot 本地故事创作工作台：HTTP 层只做输入、输出与错误映射。"""
import os
import difflib
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from app.data_agent import ProjectRetrieval, make_router
from app.presentation import export_story
from app.domain import CreateProject, ResumeProject
from app.provider import DeepSeekProvider
from app.database import database_url as resolve_database_url
from app.service import StoryService, Conflict
from app.streaming import stream_operation


# 组装 FastAPI 应用；注入 provider/database_url 便于测试替换模型和数据库。
def create_app(*, database_url=None, provider=None, storyboard_provider=None, review_provider=None,
               assistant_provider=None, data_settings=None, data_planner=None):
    retrieval = ProjectRetrieval(settings=data_settings)

    @asynccontextmanager
    async def lifespan(app):
        app.state.stories = StoryService(
            resolve_database_url(database_url).render_as_string(hide_password=False),
            provider or DeepSeekProvider(), retrieval=retrieval,
        )
        yield
        if hasattr(app.state, 'assistant_store'):
            app.state.assistant_store.close()
        if hasattr(app.state, 'production'):
            app.state.production.close()
        if hasattr(app.state, 'game'):
            app.state.game.store.close()
        app.state.stories.close()

    app = FastAPI(title='FramePilot · 故事创作', version='0.2.0', docs_url=None,
                  description='本地单用户学习版：故事理解、审核、最多三轮修订与人工确认。', lifespan=lifespan)
    static = Path(__file__).parent / 'static'
    app.include_router(make_router(retrieval=retrieval, planner=data_planner))
    app.mount('/static', StaticFiles(directory=static), name='static')

    # 本地界面升级频繁，避免浏览器用启发式缓存继续使用旧外壳：
    # HTML 页面不缓存，静态资源每次协商（内容变化时按 ETag 返回新文件）。
    @app.middleware('http')
    async def frameow_cache_control(request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path in ('/', '/home', '/storyboard', '/editing', '/settings', '/tasks', '/play'):
            response.headers['Cache-Control'] = 'no-store'
        elif path.startswith('/static/'):
            response.headers['Cache-Control'] = 'no-cache'
        return response

    # 将业务异常映射为 HTTP 状态码；模型流程失败由服务层保存为项目状态。
    def invoke(operation):
        try:
            return operation()
        except KeyError:
            raise HTTPException(404, '项目不存在') from None
        except Conflict as exc:
            raise HTTPException(409, str(exc)) from None

    @app.get('/', include_in_schema=False)
    def home():
        return FileResponse(static / 'index.html')

    @app.get('/home', include_in_schema=False)
    def project_home():
        return FileResponse(static / 'home.html')

    @app.get('/storyboard', include_in_schema=False)
    def storyboard_page():
        return FileResponse(static / 'storyboard.html')

    @app.get('/editing', include_in_schema=False)
    def editing_page():
        return FileResponse(static / 'editing.html')

    @app.get('/settings', include_in_schema=False)
    def settings_page():
        return FileResponse(static / 'settings.html')

    @app.get('/tasks', include_in_schema=False)
    def tasks_page():
        return FileResponse(static / 'tasks.html')

    @app.get('/docs', include_in_schema=False)
    def docs():
        return get_swagger_ui_html(openapi_url='/openapi.json', title=app.title,
                                  swagger_js_url='/static/swagger/swagger-ui-bundle.js',
                                  swagger_css_url='/static/swagger/swagger-ui.css',
                                  swagger_favicon_url='/static/swagger/favicon-32x32.png',
                                  swagger_ui_parameters={'validatorUrl': None})

    @app.get('/api/health')
    def health():
        return {'status': 'ok', 'provider': 'deepseek',
                'model': os.getenv('DEEPSEEK_MODEL', 'deepseek-chat'),
                'database': 'postgresql', 'configured': bool(os.getenv('DEEPSEEK_API_KEY')), 'max_revisions': 3, 'max_calls': 10}

    @app.post('/api/projects', status_code=201, summary='创建故事并进行首次审核')
    # 非流式新建接口：等待流程到达暂停或结束后返回。
    def create_project(request: CreateProject):
        return invoke(lambda: app.state.stories.create(request))

    @app.get('/api/projects/{project_id}', summary='读取当前故事与等待确认状态')
    def get_project(project_id: str):
        return invoke(lambda: app.state.stories.get(project_id))

    @app.get('/api/projects/{project_id}/versions', summary='读取历史版本')
    def versions(project_id: str):
        return invoke(lambda: app.state.stories.versions(project_id))

    @app.post('/api/projects/{project_id}/resume', summary='提交修改要求或确认当前版本')
    # 恢复已有项目的人工暂停，而不是重新创建项目。
    def resume(project_id: str, request: ResumeProject):
        return invoke(lambda: app.state.stories.resume(project_id, request))

    @app.post('/api/projects/stream', summary='流式创建与审核故事')
    # 流式新建接口：通过 SSE 持续传递阶段、增量预览和最终结果。
    def create_stream(request: CreateProject):
        return stream_operation(lambda: app.state.stories.create(request))

    @app.post('/api/projects/{project_id}/resume/stream', summary='流式修订或确认故事')
    def resume_stream(project_id: str, request: ResumeProject):
        return stream_operation(lambda: app.state.stories.resume(project_id, request))

    @app.post('/api/projects/{project_id}/retry', summary='从失败节点手动重试，不重置额度')
    def retry(project_id: str):
        return invoke(lambda: app.state.stories.retry(project_id))

    @app.post('/api/projects/{project_id}/retry/stream', summary='流式重试失败节点')
    def retry_stream(project_id: str):
        return stream_operation(lambda: app.state.stories.retry(project_id))

    @app.get('/api/projects/{project_id}/diff', summary='比较两个已保存的正文版本')
    # 比较已保存正文版本，生成文本差异；不修改或回滚正文。
    def diff(project_id: str, from_version: int, to_version: int):
        versions = invoke(lambda: app.state.stories.versions(project_id))
        by_id = {v['version']: v for v in versions}
        if from_version not in by_id or to_version not in by_id:
            raise HTTPException(404, '版本不存在')
        result = '\n'.join(difflib.unified_diff(by_id[from_version]['draft'].splitlines(),
                         by_id[to_version]['draft'].splitlines(), fromfile=f'V{from_version}',
                         tofile=f'V{to_version}', lineterm=''))
        return {'diff': result}

    @app.get('/api/projects/{project_id}/export', summary='导出当前剧本、原稿与决策记录')
    # 导出交接材料；导出操作不等于审核通过或视频生成。
    def export(project_id: str):
        project = invoke(lambda: app.state.stories.get(project_id))
        state = project['state']
        text = export_story(state)
        return PlainTextResponse(text, headers={'Content-Disposition':'attachment; filename="framepilot-story.md"'})

    from app.game.api import install_game
    install_game(app, database_url)
    from app.production.api import install_production
    install_production(app, database_url, storyboard_provider, review_provider, retrieval=retrieval)
    from app.assistant_api import install_assistant
    install_assistant(app, database_url, assistant_provider, storyboard_provider, review_provider)
    return app


app = create_app()
