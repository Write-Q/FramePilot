"""Explicitly install pinned ONNX files. No downloads during search."""
from pathlib import Path
import httpx
from app.data_reranker import MODEL_DIR, FILES, REVISION, verified


def install():
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name, digest in FILES.items():
        dest = MODEL_DIR / Path(name).name
        if verified(dest, digest):
            continue
        temp = dest.with_suffix('.part')
        url = f'https://huggingface.co/Xenova/bge-reranker-base/resolve/{REVISION}/{name}'
        with httpx.stream('GET', url, follow_redirects=True, timeout=120) as response:
            response.raise_for_status()
            with temp.open('wb') as target:
                for chunk in response.iter_bytes():
                    target.write(chunk)
        if not verified(temp, digest):
            raise RuntimeError(f'{name} SHA256 不匹配')
        temp.replace(dest)


if __name__ == '__main__':
    install()
    print('BGE reranker verified')
