import io
import json
import os
import pathlib
import secrets
import subprocess
import sys
import time
import zipfile
import zlib

import pikepdf
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from app import settings
from app.main import PROBLEMS, app
from tests import office_samples
from tests.samples import add_page, picture, write


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path / "data")
    with TestClient(app) as client:
        yield client


@pytest.fixture(scope="session")
def pdf(tmp_path_factory):
    return write(tmp_path_factory.mktemp("in") / "in.pdf", "rgb jpg", "cmyk flate").read_bytes()


def start(client, data, query="", expect=202, tool="compress-pdf"):
    answer = client.post(f"/v1/jobs/{tool}{query}", content=data)
    assert answer.status_code == expect, answer.text
    return answer.json() if expect != 202 else (f"/v1/jobs/{answer.json()['id']}", {"Authorization": f"Bearer {answer.json()['token']}"})


def finish(client, url, headers, seconds=30):
    stop = time.monotonic() + seconds
    while time.monotonic() < stop:
        job = client.get(url, headers=headers).json()
        if job["state"] in ("done", "failed"):
            return job
        time.sleep(0.05)
    raise AssertionError(f"still {job}")


def folders():
    return list(settings.DATA_DIR.iterdir())


def test_compress_download_and_delete(client, pdf):
    url, headers = start(client, pdf, "?level=strong")
    job = finish(client, url, headers)
    assert job["state"] == "done" and job["result"]["smaller"] and job["result"]["original"] == len(pdf)
    assert [path.name for path in folders()[0].iterdir()] == ["output.pdf"]  # the upload is gone already

    answer = client.get(f"{url}/result", headers=headers)
    assert answer.content.startswith(b"%PDF-") and len(answer.content) == job["result"]["size"] < len(pdf)
    assert answer.headers["cache-control"] == "no-store"
    assert client.delete(url, headers=headers).status_code == 204
    assert folders() == []
    assert client.get(url, headers=headers).status_code == 404


def test_office_files_become_pdfs(client, tmp_path):
    for tool, make in (("word-to-pdf", office_samples.word), ("excel-to-pdf", office_samples.excel), ("powerpoint-to-pdf", office_samples.powerpoint)):
        url, headers = start(client, make(tmp_path / tool).read_bytes(), "?fit=true", tool=tool)
        job = finish(client, url, headers)
        assert job["state"] == "done" and job["result"]["pages"] == (1 if tool == "excel-to-pdf" else 2)
        assert [path.name for path in folders()[0].iterdir()] == ["output.pdf"]  # and nothing that LibreOffice left behind
        answer = client.get(f"{url}/result", headers=headers)
        assert answer.content.startswith(b"%PDF-") and len(answer.content) == job["result"]["size"]
        client.delete(url, headers=headers)
    assert folders() == []
    assert start(client, b"%PDF-1.7", expect=415, tool="word-to-pdf")["error"]["code"] == "unsupported_file"
    assert start(client, b"PK\x03\x04", expect=400, tool="word-to-excel")["error"]["code"] == "invalid_options"


def test_pdfs_become_office_files(client, tmp_path):
    data = office_samples.report(tmp_path).read_bytes()
    for kind, ending in (("word", "docx"), ("excel", "xlsx"), ("powerpoint", "pptx")):
        url, headers = start(client, data, "?pages=1,3&text=true&sheets=pages", tool=f"pdf-to-{kind}")
        job = finish(client, url, headers)
        assert job["state"] == "done" and job["result"]["pages"] == 2, job
        assert sorted(path.name for path in folders()[0].iterdir()) == [f"output.{ending}", "preview.pdf"]
        answer = client.get(f"{url}/result", headers=headers)
        assert answer.content.startswith(b"PK") and len(answer.content) == job["result"]["size"]
        assert "openxmlformats" in answer.headers["content-type"] and f"result.{ending}" in answer.headers["content-disposition"]
        preview = client.get(f"{url}/preview", headers=headers)
        assert preview.content.startswith(b"%PDF-") and preview.headers["content-type"] == "application/pdf" and preview.headers["cache-control"] == "no-store"
        assert client.get(f"{url}/preview").status_code == client.get(f"{url}/preview", headers={"Authorization": "Bearer wrong"}).status_code == 404
        client.delete(url, headers=headers)
    assert folders() == []
    assert start(client, b"PK\x03\x04", expect=415, tool="pdf-to-word")["error"]["code"] == "unsupported_file"
    for query in ("?pages=a", "?pages=1;2", "?pages=-2", "?sheets=many", f"?pages={'1,' * 2000}1"):
        assert start(client, data, query, expect=400, tool="pdf-to-word")["error"]["code"] == "invalid_options"


def test_scans_get_text(client, tmp_path):
    page = Image.new("L", (1654, 2339), 230)
    ImageDraw.Draw(page).text((200, 200), "Invoice 2026\nThank you for your order", 20, ImageFont.load_default(60))
    page.save(tmp_path / "scan.pdf", resolution=200)
    data = (tmp_path / "scan.pdf").read_bytes()
    url, headers = start(client, data, "?language=english&pages=1&again=true", tool="ocr-pdf")
    job = finish(client, url, headers)
    assert job["state"] == "done" and job["result"]["read"] == [1], job
    assert sorted(path.name for path in folders()[0].iterdir()) == ["output.pdf", "text.txt"]
    text = client.get(f"{url}/text", headers=headers)
    assert text.text == "Invoice 2026\nThank you for your order\n" and text.headers["content-type"] == "text/plain; charset=utf-8" and text.headers["cache-control"] == "no-store"
    assert client.get(f"{url}/text").status_code == client.get(f"{url}/preview", headers=headers).status_code == 404
    again = client.get(f"{url}/result", headers=headers).content
    client.delete(url, headers=headers)
    assert folders() == []
    url, headers = start(client, again, tool="ocr-pdf")
    job = finish(client, url, headers)
    assert job["error"]["code"] == "has_text" and client.get(f"{url}/text", headers=headers).status_code == 404
    assert start(client, b"PK\x03\x04", expect=415, tool="ocr-pdf")["error"]["code"] == "unsupported_file"
    for query in ("?language=klingon", "?pages=a", "?again=maybe"):
        assert start(client, data, query, expect=400, tool="ocr-pdf")["error"]["code"] == "invalid_options"


def test_scans_become_office_files(client, tmp_path):
    page = Image.new("L", (1654, 2339), 230)
    ImageDraw.Draw(page).text((200, 200), "Invoice 2026\nThank you for your order", 20, ImageFont.load_default(60))
    page.save(tmp_path / "scan.pdf", resolution=200)
    data = (tmp_path / "scan.pdf").read_bytes()
    for tool, query, start_of_file in (("scan-to-word", "?language=english&pages=1", "word/"), ("scan-to-excel", "?text=true&sheets=pages", "xl/")):
        url, headers = start(client, data, query, tool=tool)
        job = finish(client, url, headers)
        assert job["state"] == "done" and job["result"]["pages"] == 1, job
        made = client.get(f"{url}/result", headers=headers).content
        assert any(name.startswith(start_of_file) for name in zipfile.ZipFile(io.BytesIO(made)).namelist())
        assert client.get(f"{url}/preview", headers=headers).content.startswith(b"%PDF-")
        client.delete(url, headers=headers)
    assert folders() == []
    assert start(client, b"PK\x03\x04", expect=415, tool="scan-to-word")["error"]["code"] == "unsupported_file"
    for query in ("?language=klingon", "?pages=a", "?sheets=many"):
        assert start(client, data, query, expect=400, tool="scan-to-excel")["error"]["code"] == "invalid_options"
    assert start(client, data, expect=400, tool="scan-to-powerpoint")["error"]["code"] == "invalid_options"


def test_cancelling_stops_libreoffice_too(client, tmp_path):
    running = lambda: subprocess.run(["pgrep", "-f", f"soffice.bin.*{settings.DATA_DIR}"], capture_output=True, text=True).stdout.split()
    url, headers = start(client, office_samples.word(tmp_path / "long.docx", pages=300).read_bytes(), tool="word-to-pdf")
    wait_until(running)
    client.delete(url, headers=headers)
    wait_until(lambda: not running(), seconds=2)
    assert not workers() and folders() == []


def test_nobody_else_can_reach_a_job(client, pdf):
    url, headers = start(client, pdf)
    _, other = start(client, pdf)
    finish(client, url, headers)
    for method, path in (("GET", url), ("GET", f"{url}/result"), ("DELETE", url)):
        for wrong in ({}, other, {"Authorization": "Bearer "}, {"Authorization": "Bearer é".encode()}):
            answer = client.request(method, path, headers=wrong)
            assert (answer.status_code, answer.json()["error"]["code"]) == (404, "not_found")
    assert client.get(f"{url}/result", headers=headers).status_code == 200


def test_bad_uploads_leave_nothing_behind(client, pdf, monkeypatch):
    assert start(client, b"plain text", expect=415)["error"]["code"] == "unsupported_file"
    assert start(client, pdf, "?level=huge", expect=400)["error"]["code"] == "invalid_options"
    assert start(client, pdf, "?level=custom&dpi=9999", expect=400)["error"]["code"] == "invalid_options"
    monkeypatch.setattr(settings, "MAX_MB", 0)
    assert start(client, pdf, expect=413)["error"]["code"] == "file_too_large"
    assert start(client, iter([pdf]), expect=413)["error"]["code"] == "file_too_large"  # sent without saying its size
    assert folders() == []


def test_unusable_files_are_explained(client, tmp_path):
    for data, code in (
        (b"%PDF-1.7\nnothing useful", "file_damaged"),
        (write(tmp_path / "locked.pdf", "one bit", encryption=pikepdf.Encryption(user="x", owner="y")).read_bytes(), "password_required"),
    ):
        job = finish(client, *start(client, data))
        assert (job["state"], job["error"]["code"]) == ("failed", code)
    assert client.get("/health").json() == {"ok": True}


def test_a_file_that_cannot_get_smaller_offers_no_download(client, tmp_path):
    pdf = pikepdf.new()
    pdf.add_blank_page().Contents = pdf.make_stream(b"%" + secrets.token_hex(50_000).encode())
    pdf.save(tmp_path / "small.pdf", object_stream_mode=pikepdf.ObjectStreamMode.generate, recompress_flate=True)
    url, headers = start(client, (tmp_path / "small.pdf").read_bytes())
    assert finish(client, url, headers)["result"]["smaller"] is False
    assert client.get(f"{url}/result", headers=headers).status_code == 404


def test_limits_for_each_visitor_and_for_the_server(client, pdf, monkeypatch):
    monkeypatch.setattr(settings, "JOBS_PER_VISITOR", 1)
    url, headers = start(client, pdf)
    assert start(client, pdf, expect=429)["error"]["code"] == "too_many_requests"
    client.delete(url, headers=headers)
    monkeypatch.setattr(settings, "MAX_JOBS", 0)
    assert start(client, pdf, expect=503)["error"]["code"] == "busy"
    monkeypatch.setattr(settings, "JOBS_PER_HOUR", 1)
    assert start(client, pdf, expect=429)["error"]["code"] == "too_many_requests"


def test_cancelling_stops_the_work(client, slow):
    url, headers = start(client, slow)
    wait_until(lambda: client.get(url, headers=headers).json()["progress"])
    assert workers()
    client.delete(url, headers=headers)
    assert not workers() and folders() == []


def test_work_that_takes_too_long_is_stopped(client, slow, monkeypatch):
    monkeypatch.setattr(settings, "WORKER_SECONDS", 1)
    job = finish(client, *start(client, slow))
    assert job["error"]["code"] == "too_complex" and not workers()


def test_a_picture_that_unpacks_to_2_gb_cannot_hurt_the_server(client, tmp_path):
    pdf = pikepdf.new()
    packer = zlib.compressobj(9)
    data = b"".join(packer.compress(bytes(2**20)) for _ in range(2048)) + packer.flush()
    data = zlib.compress(data, 9)  # packed twice, so it takes only a few kilobytes
    image = pdf.make_stream(data, Type=pikepdf.Name.XObject, Subtype=pikepdf.Name.Image, Width=32768, Height=21845, ColorSpace=pikepdf.Name.DeviceRGB, BitsPerComponent=8, Filter=[pikepdf.Name.FlateDecode, pikepdf.Name.FlateDecode])
    add_page(pdf, image)
    pdf.save(tmp_path / "bomb.pdf", compress_streams=False, stream_decode_level=pikepdf.StreamDecodeLevel.none)
    bomb = (tmp_path / "bomb.pdf").read_bytes()
    assert len(bomb) < 100_000
    assert finish(client, *start(client, bomb), seconds=60)["state"] in ("done", "failed")
    assert not workers()


def test_files_are_deleted_on_schedule_and_after_a_restart(client, pdf, monkeypatch):
    url, headers = start(client, pdf)
    finish(client, url, headers)
    monkeypatch.setattr(settings, "KEEP_MINUTES", 0)
    client.portal.call(app.state.jobs.clean_once)
    assert folders() == [] and client.get(url, headers=headers).status_code == 404

    (settings.DATA_DIR / "job-left").mkdir()
    (settings.DATA_DIR / "someone-elses").mkdir()
    type(app.state.jobs)()
    assert [path.name for path in folders()] == ["someone-elses"]


def test_the_worker_has_no_network():
    code = "import socket\nfrom app.sandbox import restrict\nserver = socket.create_server(('127.0.0.1', 0))\nrestrict(1024, 5, 10, '/dev/shm')\nsocket.create_connection(server.getsockname(), 2)"
    answer = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=settings.__file__.rsplit("/", 2)[0])
    if "Operation not permitted" in answer.stderr:
        pytest.skip("this machine doesn't let programs give up their network")
    assert any(reason in answer.stderr for reason in ("Network is unreachable", "refused", "Permission denied"))


@pytest.fixture(scope="session")
def slow(tmp_path_factory):
    path = tmp_path_factory.mktemp("slow") / "slow.pdf"
    pdf = pikepdf.new()
    one = picture(pdf, "cmyk flate")
    for _ in range(40):
        add_page(pdf, pikepdf.Stream(pdf, one.read_raw_bytes(), {key: value for key, value in one.items() if key != "/Length"}))
    pdf.save(path)
    return path.read_bytes()


def workers():
    return subprocess.run(["pgrep", "-P", str(os.getpid()), "-f", r"app\.(compress|office)"], capture_output=True, text=True).stdout.split()


def wait_until(ready, seconds=10):
    stop = time.monotonic() + seconds
    while not ready():
        assert time.monotonic() < stop
        time.sleep(0.02)


def test_every_message_has_its_bangla():
    """The Bangla site looks the server's messages up in this file."""
    words = json.loads((pathlib.Path(__file__).parents[2] / "frontend/bangla/while-running.json").read_text("utf-8"))
    assert [message for _, message in PROBLEMS.values() if message not in words] == []
