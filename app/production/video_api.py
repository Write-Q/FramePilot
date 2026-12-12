"""Video jobs with the selected Ark adapter and optional host overrides."""
from app.production.video_runtime import VideoRequest, VideoRuntime
from app.production.video_batch import BatchRequest, BatchRetry, VideoBatches
from app.production.media_contracts import SelectMedia
from fastapi.responses import FileResponse
from app.production.video_files import VideoFiles


def install_video_routes(router, invoke, app):
    base = '/projects/{project_id}/storyboards/{storyboard_id}/video-runs'
    batch_base = '/projects/{project_id}/storyboards/{storyboard_id}/video-batches'

    def runtime(store):
        return VideoRuntime(store, adapters=getattr(app.state, 'video_adapters', None),
                            files=getattr(app.state, 'video_files', None))

    @router.get('/video-adapters')
    def adapters():
        from app.production.ark import video_adapters
        registered = getattr(app.state, 'video_adapters', None)
        return {'registered': sorted(video_adapters() if registered is None else registered),
                'media_validator_configured': bool(getattr(getattr(app.state, 'video_files', None) or VideoFiles(), 'validated_video', False)),
                'capabilities_verified': False}

    @router.post(base, status_code=201)
    def create(project_id: str, storyboard_id: str, request: VideoRequest):
        return invoke(lambda store: runtime(store).create(project_id, storyboard_id, request))

    @router.get(base)
    def runs(project_id: str, storyboard_id: str, version: int | None = None):
        return invoke(lambda store: runtime(store).list(project_id, storyboard_id, version))

    @router.get(batch_base)
    def batches(project_id: str, storyboard_id: str, version: int | None = None):
        return invoke(lambda store: VideoBatches(runtime(store)).list(project_id, storyboard_id, version))

    @router.post(batch_base, status_code=201)
    def submit_batch(project_id: str, storyboard_id: str, request: BatchRequest):
        return invoke(lambda store: VideoBatches(runtime(store)).create(project_id, storyboard_id, request))

    @router.post(batch_base + '/{batch_id}/{run_id}/retry', status_code=201)
    def retry_shot(project_id: str, storyboard_id: str, batch_id: str, run_id: str, request: BatchRetry):
        return invoke(lambda store: VideoBatches(runtime(store)).retry(project_id, storyboard_id, batch_id, run_id, request))

    @router.get(base + '/{run_id}/media')
    def media(project_id: str, storyboard_id: str, run_id: str):
        path, mime = invoke(lambda store: runtime(store).media(project_id, storyboard_id, run_id))
        return FileResponse(path, media_type=mime, headers={'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, max-age=3600'})

    @router.post(base + '/{run_id}/cancel')
    def cancel(project_id: str, storyboard_id: str, run_id: str):
        return invoke(lambda store: runtime(store).cancel(project_id, storyboard_id, run_id))

    @router.post(base + '/{run_id}/abandon')
    def abandon(project_id: str, storyboard_id: str, run_id: str):
        return invoke(lambda store: runtime(store).abandon(project_id, storyboard_id, run_id))

    @router.post(base + '/{run_id}/recover-poll')
    def recover(project_id: str, storyboard_id: str, run_id: str):
        return invoke(lambda store: runtime(store).recover_poll(project_id, storyboard_id, run_id))

    @router.post(base + '/{run_id}/select')
    def select(project_id: str, storyboard_id: str, run_id: str, request: SelectMedia):
        return invoke(lambda store: runtime(store).select(project_id, storyboard_id, run_id, request.expected_version))
