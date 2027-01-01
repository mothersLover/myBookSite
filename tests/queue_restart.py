"""Restart only the dedicated local video test container during transcoding."""
import subprocess,time,uuid,importlib
import backups as site

container='kuzvideocheck-app-1'
assert '18089' in subprocess.check_output(['docker','port',container,'8080'],text=True)
clip=subprocess.check_output(['docker','exec',container,'ffmpeg','-v','error','-f','lavfi',
    '-i','color=c=red:s=1280x720:d=18','-metadata','title='+uuid.uuid4().hex,
    '-c:v','libx264','-preset','ultrafast','-threads','2','-movflags','frag_keyframe+empty_moov','-f','mp4','-'])
job=site.api('media',b'--b\r\nContent-Disposition: form-data; name="file"; filename="restart.mp4"\r\n'
    b'Content-Type: video/mp4\r\n\r\n'+clip+b'\r\n--b--\r\n','multipart/form-data; boundary=b')
uid=job['id']
for _ in range(60):
    if any(v['id']==uid and v['state']=='processing' for v in site.api('video-jobs')):break
    time.sleep(.1)
else:raise AssertionError('No active job')
subprocess.run(['docker','restart','--time','2',container],check=True)
for _ in range(45):
    try:
        if site.urlopen(site.base+'/login',timeout=2).status==200:break
    except OSError:pass
    time.sleep(1)
importlib.reload(site)
for _ in range(90):
    results=[m for m in site.api('media') if m['id']==uid]
    if results:break
    time.sleep(1)
assert len(results)==1 and not results[0]['visible']
assert not any(v['id']==uid for v in site.api('video-jobs'))
assert site.client.open(site.base+'/media/'+uid+'/original').read()==clip
print('PASS: interrupted job recovered once, original preserved, video private')
