// Run from the repository root with Playwright, Chrome and a test site on 18081.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')

async function test(browser){
  const baseURL='http://127.0.0.1:18081'
  const p=await browser.newPage({baseURL})
  const guest=await browser.newPage({baseURL,viewport:{width:375,height:780}})
  const click=text=>p.getByText(text,{exact:true}).first().click()
  const name=randomUUID()
  await p.goto('/admin')
  await p.locator('[name=password]').fill(process.env.ADMIN_PASSWORD)
  await click('Войти')
  await click('Файлы')
  const uploaded=p.waitForResponse(r=>r.url().endsWith('/api/media')&&r.request().method()==='POST')
  await p.locator('.dropzone input').setInputFiles('src/main/resources/static/square.jpg')
  const {id}=await (await uploaded).json()
  const thumb='/media/'+id+'/thumb'
  await p.getByLabel('Название',{exact:true}).fill(name)
  await p.getByLabel('Описание',{exact:true}).fill('Площадь')
  await p.getByLabel('Создано с помощью нейросети').check()
  await p.getByLabel('Кто видит').selectOption('public')
  await click('Сохранить')
  await p.locator('.media-dialog').waitFor({state:'detached'})
  assert.equal((await guest.request.get(thumb)).status(),404)

  await click('Книги')
  await click('+ Новая книга')
  await p.getByLabel('Название книги').fill(name)
  await click('Сохранить книгу')
  await click('+ Добавить главу')
  await p.getByLabel('Название главы').fill(name)
  const editor=p.locator('.manuscript')
  await editor.focus()
  await p.keyboard.type('Test')
  for(const key of ['Shift+Tab','Tab','Tab']){
    await p.keyboard.press(key)
    const result=await p.evaluate(()=>[
      document.activeElement.matches('.manuscript'),getSelection().anchorOffset,
      parseFloat(getComputedStyle(document.querySelector('.manuscript p')).textIndent)>0])
    assert.deepEqual(result,[true,4,key==='Tab'])
  }
  await p.getByRole('button',{name:/Линия/}).click()
  await p.waitForFunction(()=>document.activeElement.matches('.manuscript'))
  await p.keyboard.type('Note')
  assert.equal(await editor.locator('hr[data-line]+p').innerText(),'Note')
  await click('Медиатека')
  await p.locator('.media-dialog .tile').filter({hasText:name}).click()
  await editor.locator('img[src^="/media/"]').waitFor()
  await p.locator('.release select').selectOption('now')
  await click('Опубликовать')
  await p.getByText('Опубликовано.').waitFor()
  assert.equal((await guest.request.get(thumb)).status(),200)
  await guest.goto('/#books')
  await guest.locator('#books ~ a').filter({hasText:name}).first().click()
  await guest.locator('.lit').first().click()
  assert.equal(await guest.locator('article p').first().getAttribute('data-indent'),'yes')
  assert.equal(await guest.locator('article hr[data-line]').count(),1)
  await guest.locator('article .attribution').waitFor()
  await click('Файлы')
  await p.locator('.tile').filter({hasText:name}).click()
  await p.getByLabel('Кто видит').selectOption('private')
  await click('Сохранить')
  await p.locator('.media-dialog').waitFor({state:'detached'})
  assert.equal((await guest.request.get(thumb)).status(),404)
  await guest.reload()
  assert.equal(await guest.locator('article img').count(),0)
  console.log('PASS')
}

chromium.launch({channel:'chrome'}).then(async browser=>{
  try{await test(browser)}finally{await browser.close()}
})
