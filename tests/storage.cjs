// Run against kuzstoragecheck after tests/storage.py.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const p=await browser.newPage({baseURL:'http://127.0.0.1:18089'})
    p.setDefaultTimeout(7500)
    const click=name=>p.getByRole('button',{name,exact:true}).click()
    await p.goto('/admin')
    await p.locator('[name=password]').fill('test-backup-local')
    await click('Войти')
    await click('Система')
    await p.locator('.storage').waitFor()
    const csrf=await p.locator('meta[name=csrf]').getAttribute('content')
    const name=randomUUID()
    const response=await p.request.post('/admin/api/media',{headers:{'X-CSRF-TOKEN':csrf},
      multipart:{file:{name:name+'.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 '+name)}}})
    assert(response.ok())
    await click('Проверить файлы')
    const row=p.locator('.storage-file').filter({hasText:name})
    await row.waitFor()
    for(const width of [1366,390,340]){
      await p.setViewportSize({width,height:850})
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)
    }
    p.once('dialog',d=>d.dismiss())
    await row.getByText('Удалить').click()
    assert(await row.isVisible())
    p.once('dialog',d=>d.accept())
    await row.getByText('Удалить').click()
    await row.waitFor({state:'detached'})
    await p.getByText('Проверить заново').waitFor()
    console.log('PASS desktop and mobile storage report, cancel, delete and refresh')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
