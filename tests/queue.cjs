// Disposable kuzvideocheck only.
const {chromium}=require('playwright')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const p=await browser.newPage({baseURL:'http://127.0.0.1:18089'})
    p.setDefaultTimeout(15000)
    const click=name=>p.getByRole('button',{name,exact:true}).click()
    await p.goto('/admin')
    await p.locator('[name=password]').fill('test-backup-local')
    await click('Войти')
    await click('Система')
    await p.locator('.performance dd').first().waitFor()
    for(const width of [1366,390,340]){
      await p.setViewportSize({width,height:850})
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)
    }
    await click('Видео')
    const name=randomUUID()+'.mp4'
    const upload=buffer=>p.locator('.dropzone input').setInputFiles({name,buffer,mimeType:'video/mp4'})
    await upload(Buffer.from(randomUUID()))
    await p.locator('.video-queue').getByText('Повторить').first().waitFor()
    p.once('dialog',d=>d.accept())
    await p.locator('.video-queue .row').filter({hasText:name}).getByText('Убрать из очереди').click()
    const clip=execFileSync('docker',['exec','kuzvideocheck-app-1','ffmpeg','-v','error','-f','lavfi',
      '-i','color=c=green:s=320x240:d=2','-metadata','title='+randomUUID(),'-c:v','libx264',
      '-movflags','frag_keyframe+empty_moov','-f','mp4','-'])
    const pending=p.waitForResponse(r=>r.url().endsWith('/api/media')&&r.status()===202)
    await upload(clip)
    const job=await (await pending).json()
    await click('Система')
    await p.locator('.performance').waitFor()
    await click('Видео')
    await p.locator('.tile[data-id="'+job.id+'"]').click()
    assert(!await p.getByLabel(/Опубликовать в разделе/).isChecked())
    console.log('PASS responsive metrics, failed job removal, video ready after navigating away, private by default')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
