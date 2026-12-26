import asyncio
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Header, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from starlette.requests import ClientDisconnect

from . import settings
from .jobs import Job, Jobs, Problem, log
from .office import OLD_FORMAT
from .sandbox import fence_version

PROBLEMS = {
    "invalid_options": (400, "These settings aren't valid."),
    "not_found": (404, "This file isn't on our server any more. Please start again."),
    "too_slow": (408, "The upload took too long. Check your connection and try again."),
    "file_too_large": (413, f"This file is larger than {settings.MAX_MB} MB, the most this tool can handle."),
    "unsupported_file": (415, "This file isn't the type that this tool works with."),
    "too_many_requests": (429, "You've sent many files in a short time. Please wait a little and try again."),
    "busy": (503, "Our server is busy right now. Please try again in a minute."),
    # These come up after the upload, so they arrive with the job.
    "too_many_pages": (422, f"This document has more than {settings.MAX_PAGES} pages, the most this tool can handle."),
    "too_many_to_convert": (422, f"This tool converts up to {settings.CONVERT_PAGES} pages at a time. Choose fewer pages and try again."),
    "too_many_to_read": (422, f"This tool reads up to {settings.OCR_PAGES} pages at a time. Choose fewer pages and try again."),
    "no_text": (422, "There's no text on these pages that can be used. They're pictures, such as a scan or photos. Scanned PDF to Word, Scanned PDF to Excel and OCR PDF can read those."),
    "has_text": (422, "These pages already have text that can be searched and copied, so there's nothing to add. If that text is wrong, choose to read the pages again."),
    "nothing_read": (422, "We couldn't read any words on these pages. They may be blank, too blurry or handwritten. A sharper scan can help."),
    "unreadable_text": (422, "This PDF doesn't say which letters its text is made of, so we'd get the wrong ones. If you have the original document, use that. Or use Scanned PDF to Word or OCR PDF, which read how the page looks."),
    "no_tables": (422, "We didn't find a table on these pages. Choose \"Tables and text\" to get everything that's written there."),
    "file_damaged": (422, "This PDF is damaged and can't be read."),
    "document_damaged": (422, "This file is damaged or locked with a password, so it can't be read."),
    "document_locked": (422, "This file is locked with a password. Open it in Office, remove the password and save it, then try again."),
    "password_required": (422, "This PDF is locked. Open it in Unlock PDF first, then use the new file here."),
    "too_complex": (422, "This file needs more time or memory than we allow. Split it into smaller files and try again."),
    "failed": (500, "Something went wrong with this file, so there is no new one. Your original isn't affected."),
}


def problem(code):
    status, message = PROBLEMS[code]
    return status, {"code": code, "message": message}


@asynccontextmanager
async def life(app: FastAPI):
    app.state.jobs = Jobs()
    if not fence_version():
        log.warning("This machine can't keep a hostile file away from other visitors' files. See backend/README.md")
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
    return await receive(request, "compress", options, lambda start: b"%PDF-" in start)


OFFICE = {
    "word": ("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    "excel": ("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    "powerpoint": ("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
}
TYPES = {"pdf": "application/pdf", "txt": "text/plain; charset=utf-8"} | dict(OFFICE.values())


Pages = Annotated[str, Query(max_length=2000, pattern=r"^(\d{1,5}(-\d{1,5})?(,\d{1,5}(-\d{1,5})?)*)?$")]  # such as "1-3,7". Empty for all


@app.post("/v1/jobs/pdf-to-{kind}", status_code=202)
async def pdf_to_office(
    request: Request,
    kind: Literal["word", "excel", "powerpoint"],
    pages: Pages = "",
    text: bool = False,
    sheets: Literal["one", "pages"] = "one",
):
    """The request body is the PDF. Only for Excel: `text` also takes what isn't in a table, and `sheets` says whether
    each page gets a sheet of its own."""
    options = {"kind": kind, "pages": pages, "tables_only": not text, "one_sheet": sheets == "one"}
    return await receive(request, "from_pdf", options, lambda start: b"%PDF-" in start, OFFICE[kind][0])


Language = Literal["both", "bangla", "english"]


@app.post("/v1/jobs/scan-to-{kind}", status_code=202)
async def scan_to_office(
    request: Request,
    kind: Literal["word", "excel"],
    language: Language = "both",
    pages: Pages = "",
    text: bool = False,
    sheets: Literal["one", "pages"] = "one",
):
    """The request body is a PDF with scans or photos. `text` and `sheets` mean the same as in `pdf_to_office`."""
    options = {"kind": kind, "language": language, "pages": pages, "tables_only": not text, "one_sheet": sheets == "one"}
    return await receive(request, "from_scan", options, lambda start: b"%PDF-" in start, OFFICE[kind][0])


@app.post("/v1/jobs/ocr-pdf", status_code=202)
async def ocr_pdf(request: Request, language: Language = "both", pages: Pages = "", again: bool = False):
    """The request body is the PDF. `again` also reads scans that hold text from an earlier reading, and replaces it."""
    return await receive(request, "ocr", {"language": language, "pages": pages, "again": again}, lambda start: b"%PDF-" in start)


@app.post("/v1/jobs/{tool}", status_code=202)
async def office_to_pdf(request: Request, tool: Literal["word-to-pdf", "excel-to-pdf", "powerpoint-to-pdf"], fit: bool = False):
    """The request body is the Office file. `fit` makes all columns of an Excel sheet fit on the page."""
    return await receive(request, "office", {"kind": tool, "fit": fit and tool == "excel-to-pdf"}, lambda start: start.startswith((b"PK\x03\x04", OLD_FORMAT)))


async def receive(request: Request, program: str, options: dict, right_type, ending="pdf"):
    """Stores the upload and queues the work."""
    jobs: Jobs = request.app.state.jobs
    most = settings.MAX_MB * 1024**2
    if int(request.headers.get("content-length") or 0) > most:
        raise Problem("file_too_large")
    job = jobs.open(request.client.host if request.client else "", program, options, ending)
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
        if not right_type(start):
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
    return send(job, job.output)


@app.get("/v1/jobs/{id}/preview")
async def preview(job: Owned):
    """How the new Office file looks, as a PDF."""
    return send(job, job.preview)


@app.get("/v1/jobs/{id}/text")
async def text(job: Owned):
    """What OCR read."""
    return send(job, job.text)


def send(job: Job, file):
    if job.state != "done" or not file.exists():
        raise Problem("not_found")
    return FileResponse(file, media_type=TYPES[file.suffix[1:]], filename=f"result{file.suffix}", headers={"Cache-Control": "no-store"})


@app.delete("/v1/jobs/{id}", status_code=204)
async def delete(request: Request, job: Owned):
    """Stops the work if it's still going, and deletes both files now."""
    await request.app.state.jobs.delete(job)
