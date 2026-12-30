"""Destructive test. Only run on disposable booksrestorecheck with port 18089."""
import hashlib
import io
import json
import re
import time
import uuid
import zipfile
from http.cookiejar import CookieJar
from urllib.request import build_opener, HTTPCookieProcessor, Request, urlopen
from urllib.parse import urlencode

base = "http://127.0.0.1:18089"
client = build_opener(HTTPCookieProcessor(CookieJar()))
login = client.open(base + "/login").read().decode()
token = re.search('name="_csrf"[^>]+value="([^"]+)"', login)[1]
form = dict(username="admin", password="test-backup-local", _csrf=token)
admin = client.open(base + "/login", urlencode(form).encode()).read().decode()
csrf = re.search('name="csrf" content="([^"]+)"', admin)[1]
root = base + "/admin/api/"


def api(path, body=None, mime="application/json", method=None):
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    return json.load(client.open(Request(root + path, body, method=method,
        headers={"X-CSRF-TOKEN": csrf, "Content-Type": mime})))


def wait():
    for _ in range(120):
        status = api("system/status")
        if not status["job"]:
            assert not status["error"], status
            return status
        time.sleep(.25)
    raise TimeoutError()


if __name__ == "__main__":
    assert not wait()["schedule"]["enabled"]
    book = api("books", dict(title=uuid.uuid4().hex, description="", planned=3))
    api("chapters", dict(bookId=book, position=1, title="Public", published=True, body="Text"))
    chapter = api("chapters", dict(bookId=book, position=2, title="Draft", body="Text",
                                   scheduledAt="2099-01-01T10:00"))
    pdf = b"%PDF-1.4\n" + uuid.uuid4().bytes
    path = f"books/{book}/files/pdf"
    api(path, b'--boundary\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n'
        b'Content-Type: application/pdf\r\n\r\n' + pdf + b'\r\n--boundary--\r\n',
        "multipart/form-data; boundary=boundary")
    api("system/backup", {})
    name = wait()["copies"][0]["name"]
    url = root + "system/download/" + name
    assert urlopen(url).url.endswith("/login")
    data = client.open(url).read()
    assert name.endswith(hashlib.sha256(data).hexdigest()+".zip")
    assert zipfile.ZipFile(io.BytesIO(data)).testzip() is None
    api(path, method="DELETE")
    extra = api("books", dict(title=uuid.uuid4().hex, description="", planned=1))
    api("system/restore", dict(name=name, confirmation="ВОССТАНОВИТЬ"))
    status = wait()
    assert status["restored"] and status["copies"][0]["type"] == "safety"
    assert extra not in [b["id"] for b in api("books")]
    assert api(f"chapters/{chapter}")["scheduledAt"].startswith("2099-01-01T10:00")
    assert urlopen(base + f"/books/{book}/download/pdf").read() == pdf
    print("Verified archive, safety backup, database, schedule and PDF", book, chapter)
