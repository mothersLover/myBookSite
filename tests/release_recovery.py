"""Only for the disposable booksreleasecheck Compose project on 18081."""
import subprocess
import time
import uuid
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from urllib.error import URLError
from xml.etree import ElementTree
from publication_client import api, base, login, public

compose = ["docker", "compose", "-p", "booksreleasecheck"]
moscow = timezone(timedelta(hours=3))


def restart(delay_until=None):
    try:
        subprocess.run(compose + ["stop", "app"], check=True)
        if delay_until:
            remaining = delay_until.timestamp() - time.time()
            assert 0 < remaining < 90, "App must be stopped before the scheduled minute"
            print("Waiting offline for", delay_until.isoformat(), flush=True)
            time.sleep(remaining + 2)
    finally:
        subprocess.run(compose + ["start", "app"], check=True)
    for _ in range(40):
        try:
            login()
            return
        except (URLError, ConnectionError):
            time.sleep(0.5)
    raise TimeoutError("App did not restart")


def feeds(visible, hidden, expected_date=None):
    news = public("/news")
    home = public("/")
    items = ElementTree.fromstring(public("/rss.xml")).findall("./channel/item")
    guids = [item.findtext("guid") for item in items]
    assert len(guids) == len(set(guids))
    for url, title in visible.items():
        public(url)
        announcement = f"Вышла глава «{title}»" if url.startswith("/read/") else title
        assert news.count(f'href="{url}"') == 1 and news.count(announcement) == 1, url
        assert home.count(announcement) == 1, url
        assert guids.count(base + url) == 1, url
        item = items[guids.index(base + url)]
        assert item.findtext("link") == base + url and title in item.findtext("title")
        if expected_date:
            assert parsedate_to_datetime(item.findtext("pubDate")) == expected_date
    for url, title in hidden.items():
        public(url, 404)
        assert title not in news and title not in home and base + url not in guids


if __name__ == "__main__":
    port = subprocess.check_output(compose + ["port", "app", "8080"], text=True).strip()
    if "http://" + port != base:
        raise RuntimeError("Unexpected test site")
    login()
    tag = uuid.uuid4().hex[:10]
    due = (datetime.now(moscow) + timedelta(seconds=80)).replace(second=0, microsecond=0)
    stamp = due.replace(tzinfo=None).isoformat()
    future = (due + timedelta(days=1)).replace(tzinfo=None).isoformat()
    visible, hidden = {}, {}
    scheduled = {}
    for i in range(2):
        book = api("books", dict(title=f"Book {tag}-{i}", description="", planned=3))
        data = dict(bookId=book, position=1, title=f"Chapter {tag}-{i}", body="Test", scheduledAt=stamp)
        chapter = api("chapters", data)
        scheduled[f"chapters/{chapter}"] = api(f"chapters/{chapter}")
        visible[f"/read/{chapter}"] = data["title"]
    # A moved chapter and a cancelled note must not leak on restart.
    moved = api("chapters", dict(data, position=2, title="Moved "+tag, scheduledAt=None))
    api("chapters", dict(api(f"chapters/{moved}"), scheduledAt=stamp), 409)
    api("chapters", dict(api(f"chapters/{moved}"), scheduledAt=future))
    hidden[f"/read/{moved}"] = "Moved "+tag
    for kind in ["Новость", "Заметка"]:
        title = kind+" "+tag
        post = api("posts", dict(title=title, body="Test", kind=kind, scheduledAt=stamp))
        path = f"posts/{post}"
        if kind == "Новость":
            scheduled[path] = api(path)
            visible[f"/news/{post}"] = title
        else:
            api("posts", dict(api(path), scheduledAt=future))
            hidden[f"/news/{post}"] = title
    cancelled = api("posts", dict(title="Cancelled "+tag, body="Test", kind="Новость", scheduledAt=stamp))
    api("posts", dict(api(f"posts/{cancelled}"), scheduledAt=None))
    hidden[f"/news/{cancelled}"] = "Cancelled "+tag
    feeds({}, {**visible, **hidden})
    restart(due)
    deadline = time.monotonic()+20
    while not all(api(path)["published"] for path in scheduled):
        assert time.monotonic() < deadline
        time.sleep(0.5)
    for path, before in scheduled.items():
        current = api(path)
        assert current["publishedAt"] == stamp and current["scheduledAt"] is None
        assert current["revision"] == before["revision"]+1
        api(path.split("/")[0], dict(before, scheduledAt=None), 409)
    feeds(visible, hidden, due)
    assert api(f"chapters/{moved}")["scheduledAt"] == future
    print("PASS missed releases, original dates, cancellation and conflicts", flush=True)
    restart()
    time.sleep(11)
    feeds(visible, hidden, due)
    for path, before in scheduled.items():
        assert api(path)["revision"] == before["revision"]+1
    # Change an announcement, take it offline and publish again under its original GUID.
    key = f"chapters/{chapter}"
    url = f"/read/{chapter}"
    visible[url] = "Edited "+tag
    api("chapters", dict(api(key), title=visible[url]))
    feeds(visible, hidden, due)
    api("chapters", dict(api(key), published=False))
    hidden[url] = visible.pop(url)
    feeds(visible, hidden, due)
    api("chapters", dict(api(key), published=True))
    visible[url] = hidden.pop(url)
    feeds(visible, hidden)
    print("PASS no duplicate announcements or RSS items across restart, edit and republication")
