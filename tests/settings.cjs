/* Only for the disposable booksrestorecheck project on 18089. */
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const p=await browser.newPage({baseURL:'http://127.0.0.1:18089'})
    p.setDefaultTimeout(7000)
    const click=name=>p.getByRole('button',{name,exact:true}).click()
    const save=async()=>{
      await click('Сохранить настройки')
      await p.getByText('Настройки сохранены.').waitFor()
    }
    await p.goto('/admin')
    await p.locator('[name=password]').fill('test-backup-local')
    await click('Войти')
    await click('Настройки')
    await p.getByLabel('Имя автора').fill('Автор проверки')
    await p.getByLabel('Название сайта').fill('Мои книги')
    await p.getByLabel('Коротко о себе').fill('Текст <b>проверки</b>')
    await p.getByLabel('Публичная почта').fill('author@example.com')
    const rows=p.locator('.social-entry')
    while(await rows.count())await rows.first().getByText('Удалить').click()
    for(const [label,url] of [['Telegram','https://t.me/example'],['ВКонтакте','https://vk.com/example'],['Скрыто','https://example.com/hidden']]){
      await click('+ Добавить ссылку')
      await rows.last().getByLabel('Подпись').fill(label)
      await rows.last().getByLabel('Адрес').fill(url)
    }
    await rows.last().getByRole('checkbox').uncheck()
    await rows.nth(1).getByText('↑ Выше').click()
    await p.setViewportSize({width:390,height:850})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await save()
    await p.reload()
    await click('Настройки')
    assert.equal(await rows.first().getByLabel('Подпись').inputValue(),'ВКонтакте')
    const bad=await p.evaluate(async()=>{
      const profile=await (await fetch('/admin/api/settings')).json()
      profile.author='Invalid'
      profile.links[0].url='javascript:alert(1)'
      return (await fetch('/admin/api/settings',{method:'POST',headers:{'Content-Type':'application/json',
        'X-CSRF-TOKEN':document.querySelector('meta[name=csrf]').content},body:JSON.stringify(profile)})).status
    })
    assert.equal(bad,400)
    for(const url of ['/','/news','/videos']){
      assert.equal((await p.goto(url)).status(),200)
      if(url==='/')assert.equal(await p.title(),'Мои книги')
      assert.equal(await p.locator('footer strong').textContent(),'Автор проверки')
      assert.deepEqual(await p.locator('footer a').allTextContents(),['ВКонтакте','Telegram','author@example.com'])
      assert.equal(await p.locator('footer p').textContent(),'Текст <b>проверки</b>')
      assert(!(await p.content()).includes('example.com/hidden'))
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    console.log('Settings, mobile layout, order, hidden links and validation OK')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
