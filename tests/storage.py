"""Use only on disposable kuzstoragecheck after tests/backups.py."""
from backups import api, base, urlopen, client, Request, uuid
from urllib.error import HTTPError
from pathlib import Path
import re

def expect(code, action):
    try:
        action()
    except HTTPError as e:
        assert e.code==code,(e.code,e.read())
        return
    raise AssertionError(code)

def cached(path,private=False):
    first=urlopen(base+path)
    tag=first.headers['ETag']
    control=first.headers['Cache-Control']
    assert tag and 'no-store' not in control and ('private' if private else 'public') in control,(path,tag,control)
    first.read()
    req=Request(base+path,headers={'If-None-Match':tag})
    expect(304,lambda:urlopen(req))
    print(path,'304',control)
    return req

for path in ['/site.css','/stats.js','/admin.css','/square.jpg']:
    cached(path)
font=re.search(r'[\w-]+\.woff2',urlopen(base+'/admin.css').read().decode())[0]
assert 'immutable' in urlopen(base+'/'+font).headers['Cache-Control']
assert 'no-store' in client.open(base+'/admin.js').headers['Cache-Control']
assert urlopen(base+'/admin/api/storage').url.endswith('/login')
cached('/books/1/download/pdf',True)
data=Path('src/main/resources/static/square.jpg').read_bytes()+uuid.uuid4().bytes
def upload(name):
    return api('media',b'--boundary\r\nContent-Disposition: form-data; name="file"; filename="'+name+
        b'"\r\nContent-Type: image/jpeg\r\n\r\n'+data+b'\r\n--boundary--\r\n',
        'multipart/form-data; boundary=boundary')

asset=upload(b'cover.jpg')
expect(409,lambda:upload(b'copy.jpg'))
uid=asset['id']
report=api('storage')
assert report['sizes']['image']>=len(data) and report['sizes']['preview']>0
assert any(r['id']==uid and r['unused'] for r in report['candidates'])
api('media/'+uid,dict(asset,visible=True,ai=True,description='test'))
api('posts',dict(kind='Новость',title='test',body='test',attachment=uid,published=True))
assert not any(r['id']==uid for r in api('storage')['candidates'])
expect(409,lambda:api('media/'+uid,method='DELETE'))
path='/media/'+uid+'/display'
recheck=cached(path,True)
assert 'no-store' in client.open(base+path).headers['Cache-Control']
api('media/'+uid,dict(asset,visible=False))
expect(404,lambda:urlopen(recheck))
data+=uuid.uuid4().bytes
unused=upload(b'unused.jpg')
api('media/'+unused['id'],method='DELETE')
assert not any(r['id']==unused['id'] for r in api('storage')['candidates'])
print('PASS duplicate rejection, sizes, protected deletion, hiding and cleanup')

book=api('books',dict(title=uuid.uuid4().hex,description='',planned=2))
chapter=api('chapters',dict(bookId=book,position=1,title='Before',body='Initial text',published=True))
read=base+'/read/'+str(chapter)
page=base+'/books/'+str(book)
assert b'Initial text' in urlopen(read).read()
assert b'Before' in urlopen(page).read()
state=api('chapters/'+str(chapter))
api('chapters',dict(state,title='Edited',body='Updated text'))
assert b'Updated text' in urlopen(read).read()
assert b'Edited' in urlopen(page).read()
api('chapters',dict(api('chapters/'+str(chapter)),published=False))
expect(404,lambda:urlopen(read))
expect(404,lambda:urlopen(page))
print('PASS: edited chapters and removal from publication invalidate cached data')
