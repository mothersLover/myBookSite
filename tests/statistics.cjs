// Run against kuzstatscheck after tests/statistics.py.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const baseURL='http://127.0.0.1:18089'
    const p=await browser.newPage({baseURL})
    p.setDefaultTimeout(9000)
    const click=name=>p.getByRole('button',{name,exact:true}).click()
    await p.goto('/admin')
    await p.locator('[name=password]').fill('test-backup-local')
    await click('Войти')
    await click('Статистика')
    await p.getByText('До какой главы дошли').waitFor()
    for(const days of [1,30,365,7]){
      await p.getByLabel('Период статистики').selectOption(String(days))
      await p.locator('.trend').waitFor()
    }
    for(const width of [1366,390]){
      await p.setViewportSize({width,height:850})
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    await click('Система')
    await p.getByText('Подключить Диск',{exact:true}).click()
    await p.getByLabel('OAuth-токен').fill('bad')
    await click('Проверить и сохранить')
    await p.getByText(/Не удалось подключить/).waitFor()
    assert.equal(await p.getByLabel('OAuth-токен').inputValue(),'')
    const guest=await browser.newPage({baseURL})
    const events=[]
    guest.on('request',req=>{if(req.url().endsWith('/visit'))events.push(req.postDataJSON())})
    await guest.goto('/read/1')
    assert.equal(events.length,0)
    // Test the user path separately from automated-browser exclusion.
    await guest.route('**/stats.js',async route=>{
      const response=await route.fetch()
      await route.fulfill({response,body:(await response.text()).replace('||navigator.webdriver','')})
    })
    await guest.reload()
    await guest.goto('/books/1')
    assert.equal(events.length,2)
    assert.equal(events[0].visitor,events[1].visitor)
    await guest.locator('#stats-options summary').click()
    await guest.locator('#stats-enabled').uncheck()
    await guest.waitForFunction(()=>localStorage.getItem('stats-disabled')==='1')
    await guest.goto('/')
    assert.equal(events.length,2)
    console.log('PASS statistics desktop/mobile, periods, token UI, automation, ID and opt-out')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
