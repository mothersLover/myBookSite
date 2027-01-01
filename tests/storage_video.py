"""Run only with the disposable kuzvideocheck app on localhost:18089."""
from backups import api, base, urlopen, Request, client, root, wait, uuid, io, zipfile
import subprocess
from urllib.error import HTTPError

def inside(*args):
    return subprocess.check_output(['docker','exec','kuzvideocheck-app-1',*args])

assert '18089' in subprocess.check_output(['docker','port','kuzvideocheck-app-1','8080'],text=True)
clip=inside('ffmpeg','-v','error','-f','lavfi','-i','color=c=blue:s=320x240:d=1',
            '-metadata','title='+uuid.uuid4().hex,'-c:v','libx264','-movflags','frag_keyframe+empty_moov','-f','mp4','-')
asset=api('media',b'--boundary\r\nContent-Disposition: form-data; name="file"; filename="clip.mp4"\r\n'
    b'Content-Type: video/mp4\r\n\r\n'+clip+b'\r\n--boundary--\r\n','multipart/form-data; boundary=boundary')
uid=asset['id']
import time
for _ in range(60):
    results=[m for m in api('media') if m['id']==uid]
    if results:
        asset=results[0]
        break
    time.sleep(.5)
assert not asset['archived']
api('media/'+uid,dict(asset,visible=True,listed=True,ai=True,description='test'))
stream=base+'/media/'+uid+'/stream'
def play():
    result=urlopen(Request(stream,headers={'Range':'bytes=0-63'}))
    assert result.status==206 and len(result.read())==64
play()
wait()
api('system/backup',{})
name=wait()['copies'][0]['name']
try:
    api('media/'+uid+'/archive',dict(archive=name,confirmation='ОРИГИНАЛ'))
    raise AssertionError('Offload must require Yandex verification')
except HTTPError as e:
    assert e.code==409
assert client.open(base+'/media/'+uid+'/original').read()==clip

# Model a previously offloaded fixture, keeping its original in the temporary directory.
inside('mv','/files/'+uid+'-original','/tmp/'+uid+'-original')
inside('sh','-c','printf "%s\\n" "$1" > "/files/$2-archived"','sh',name,uid)
assert next(v for v in api('storage')['videos'] if v['id']==uid)['archive']==name
api('system/backup',{})
second=wait()['copies'][0]['name']
archive=zipfile.ZipFile(io.BytesIO(client.open(root+'system/download/'+second).read()))
assert 'files/'+uid+'-archived' in archive.namelist() and 'files/'+uid+'-original' not in archive.namelist()
api('system/restore',dict(name=second,confirmation='ВОССТАНОВИТЬ'))
wait()
play()
assert next(m for m in api('media') if m['id']==uid)['archived']
assert urlopen(base+'/cards/videos/'+uid+'.jpg').status==200
api('system/restore',dict(name=name,confirmation='ВОССТАНОВИТЬ'))
wait()
assert client.open(base+'/media/'+uid+'/original').read()==clip
print('PASS: range requests, offload refusal without cloud, archived references, card, restore with and without original')
