"""Requires a disposable kuzvideocheck on localhost:18089."""
from backups import api, base, urlopen, client, Request, root, csrf, json, uuid, wait, zipfile, io
from urllib.error import HTTPError
import time,subprocess
assert '18089' in subprocess.check_output(['docker','port','kuzvideocheck-app-1','8080'],text=True)

def upload(data):
    body=b'--b\r\nContent-Disposition: form-data; name="file"; filename="test.mp4"\r\nContent-Type: video/mp4\r\n\r\n'+data+b'\r\n--b--\r\n'
    result=client.open(Request(root+'media',body,headers={'X-CSRF-TOKEN':csrf,'Content-Type':'multipart/form-data; boundary=b'}))
    assert result.status==202
    return json.load(result)

def until(check):
    for _ in range(90):
        jobs=api('video-jobs')
        if check(jobs):return jobs
        time.sleep(.5)
    raise AssertionError(jobs)

for endpoint in ('performance','video-jobs'):
    assert urlopen(root+endpoint).url.endswith('/login')
bad=uuid.uuid4().bytes
uid=upload(bad)['id']
try:
    upload(bad)
    raise AssertionError('duplicate queued')
except HTTPError as error:
    assert error.code==409
failed=lambda jobs:any(j['state']=='failed' and j['id']==uid for j in jobs)
until(failed)
assert api('performance')['failed']>=1
assert all(m['id']!=uid for m in api('media'))
api('video-jobs/'+uid+'/retry',{})
until(failed)
wait()
api('system/backup',{})
name=wait()['copies'][0]['name']
archive=zipfile.ZipFile(io.BytesIO(client.open(root+'system/download/'+name).read()))
assert archive.read('files/'+uid+'-original')==bad
api('video-jobs/'+uid,method='DELETE')
assert not failed(api('video-jobs'))
assert not api('storage')['missing']
clip=subprocess.check_output(['docker','exec','kuzvideocheck-app-1','ffmpeg','-v','error','-f','lavfi',
    '-i','testsrc2=s=640x360:d=3','-c:v','libx264','-threads','2','-movflags','frag_keyframe+empty_moov','-f','mp4','-'])
ids=[upload(clip+uuid.uuid4().bytes)['id'] for i in range(2)]
def complete(jobs):
    assert sum(j['state']=='processing' for j in jobs)<=1
    assert not any(j['id'] in ids and j['state']=='failed' for j in jobs),jobs
    return not any(j['id'] in ids for j in jobs)
until(complete)
assert len([m for m in api('media') if m['id'] in ids and not m['visible']])==2
for i in range(3):urlopen(base+'/').read()
for _ in range(14):
    report=api('performance')
    if any(s['requests']>=3 and s['cpu'] is not None for s in report['samples']):break
    urlopen(base+'/').read()
    time.sleep(1)
last=report['samples'][-1]
assert report['database']>0 and last['memoryTotal']>last['memoryUsed']>0
assert 0<=last['cpu']<=100 and any(s['averageMs'] is not None for s in report['samples'])
print('PASS: private endpoints, retry, duplicate, backup, deletion, two queued videos, CPU, RAM, database and latency')
