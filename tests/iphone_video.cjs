// Run only with disposable kuzsafaricheck on 18089, WebKit and Chrome installed.
const {webkit,chromium,devices}=require('playwright')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const baseURL='http://127.0.0.1:18089'
const app='kuzsafaricheck-app-1'
assert(execFileSync('docker',['port',app,'8080']).toString().includes('18089'))
async function test(browser){
  const admin=await browser.newPage({baseURL})
  await admin.goto('/admin')
  await admin.locator('[name=password]').fill('test-backup-local')
  await admin.getByText('Войти',{exact:true}).click()
  const token=await admin.locator('meta[name=csrf]').getAttribute('content')
  const headers={'X-CSRF-TOKEN':token}
  const clip=execFileSync('docker',['exec',app,'ffmpeg','-v','error','-f','lavfi','-i','testsrc2=s=360x640:r=24:d=9',
    '-f','lavfi','-i','anullsrc=r=44100:cl=stereo','-shortest','-metadata','title='+randomUUID(),
    '-c:v','libx264','-threads','2','-c:a','aac','-movflags','frag_keyframe+empty_moov','-f','mp4','-'],{maxBuffer:10000000})
  const upload=await admin.request.post('/admin/api/media',{headers,multipart:{
    file:{name:'vertical.mp4',mimeType:'video/mp4',buffer:clip}}})
  assert.equal(upload.status(),202)
  const {id}=await upload.json()
  let asset
  for(let i=0;i<60&&!asset;i++){
    await admin.waitForTimeout(500)
    asset=(await (await admin.request.get('/admin/api/media')).json()).find(f=>f.id===id)
  }
  assert(asset)
  async function publish(visible){
    const res=await admin.request.post('/admin/api/media/'+id,{headers,data:{...asset,visible,listed:visible,ai:true,description:'Test'}})
    assert.equal(res.status(),200)
  }
  const guest=await browser.newPage({baseURL})
  const url='/media/'+id+'/stream'
  await publish(true)
  for(const path of [url,url+'.mp4']){
    const head=await guest.request.head(path)
    const length=Number(head.headers()['content-length'])
    assert(length>1024)
    for(const range of ['0-1','-2','500-501',(length-2)+'-']){
      const res=await guest.request.get(path,{headers:{Range:'bytes='+range,'If-None-Match':'"'+id+'-stream"'}})
      assert.equal(res.status(),206)
      assert.equal(res.headers()['content-type'],'video/mp4')
      assert.equal((await res.body()).length,2)
      assert(res.headers()['content-range'].endsWith('/'+length))
    }
    const res=await guest.request.get(path,{headers:{Range:'bytes='+length+'-'}})
    assert.equal(res.status(),416)
    assert.equal((await res.body()).length,0)
    console.log(path,'PASS 206 and empty 416')
  }
  const wk=await webkit.launch()
  try{
    for(const engine of [wk,browser]){
      const page=await engine.newPage({baseURL,...devices['iPhone 13']})
      page.setDefaultTimeout(10000)
      await page.goto('/videos/'+id)
      const video=page.locator('video')
      assert.equal(await page.locator('.open-video').getAttribute('href'),url+'.mp4')
      assert(await video.evaluate(v=>v.playsInline&&v.controls))
      // iOS exposes a central play button. Chromium mobile uses the lower left control.
      if(engine===wk)await video.tap()
      else{
        await page.waitForFunction(()=>document.querySelector('video').readyState>=1)
        const bounds=await video.boundingBox()
        await video.tap({position:{x:22,y:bounds.height-30}})
      }
      await page.waitForFunction(()=>document.querySelector('video').currentTime>.2)
      await video.evaluate(v=>v.currentTime=5)
      await page.waitForFunction(()=>document.querySelector('video').currentTime>5.3)
      console.log(engine.browserType().name(),'PASS tap and seek')
      await page.close()
    }
  }finally{await wk.close();await publish(false)}
  for(const path of [url,url+'.mp4'])assert.equal((await guest.request.get(path,{headers:{Range:'bytes=0-1'}})).status(),404)
  console.log('PASS hidden video')
}
;(async()=>{const browser=await chromium.launch({channel:'chrome'})
  try{await test(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
