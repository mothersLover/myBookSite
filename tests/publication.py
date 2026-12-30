"""Run against the isolated Compose project on port 18081 only. Creates test data."""
import json
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPCookieProcessor, Request, urlopen

base = "http://127.0.0.1:18081"
client = build_opener(HTTPCookieProcessor(CookieJar()))
login = client.open(base + "/login").read().decode()
token = re.search('name="_csrf"[^>]+value="([^"]+)"', login)[1]
form = dict(username="admin", password=os.environ["ADMIN_PASSWORD"], _csrf=token)
admin = client.open(base + "/login", urlencode(form).encode()).read().decode()
csrf = re.search('name="csrf" content="([^"]+)"', admin)[1]


def api(path, body=None, expected=200):
    req = Request(base + "/admin/api/" + path,
                  data=json.dumps(body).encode() if body else None,
                  headers={"Content-Type": "application/json", "X-CSRF-TOKEN": csrf})
    try:
        response = client.open(req)
    except HTTPError as error:
        response = error
    data = response.read().decode()
    assert response.code == expected, (path, response.code, data[:300])
    return json.loads(data)


def public(path, expected=200):
    try:
        response = urlopen(base + path)
    except HTTPError as error:
        response = error
    assert response.code == expected, (path, response.code)
    return response.read().decode()


tag = uuid.uuid4().hex[:10]
book = api("books", dict(title="Test " + tag, description="", planned=4))
ids = [api("chapters", dict(bookId=book, position=n, title=f"{tag}-{n}", body="Test"))
       for n in range(1, 4)]
chapter = lambda i: api(f"chapters/{ids[i]}")
now = datetime.now(timezone(timedelta(hours=3))).replace(tzinfo=None)
start = (now + timedelta(seconds=75)).replace(second=0, microsecond=0)
stamp = lambda days: (start + timedelta(days=days)).isoformat()
api("chapters", dict(chapter(0), scheduledAt=stamp(-1)), 400)
api("chapters", dict(chapter(2), scheduledAt=stamp(1)))
batch = dict(bookId=book, start=stamp(0), chapters=[dict(id=i, revision=0) for i in ids[:2]])
api("schedule", batch, 409)
assert chapter(0)["scheduledAt"] is None, "Batch must roll back on conflict"
api("chapters", dict(chapter(2), scheduledAt=None))
api("schedule", batch)
assert chapter(1)["scheduledAt"] == stamp(1)
stale = chapter(0)
public(f"/read/{ids[0]}", 404)
assert tag not in public("/news")
print("Waiting for release", stamp(0), flush=True)
deadline = time.monotonic() + 95
while not chapter(0)["published"]:
    assert time.monotonic() < deadline, "Scheduled chapter did not appear"
    time.sleep(2)
api("chapters", dict(stale, scheduledAt=None), 409)
api("chapters", dict(chapter(0), body="Updated"))
assert "Updated" in public(f"/read/{ids[0]}")
assert public("/news").count(tag) == 1
assert tag in public(f"/books/{book}")
public(f"/read/{ids[1]}", 404)
public(f"/read/{ids[2]}", 404)
# Switching from a plain chapter to formatted content preserves the previous format.
old = chapter(0)
assert not old["rich"]
html = '<p style="text-align: center;"><em>Snow</em><span data-note="Note"></span></p><hr>'
api("chapters", dict(old, body=html + "<unknown>Word</unknown>", rich=True))
rendered = public(f"/read/{ids[0]}")
assert html in rendered and "<unknown>" not in rendered
version = api(f"chapters/{ids[0]}/versions/{old['revision']}")
assert not version["rich"] and version["body"] == "Updated"
rich = chapter(0)
api("chapters", dict(rich, body="<p></p>"), 400)
api("chapters", dict(rich, body='<img src="https://example.org/photo.jpg">'), 400)
api("chapters", dict(rich, body="<em>word</em>", rich=False))
assert "&lt;em&gt;word&lt;/em&gt;" in public(f"/read/{ids[0]}")
archived = api(f"chapters/{ids[0]}/versions/{rich['revision']}")
assert archived["rich"] and html in archived["body"]
print("PASS", tag)
