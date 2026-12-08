"""Process explicitly requested semantic video reviews."""
import argparse
import time

from app.production.semantic_review import SemanticReviewService
from app.production.store import ProductionStore


def main():
    parser = argparse.ArgumentParser(description='处理明确提交的视频语义审核任务')
    parser.add_argument('--once', action='store_true', help='最多处理一个任务后退出')
    args = parser.parse_args()
    store = ProductionStore(None)
    try:
        service = SemanticReviewService(store)
        while True:
            processed = service.run_once()
            if args.once:
                break
            if not processed:
                time.sleep(2)
    except KeyboardInterrupt:
        pass
    finally:
        store.close()


if __name__ == '__main__':
    main()
