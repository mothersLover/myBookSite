// Run only on the disposable booksaccesscheck project. Creates sample content and a backup.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const baseURL='http://127.0.0.1:18081'

async function test(browser){
  const admin=await browser.newPage({baseURL})
  const guest=await browser.newPage({baseURL})
  const errors=[]
  for(const page of [admin,guest]){
    page.setDefaultTimeout(8000)
    page.on('pageerror',err=>errors.push(err.message))
    page.on('console',msg=>{if(/Content Security Policy/i.test(msg.text()))errors.push(msg.text())})
  }
  async function restricted(page,url){
    const res=await page.request.get(url,{maxRedirects:0})
    assert.equal(res.status(),302,url)
    assert.equal(new URL(res.headers().location,baseURL).pathname,'/login')
  }
  async function status(page,url,expected){
    const res=await page.request.get(url,{maxRedirects:0})
    assert.equal(res.status(),expected,url)
    return res
  }
  await admin.goto('/admin')
  await admin.locator('[name=password]').fill(process.env.ADMIN_PASSWORD)
  await admin.getByText('Войти').click()
  await admin.getByRole('button',{name:'Система'}).waitFor()
  const token=await admin.locator('meta[name=csrf]').getAttribute('content')
  async function api(path,data,multipart){
    const res=await admin.request.fetch('/admin/api/'+path,{
      method:data||multipart?'POST':'GET',headers:{'X-CSRF-TOKEN':token},data,multipart,maxRedirects:0})
    assert.equal(res.status(),200,path)
    return res.json()
  }
  const marker=randomUUID()
  const book=await api('books',{title:marker,description:'',planned:2})
  const draft=await api('chapters',{bookId:book,position:1,title:marker,body:marker})
  const later=await api('chapters',{bookId:book,position:2,title:marker,body:marker,scheduledAt:'2099-12-01T10:00'})
  const note=await api('posts',{kind:'Заметка',title:marker,body:marker})
  const file={name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n'+marker)}
  await api('books/'+book+'/files/pdf',undefined,{file})
  const pdf='/books/'+book+'/download/pdf'
  const asset=await api('media',undefined,{file})
  const original='/media/'+asset.id+'/original'
  const post=await api('posts',{kind:'Новость',title:'Public',body:'Public',attachment:asset.id,published:true})
  const preview='/admin/preview/'+draft
  await api('system/backup',{})
  let system
  for(let i=0;i<60;i++){
    system=await api('system/status')
    if(!system.job)break
    await new Promise(resolve=>setTimeout(resolve,250))
  }
  assert(!system.job&&!system.error&&system.copies.length)
  const archive='/admin/api/system/download/'+system.copies[0].name
  for(const url of ['/admin','/admin.js',preview,'/admin/api/settings','/admin/api/books',
    '/admin/api/chapters/'+draft,'/admin/api/chapters/'+draft+'/versions','/admin/api/posts/'+note,
    '/admin/api/media','/admin/api/system/status',archive]){
    await restricted(guest,url)
    const result=await status(admin,url,200)
    assert.match(result.headers()['cache-control'],/no-store/)
  }
  const settings=await api('settings')
  // A login form token belongs to the guest session and confers no author permissions.
  await guest.goto('/login')
  const guestToken=await guest.locator('[name=_csrf]').inputValue()
  const denied=await guest.request.post('/admin/api/settings',{data:{...settings,author:marker},
    headers:{'X-CSRF-TOKEN':guestToken},maxRedirects:0})
  assert.equal(denied.status(),302)
  assert.equal(new URL(denied.headers().location,baseURL).pathname,'/login')
  for(const page of [guest,admin]){
    const res=await page.request.post('/admin/api/settings',{data:{...settings,author:marker},maxRedirects:0})
    assert.equal(res.status(),403)
  }
  assert.deepEqual(await api('settings'),settings)
  for(const url of ['/','/news','/videos','/rss.xml','/news/'+post]){
    const res=await status(guest,url,200)
    assert(!(await res.text()).includes(marker),url)
  }
  for(const url of ['/books/'+book,pdf,original,'/news/'+note,'/cards/news/'+note+'.jpg',
    ...[draft,later].flatMap(id=>['/read/'+id,'/cards/read/'+id+'.jpg'])])await status(guest,url,404)
  await status(admin,original,200)
  await admin.goto(preview)
  assert((await admin.locator('article').textContent()).includes(marker))
  await api('media/'+asset.id,{...asset,visible:true})
  await status(guest,original,200)
  await api('posts',{...await api('posts/'+post),published:false})
  await status(guest,original,404)
  await api('chapters',{...await api('chapters/'+draft),published:true})
  await status(guest,pdf,200)
  await guest.goto('/read/'+draft)
  await guest.locator('#theme').click()
  await guest.reload()
  await guest.locator('body.night').waitFor()
  await status(guest,'/read/'+later,404)
  await api('chapters',{...await api('chapters/'+draft),published:false})
  await status(guest,pdf,404)
  await status(guest,'/read/'+draft,404)
  await admin.goto('/admin')
  await admin.getByRole('button',{name:'Книги',exact:true}).click()
  await admin.getByRole('button',{name:'+ Новая книга'}).click()
  await admin.getByLabel('Название книги').fill(randomUUID())
  await admin.getByRole('button',{name:'Сохранить книгу'}).click()
  await admin.getByRole('button',{name:'+ Добавить главу'}).click()
  await admin.locator('input[accept=".docx"]').setInputFiles('frontend/node_modules/mammoth/test/test-data/tiny-picture.docx')
  await admin.locator('.manuscript img[src^="data:image"]').waitFor()
  await admin.getByRole('button',{name:'Сохранить черновик'}).click()
  await admin.getByText('Черновик сохранён.').waitFor()
  await admin.getByRole('button',{name:'Выйти'}).click()
  await admin.waitForURL(baseURL+'/')
  for(const url of [preview,archive,'/admin/api/books'])await restricted(admin,url)
  await status(admin,original,404)
  assert.deepEqual(errors,[])
  console.log('PASS guest, admin, CSRF, preview, publication, revocation, backup, logout and CSP')
}
chromium.launch({channel:'chrome'}).then(async browser=>{
  try{await test(browser)}finally{await browser.close()}
})
