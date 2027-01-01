// Run on the disposable kuzsocialcheck app only.
const {chromium}=require('playwright')
const {randomUUID}=require('node:crypto')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const baseURL='http://127.0.0.1:18089'
    const p=await browser.newPage({baseURL})
    p.setDefaultTimeout(7500)
    const click=name=>p.getByRole('button',{name,exact:true}).click()
    await p.goto('/admin')
    await p.locator('[name=password]').fill('test-backup-local')
    await click('Войти')
    await click('Автопубликация')
    await p.getByText('Журнал отправки').waitFor()
    assert.equal(await p.locator('.social input:checked').count(),0)
    for(const width of [1366,390,340]){
      await p.setViewportSize({width,height:820})
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'social overflow '+width)
    }
    const token=await p.locator('meta[name=csrf]').getAttribute('content')
    const headers={'X-CSRF-TOKEN':token}
    const files=[]
    for(let i=0;i<3;i++){
      const name=randomUUID()+'.pdf'
      const asset=await (await p.request.post('/admin/api/media',{headers,multipart:{
        file:{name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 '+name)}}})).json()
      if(i!==2)assert((await p.request.post('/admin/api/media/'+asset.id,{headers,data:{...asset,visible:true}})).ok())
      files.push(asset.id)
    }
    await click('Новости и заметки')
    await click('+ Новая запись')
    await click('Выбрать файлы')
    for(const id of files)await p.locator('.tile[data-id="'+id+'"]').click()
    await click('Готово · 3')
    await click('Вверх 2')
    await p.locator('.post-files .chosen').last().getByText('Доступ и подпись').click()
    assert.equal(await p.getByLabel('Кто видит').inputValue(),'private')
    await p.locator('.media-dialog').getByText('Сохранить',{exact:true}).click()
    await p.locator('.media-dialog').waitFor({state:'detached'})
    const title='News '+randomUUID()
    await p.getByLabel('Название записи').fill(title)
    await p.getByLabel('Текст',{exact:true}).fill('Public test')
    await p.getByLabel('Когда выпустить').selectOption('now')
    const posted=p.waitForResponse(r=>r.url().endsWith('/api/posts')&&r.request().method()==='POST')
    await click('Опубликовать')
    const id=await (await posted).json()
    const guest=await browser.newPage({baseURL})
    await guest.goto('/news/'+id)
    assert.deepEqual(await guest.locator('.attachment a').evaluateAll(a=>a.map(x=>x.pathname)),
      [files[1],files[0]].map(x=>'/media/'+x+'/original'))
    assert(!(await guest.content()).includes(files[2]))
    assert.equal((await p.request.delete('/admin/api/media/'+files[0],{headers})).status(),409)
    await p.locator('.entry').filter({hasText:title}).getByText('Изменить').click()
    await p.locator('.post-files .chosen').nth(2).waitFor()
    await p.locator('.post-files .chosen').nth(1).getByText('Убрать').click()
    await click('Обновить на сайте')
    await p.locator('.entry').filter({hasText:title}).waitFor()
    assert.equal((await p.request.delete('/admin/api/media/'+files[0],{headers})).status(),200)
    console.log('PASS channels off, responsive settings, three files, reordering, privacy, edit and usage checks')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
