"""Keeps each visitor's file and work apart, runs a few jobs at a time, and deletes everything soon after.

shortcut: jobs live in this one process and on its disk. Move them to Redis, Celery and S3 storage when one server
isn't enough. The API stays the same.
"""

import asyncio
import contextlib
import json
import logging
import os
import secrets
import shutil
import signal
import sys
import time
import uuid
from collections import defaultdict, deque
from dataclasses import dataclass, field
from pathlib import Path

from . import settings

log = logging.getLogger("uvicorn.error")
ROOT = Path(__file__).parent.parent


class Problem(Exception):
    def __init__(self, code):
        self.code = code


@dataclass
class Job:
    visitor: str
    program: str  # the module that does the work
    options: dict
    ending: str = "pdf"  # of the new file
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    state: str = "uploading"  # then queued, running, and done or failed
    progress: dict = field(default_factory=dict)
    result: dict | None = None
    error: str | None = None
    seen: float = field(default_factory=time.monotonic)  # when the visitor last asked about it
    task: asyncio.Task | None = None

    @property
    def seconds(self):
        return settings.OCR_SECONDS if self.program in ("ocr", "from_scan") else settings.WORKER_SECONDS

    @property
    def folder(self):
        return settings.DATA_DIR / f"job-{self.id}"

    @property
    def input(self):
        return self.folder / "input"

    @property
    def output(self):
        return self.folder / f"output.{self.ending}"

    @property
    def text(self):
        """What OCR read, as plain text."""
        return self.folder / "text.txt"

    @property
    def preview(self):
        """How the new file looks, as a PDF. Only for files that a browser can't show."""
        return self.folder / "preview.pdf"


class Jobs:
    def __init__(self):
        self.all: dict[str, Job] = {}
        self.recent = defaultdict(deque)  # visitor -> when each of their jobs started
        self.slots = asyncio.Semaphore(settings.WORKERS)
        settings.DATA_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
        for left in settings.DATA_DIR.glob("job-*"):  # from before a restart
            shutil.rmtree(left, ignore_errors=True)

    def open(self, visitor, program, options, ending="pdf"):
        """Reserves a place, or refuses. Called before any of the upload is read."""
        recent = self.recent[visitor]
        while recent and recent[0] < time.monotonic() - 3600:
            recent.popleft()
        if len(recent) >= settings.JOBS_PER_HOUR or sum(job.visitor == visitor for job in self.all.values()) >= settings.JOBS_PER_VISITOR:
            raise Problem("too_many_requests")
        if len(self.all) >= settings.MAX_JOBS:
            raise Problem("busy")
        recent.append(time.monotonic())
        job = Job(visitor, program, options, ending)
        job.folder.mkdir(mode=0o700)
        self.all[job.id] = job
        return job

    def find(self, id, token):
        job = self.all.get(id)
        if not job or not secrets.compare_digest(job.token.encode(), token.encode()):
            raise Problem("not_found")  # the same answer for a wrong token, so it doesn't reveal that the job exists
        job.seen = time.monotonic()
        return job

    def ahead(self, job):
        waiting = [other.id for other in self.all.values() if other.state == "queued"]
        return waiting.index(job.id) if job.state == "queued" else 0

    def start(self, job):
        job.state = "queued"
        job.task = asyncio.create_task(self.work(job))

    async def work(self, job):
        try:
            async with self.slots:
                job.state, started = "running", time.monotonic()
                try:
                    async with asyncio.timeout(job.seconds):
                        await self.run(job)
                except TimeoutError:
                    job.error = "too_complex"
        except Exception as error:
            job.error = "failed"
            log.error("job %s: %s", job.id, type(error).__name__)
        for left in job.folder.iterdir():  # the upload, and whatever the program made on the way
            if left.is_dir():
                shutil.rmtree(left, ignore_errors=True)
            elif left not in (job.output, job.preview, job.text):
                left.unlink()
        job.state = "failed" if job.error else "done"
        log.info("job %s: %s after %.1f s", job.id, job.error or "done", time.monotonic() - started)

    async def run(self, job):
        most_pages = {"from_pdf": settings.CONVERT_PAGES, "ocr": settings.OCR_PAGES, "from_scan": settings.OCR_PAGES}.get(job.program, settings.MAX_PAGES)
        limits = [settings.WORKER_MB, job.seconds, settings.MAX_MB * 2, most_pages]
        process = await asyncio.create_subprocess_exec(
            sys.executable, "-m", f"app.{job.program}", job.input, job.output, json.dumps(job.options), *map(str, limits),
            cwd=ROOT, env={"PATH": os.environ.get("PATH", "")}, start_new_session=True,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )  # fmt: skip
        try:
            async for line in process.stdout:
                news = json.loads(line)
                if "result" in news:
                    job.result = news["result"]
                elif "error" in news:
                    job.error = news["error"]
                    if kind := news.get("type"):
                        log.error("job %s: %s", job.id, kind)
                else:
                    job.progress = news
            await process.wait()
            if not job.result and not job.error:
                job.error = "too_complex"  # it hit a limit and was stopped
        finally:
            with contextlib.suppress(ProcessLookupError):
                os.killpg(process.pid, signal.SIGKILL)  # and anything it started
            await process.wait()

    async def delete(self, job):
        self.all.pop(job.id, None)
        if job.task and not job.task.done():
            job.task.cancel()
            await asyncio.wait([job.task])
        shutil.rmtree(job.folder, ignore_errors=True)

    async def clean(self):
        """Runs for as long as the server does."""
        while True:
            await asyncio.sleep(20)
            await self.clean_once()

    async def clean_once(self):
        now = time.monotonic()
        for job in [job for job in self.all.values() if job.seen < now - settings.KEEP_MINUTES * 60]:
            await self.delete(job)
        for visitor in [visitor for visitor, times in self.recent.items() if not times or times[-1] < now - 3600]:
            del self.recent[visitor]
