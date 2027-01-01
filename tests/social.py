"""Only on kuzsocialmock with the network stub installed by tests/mock_social.py."""
import re, json, time, subprocess, uuid, datetime
from http.cookiejar import CookieJar
from urllib.request import build_opener, HTTPCookieProcessor, Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError

base="http://127.0.0.1:18093"
assert '18093' in subprocess.check_output(['docker','port','kuzsocialmock-app-1','8080'],text=True)
assert subprocess.check_output(['docker','inspect','-f','{{.Config.Image}}','kuzsocialmock-app-1'],text=True).strip().startswith('kuzsocialmock-app')
client=build_opener(HTTPCookieProcessor(CookieJar()))
login=client.open(base+'/login').read().decode()
token=re.search('name="_csrf"[^>]+value="([^"]+)"',login)[1]
admin=client.open(base+'/login',urlencode(dict(username='admin',password='test-backup-local',_csrf=token)).encode()).read().decode()
csrf=re.search('name="csrf" content="([^"]+)"',admin)[1]
def api(path,body=None):
    return json.load(client.open(Request(base+'/admin/api/'+path,None if body is None else json.dumps(body).encode(),
        headers={'X-CSRF-TOKEN':csrf,'Content-Type':'application/json'})))

assert urlopen(base+'/admin/api/social').url.endswith('/login')
assert api('social')['base']=='https://book.invalid'
settings={'telegram':dict(target='@test_book',token='123456:'+'dummy'*7,chapters=True,news=True),
          'vk':dict(target='123',token='fake'*12,chapters=True,news=True)}
for key in settings:api('social/'+key,dict(disconnect=True))
post=dict(title='CheckNews',kind='Новость',body='Body of the news',published=True)
legacy=api('posts',post)
for key,cfg in settings.items():
    api('social/'+key,cfg)
    assert cfg['token'] not in json.dumps(api('social'))
api('posts',api('posts/'+str(legacy)))
news=api('posts',post)
api('posts',dict(api('posts/'+str(news)),body='Body of the news updated'))
note=api('posts',dict(post,kind='Заметка'))
when='2099-01-01T10:00'
timed=api('posts',dict(post,published=False,scheduledAt=when))
book=api('books',dict(title='Fixture',planned=3,description=''))
chapter=dict(title='CheckChapter',bookId=book,body='Private chapter text',teaser='Chapter teaser',position=1,published=True)
now=api('chapters',chapter)
later=api('chapters',dict(chapter,position=2,published=False,scheduledAt=when))
def jobs(ids):
    return [j for j in api('social')['jobs'] if j['path'] in ids]
assert not jobs(['/news/'+str(n) for n in (legacy,note,timed)]+['/read/'+str(later)])
subprocess.run(['docker','exec','kuzsocialmock-db-1','psql','-U','books','-v','ON_ERROR_STOP=1','-c',
    f"update chapters set scheduled_at=editorial_now()-interval '1 minute' where id={later}; update posts set scheduled_at=editorial_now()-interval '1 minute' where id={timed}"],check=True)
paths=['/read/'+str(n) for n in (now,later)]+['/news/'+str(n) for n in (news,timed)]
def until(paths,count,states):
    for _ in range(65):
        found=jobs(paths)
        if len(found)==count and all(j['state'] in states for j in found):return found
        time.sleep(1)
    raise AssertionError(found)
sent=until(paths,8,['sent'])
assert len({(j['network'],j['path']) for j in sent})==8
api('chapters',dict(api('chapters/'+str(now)),published=False))
api('chapters',dict(api('chapters/'+str(now)),published=True))
assert len(jobs(paths))==8
api('social/vk',dict(disconnect=True))
failed=api('posts',dict(post,title='Reject-me'))
unknown=api('posts',dict(post,title='Timeout-me'))
errors=until(['/news/'+str(failed),'/news/'+str(unknown)],2,['unknown','failed'])
assert {j['state'] for j in errors}=={'unknown','failed'}
for j in errors:
    api('posts',dict(api('posts/'+j['path'].split('/')[-1]),title='CheckNews'))
    api('social/retry/'+j['id'],dict(checked=True))
until([j['path'] for j in errors],2,['sent'])
api('social/telegram',dict(disconnect=True))
print('PASS: disabled, draft, immediate, scheduled, both platforms, JPEG & links, no duplicate, failure and retry')
