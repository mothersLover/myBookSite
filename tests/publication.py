"""Run against the isolated Compose project on port 18081 only. Creates test data."""
import time
import uuid
from datetime import datetime, timedelta, timezone
from publication_client import api, login, public

login()
tag = uuid.uuid4().hex[:10]
book = api("books", dict(title="Test " + tag, description="", planned=4))
ids = [api("chapters", dict(bookId=book, position=n, title=f"{tag}-{n}", body="Test"))
       for n in range(1, 4)]
chapter = lambda i: api(f"chapters/{ids[i]}")
now = datetime.now(timezone(timedelta(hours=3))).replace(tzinfo=None)
start = (now + timedelta(seconds=75)).replace(second=0, microsecond=0)
stamp = lambda days: (start + timedelta(days=days)).isoformat()
api("chapters", dict(chapter(0), scheduledAt=stamp(-1)), 400)
api("chapters", dict(chapter(0), scheduledAt=stamp(1), published=True), 400)
api("chapters", dict(chapter(0), scheduledAt=(start+timedelta(seconds=30)).isoformat()), 400)
api("chapters", dict(chapter(2), scheduledAt=stamp(1)))
batch = dict(bookId=book, start=stamp(0), chapters=[dict(id=i, revision=0) for i in ids[:2]])
api("schedule", batch, 409)
assert chapter(0)["scheduledAt"] is None, "Batch must roll back on conflict"
api("chapters", dict(chapter(2), scheduledAt=None))
api("schedule", batch)
api("schedule", batch, 409)
assert chapter(0)["scheduledAt"] == stamp(0)
assert chapter(1)["scheduledAt"] == stamp(1)
api("chapters", dict(chapter(1), scheduledAt=stamp(2)))
assert chapter(1)["scheduledAt"] == stamp(2)
stale = chapter(0)
public(f"/read/{ids[0]}", 404)
assert tag not in public("/news")
assert tag not in public("/rss.xml")
print("Waiting for release", stamp(0), flush=True)
deadline = time.monotonic() + 95
while not chapter(0)["published"]:
    assert time.monotonic() < deadline, "Scheduled chapter did not appear"
    time.sleep(2)
assert chapter(0)["publishedAt"] == stamp(0)
assert chapter(0)["scheduledAt"] is None
assert chapter(0)["revision"] == stale["revision"] + 1
assert chapter(1)["scheduledAt"] == stamp(2) and not chapter(1)["published"]
assert chapter(2)["scheduledAt"] is None and not chapter(2)["published"]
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
