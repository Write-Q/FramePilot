"""Run explicitly: python -m scripts.video_worker [--once]. No automatic POST retries."""
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from threading import Event
import time


def work(runtime, *, once=False, stop=None):
    """A concrete host passes VideoRuntime; no vendor protocol is inferred here."""
    if not runtime.adapters:
        raise ValueError('尚未注册视频供应商适配器，不能启动外部视频任务')
    while stop is None or not stop.is_set():
        processed = runtime.run_once()
        if once:
            return processed
        if not processed:
            if stop is not None:
                stop.wait(2)
            else:
                time.sleep(2)


def work_parallel(runtime, concurrency):
    stop = Event()
    with ThreadPoolExecutor(max_workers=concurrency, thread_name_prefix='video-worker') as pool:
        workers = [pool.submit(work, runtime, stop=stop) for _ in range(concurrency)]
        try:
            done, _ = wait(workers, return_when=FIRST_COMPLETED)
            for worker in done:
                worker.result()
        finally:
            stop.set()


if __name__ == '__main__':
    import argparse
    from app.production.store import ProductionStore
    from app.production.video_runtime import VideoRuntime
    parser = argparse.ArgumentParser(description='执行已由用户排队的视频任务；可能调用付费供应商')
    parser.add_argument('--once', action='store_true', help='只处理一个可执行任务后退出')
    parser.add_argument('--concurrency', type=int, choices=range(1, 9), default=1,
                        help='单进程同时处理的队列步骤数，默认 1')
    args = parser.parse_args()
    if args.once and args.concurrency != 1:
        parser.error('--once 只能处理一个队列步骤')
    store = ProductionStore(None)
    try:
        runtime = VideoRuntime(store)
        if args.concurrency == 1:
            work(runtime, once=args.once)
        else:
            work_parallel(runtime, args.concurrency)
    finally:
        store.close()
