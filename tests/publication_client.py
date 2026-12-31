"""Run against the isolated Compose project on port 18081 only. Creates test data."""
import json
import os
import re
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPCookieProcessor, Request, urlopen

base = "http://127.0.0.1:18081"


def login():
    global client, csrf
    client = build_opener(HTTPCookieProcessor(CookieJar()))
    page = client.open(base + "/login", timeout=10).read().decode()
    token = re.search('name="_csrf"[^>]+value="([^"]+)"', page)[1]
    form = dict(username="admin", password=os.environ["ADMIN_PASSWORD"], _csrf=token)
    admin = client.open(base + "/login", urlencode(form).encode()).read().decode()
    csrf = re.search('name="csrf" content="([^"]+)"', admin)[1]


def api(path, body=None, expected=200):
    req = Request(base + "/admin/api/" + path,
                  data=json.dumps(body).encode() if body else None,
                  headers={"Content-Type": "application/json", "X-CSRF-TOKEN": csrf})
    try:
        response = client.open(req, timeout=10)
    except HTTPError as error:
        response = error
    data = response.read().decode()
    assert response.code == expected, (path, response.code, data[:300])
    return json.loads(data)


def public(path, expected=200):
    try:
        response = urlopen(base + path, timeout=10)
    except HTTPError as error:
        response = error
    assert response.code == expected, (path, response.code)
    return response.read().decode()
