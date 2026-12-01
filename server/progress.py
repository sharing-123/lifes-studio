import threading
from collections import OrderedDict

LIMIT = 200
_LOCK = threading.Lock()
_JOBS: OrderedDict = OrderedDict()


def reporter(workspace: str, job: str | None):
    def report(stage: str, done: int = 0, total: int = 0, **extra) -> None:
        if not job:
            return
        with _LOCK:
            _JOBS[(workspace, job)] = {"stage": stage, "done": done, "total": total, **extra}
            _JOBS.move_to_end((workspace, job))
            while len(_JOBS) > LIMIT:
                _JOBS.popitem(last=False)
    return report


def read(workspace: str, job: str) -> dict | None:
    with _LOCK:
        return _JOBS.get((workspace, job))
