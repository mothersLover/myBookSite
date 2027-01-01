"""Only on disposable kuzstatscheck, after backups.py."""
from backups import api, base, client, Request, uuid, json, urlopen
from urllib.error import HTTPError

assert urlopen(base+'/admin/api/stats').url.endswith('/login')
details=next(d for b in api('books') if b['released'] and 'pdf' in (d:=api('books/'+str(b['id'])))['formats'])
book=details['book']['id']
chapter=next(c['id'] for c in details['chapters'] if c['published'])
reader=str(uuid.uuid4())
def send(kind='book',item=str(book),ua='Mozilla/5.0 Chrome/130',site='same-origin',user=reader,
         seconds=0,finished=False,opener=urlopen):
    body=dict(visitor=user,kind=kind,item=str(item),source='vk',seconds=seconds,finished=finished)
    req=Request(base+'/visit',json.dumps(body).encode(),headers={'Content-Type':'application/json',
        'X-Site-Visit':'1','Sec-Fetch-Site':site,'User-Agent':ua})
    assert opener(req).status==204

before=api('stats')['summary']
send(ua='Mozilla/5.0 Googlebot',user=str(uuid.uuid4()))
send(site='cross-site')
send(opener=client.open)
send('chapter','9999999')
send(seconds=5000)
assert api('stats')['summary']==before
send()
send()
send('chapter',chapter)
send('chapter',chapter,seconds=25,finished=True)
send('pdf')
report=api('stats')
after=report['summary']
for name,inc in dict(visitors=1,views=3,readers=1,downloads=1,seconds=25).items():
    assert after[name]-before[name]==inc,report
assert report['online']>0 and any(row['finished'] for row in report['items'])
assert reader not in json.dumps(report)
assert not api('system/status')['connected']
try:
    api('system/disk',dict(token='invalid'))
    raise AssertionError('Accepted malformed key')
except HTTPError as e:
    assert e.code==400
assert not api('system/status')['connected']
print('PASS: statistics, duplicate views, reading, downloads, bots, admin, origin, private reports and token validation')
