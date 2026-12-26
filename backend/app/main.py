import asyncio
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Header, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from starlette.requests import ClientDisconnect

from . import settings
from .jobs import Job, Jobs, Problem

PROBLEMS = {
    "invalid_options": (400, "These settings aren't valid."),
    "not_found": (404, "This file isn't on our server any more. Please start again."),
    "too_slow": (408, "The upload took too long. Check your connection and try again."),
    "file_too_large": (413, f"This file is larger than {settings.MAX_MB} MB, the most this tool can handle."),
    "unsupported_file": (415, "This isn't a PDF file."),
    "too_many_requests": (429, "You've sent many files in a short time. Please wait a little and try again."),
    "busy": (503, "Our server is busy right now. Please try again in a minute."),
    # These come up after the upload, so they arrive with the job.
    "too_many_pages": (422, f"This PDF has more than {settings.MAX_PAGES} pages, the most this tool can handle."),
    "file_damaged": (422, "This PDF is damaged and can't be read."),
    "password_required": (422, "This PDF is locked. Open it in Unlock PDF first, then use the new file here."),
    "too_complex": (422, "This PDF needs more time or memory than we allow. Split it into smaller files and try again."),
    "failed": (500, "This PDF couldn't be compressed safely, so there is no new file. Your original isn't affected."),
}


def problem(code):
    status, message = PROBLEMS[code]
    return status, {"code": code, "message": message}


@asynccontextmanager
async def life(app: FastAPI):
    app.state.jobs = Jobs()
    cleaner = asyncio.create_task(app.state.jobs.clean())
    yield
    cleaner.cancel()
    for job in list(app.state.jobs.all.values()):
        await app.state.jobs.delete(job)


def no_store(response: Response):
    response.headers["Cache-Control"] = "no-store"


app = FastAPI(lifespan=life, dependencies=[Depends(no_store)], docs_url=None, redoc_url=None, openapi_url=None)


@app.exception_handler(Problem)
async def on_problem(_, error: Problem):
    status, body = problem(error.code)
    return JSONResponse({"error": body}, status)


@app.exception_handler(RequestValidationError)
async def on_invalid(_, error):
    return JSONResponse({"error": problem("invalid_options")[1]}, 400)


@app.get("/health")
async def health():
    return {"ok": True}


def owned(request: Request, id: str, authorization: Annotated[str, Header()] = "") -> Job:
    return request.app.state.jobs.find(id, authorization.removeprefix("Bearer "))


Owned = Annotated[Job, Depends(owned)]


@app.post("/v1/jobs/compress-pdf", status_code=202)
async def compress_pdf(
    request: Request,
    level: Literal["light", "balanced", "strong", "custom", "target"] = "balanced",
    dpi: Annotated[int, Query(ge=50, le=600)] = 150,
    quality: Annotated[int, Query(ge=20, le=95)] = 75,
    target: Annotated[int, Query(ge=10_000, le=settings.MAX_MB * 1024**2)] = 1024**2,
):
    """The request body is the PDF itself. The answer holds a token that every later request must send."""
    options = {"custom": {"dpi": dpi, "quality": quality}, "target": {"target": target}}.get(level, {"level": level})
    jobs: Jobs = request.app.state.jobs
    most = settings.MAX_MB * 1024**2
    if int(request.headers.get("content-length") or 0) > most:
        raise Problem("file_too_large")
    job = jobs.open(request.client.host if request.client else "", options)
    try:
        size, start = 0, b""
        async with asyncio.timeout(settings.UPLOAD_SECONDS):
            with job.input.open("xb") as file:
                async for part in request.stream():
                    size += len(part)
                    if size > most:
                        raise Problem("file_too_large")
                    start = start if len(start) >= 1024 else start + part[:1024]
                    file.write(part)
        if b"%PDF-" not in start:
            raise Problem("unsupported_file")
    except BaseException as error:
        await jobs.delete(job)
        if isinstance(error, TimeoutError):
            raise Problem("too_slow") from None
        if isinstance(error, ClientDisconnect):
            return Response(status_code=499)
        raise
    jobs.start(job)
    return {"id": job.id, "token": job.token}


@app.get("/v1/jobs/{id}")
async def status(request: Request, job: Owned):
    return {
        "state": job.state,
        "ahead": request.app.state.jobs.ahead(job),
        "progress": job.progress,
        "result": job.result,
        "error": problem(job.error)[1] if job.error else None,
    }


@app.get("/v1/jobs/{id}/result")
async def result(job: Owned):
    if job.state != "done" or not job.result["smaller"]:
        raise Problem("not_found")
    return FileResponse(job.output, media_type="application/pdf", filename="compressed.pdf", headers={"Cache-Control": "no-store"})


@app.delete("/v1/jobs/{id}", status_code=204)
async def delete(request: Request, job: Owned):
    """Stops the work if it's still going, and deletes both files now."""
    await request.app.state.jobs.delete(job)
