# Server

Does the work that a browser can't do well. The site uses it for Word, Excel and PowerPoint to PDF, and Scanned PDF to Word and Excel. It can also compress, convert PDFs to Word, Excel and PowerPoint, and read scans, for the planned API. The site does those three in the browser. For PDF to Word, Excel and PowerPoint, the browser runs this server's own program: `app/in_browser.py`.

A visitor's browser never talks to this server. It talks to the site, which passes the request on (`frontend/app/api/v1/[...path]/route.server.ts`).

## Run it on your computer

You need Python 3.12 or newer, on Linux or macOS. On Windows, use the container below or WSL.

The Office tools also need LibreOffice and fonts, and the tools that read scans need Tesseract. On Ubuntu or Debian, install them like this. Elsewhere, use the container.

```bash
sudo apt-get install libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea fonts-noto-core tesseract-ocr tesseract-ocr-ben
```

```bash
cd backend
python3 -m venv .venv
```

```bash
.venv/bin/pip install -r requirements-dev.txt
```

```bash
.venv/bin/uvicorn app.main:app --port 8000
```

Then put `API_URL=http://localhost:8000` in `frontend/.env.local` and start the site. Without `API_URL`, its tools stay marked "Soon".

## Test it

```bash
.venv/bin/python -m pytest
```

The site's own tests start this server too. Tell them which Python to use:

```bash
cd ../frontend && PYTHON=../backend/.venv/bin/python npm test
```

## Run the whole site in containers

From the top folder, with [Docker](https://docs.docker.com/get-docker/):

```bash
docker compose up --build
```

Then open http://localhost:3000.

## Settings

All limits are environment variables with defaults in `app/settings.py`: file size, pages, time, memory, how many files at once, how many for each visitor, and how long files are kept.

`MAX_MB`, `CONVERT_PAGES`, `OCR_PAGES` and `KEEP_MINUTES` are also shown to visitors, so change `SERVER` in `frontend/lib/limits.ts` at the same time.

## Before it's open to the public

[`docs/GO_LIVE.md`](../docs/GO_LIVE.md) puts the whole site on one server, and takes care of the first two points and the monthly rebuild. For any other setup:

- **Keep it away from the internet, in both directions.** Only the site should reach it, and it should reach nothing, not even the machine it runs on. `compose.yaml` does this with an isolated network.
- **Put one trusted proxy in front of the site** that adds the visitor's address to `X-Forwarded-For`. Without it, visitors can invent an address and avoid the limits for each visitor. The limit on all visitors together still holds.
- **Set `FORWARDED_ALLOW_IPS`** to the site's address if anything other than the site can reach this server. The container trusts everyone, because only the site can reach it there.
- **Check the log when it starts.** It must not say that this machine can't keep a hostile file away from other visitors' files. The host needs Linux 5.13 or newer with Landlock.
- **Rebuild the container every month,** with `docker compose build --pull --no-cache api`, to get security fixes for LibreOffice and Tesseract.
- **Run one process.** Jobs live in its memory, so with two processes a visitor's second request can reach the wrong one.
- **Memory:** `WORKERS` × `WORKER_MB`, plus 300 MB. That's about 3.4 GB with the defaults.
- **Disk:** up to `MAX_JOBS` × `MAX_MB` × 3, which is 12 GB with the defaults. Use an encrypted disk if your host offers one.
- **Uploads must finish in five minutes,** because the site's web server stops longer ones.

## How a file is handled

1. The upload goes to a private folder with a random name. The visitor's file name is never sent.
2. A separate program opens it, with limits on time, memory and output size. On Linux it first gives up its network access and every file except its own (`app/sandbox.py`). Containers don't allow one of the two network steps, so there the internal network does that part.
3. The upload is deleted when the work ends. The result is deleted when the browser has it, or when the visitor hasn't been heard from for 30 minutes. A restart deletes everything.
4. Logs hold the job number, the time it took and the kind of problem. They never hold file names or contents.
