import asyncio
from types import SimpleNamespace

import pytest

from app.workers import recognition_tasks


def test_worker_disposes_async_engine_after_each_task(monkeypatch):
    events = []

    async def process(task_id):
        events.append(("process", task_id, asyncio.get_running_loop()))
        if task_id == "failure":
            raise RuntimeError("simulated worker failure")

    async def dispose():
        events.append(("dispose", asyncio.get_running_loop()))

    monkeypatch.setattr(recognition_tasks, "process_task", process)
    monkeypatch.setattr(recognition_tasks, "engine", SimpleNamespace(dispose=dispose))

    recognition_tasks.run_task_with_engine_cleanup("success")
    with pytest.raises(RuntimeError, match="simulated worker failure"):
        recognition_tasks.run_task_with_engine_cleanup("failure")

    assert [event[0] for event in events] == ["process", "dispose", "process", "dispose"]
    assert events[0][2] is events[1][1]
    assert events[2][2] is events[3][1]
    assert events[0][2] is not events[2][2]
    assert events[0][2].is_closed()
    assert events[2][2].is_closed()
