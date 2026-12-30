// Run from the repository root with Playwright, Chrome and the test Compose project on 18081.
const {chromium}=require('playwright'),assert=require('node:assert'),fs=require('fs')
;(async()=>{
let browser=await chromium.launch({channel:'chrome'})
try{
const base='http://127.0.0.1:18081'
const p=await browser.newPage({baseURL:base})
p.setDefaultTimeout(8000)
p.on('pageerror',e=>console.log(e.message))
p.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url())})
const click=t=>p.getByText(t,{exact:true}).first().click()
await p.goto('/admin')
await p.locator('[name=password]').fill(process.env.ADMIN_PASSWORD)
await click('Войти')

const token=await p.locator('meta[name=csrf]').getAttribute('content')
async function api(path,data,status=200){
  const res=await p.request.fetch('/admin/api/'+path,{method:data?'POST':'GET',headers:{'X-CSRF-TOKEN':token},data})
  assert.equal(res.status(),status,await res.text())
  return res.json()
}
const key=Date.now().toString().slice(-7)

const guest=await browser.newPage({baseURL:base})
guest.setDefaultTimeout(8000)
const origin=process.env.PUBLIC_URL||base
const rss=async()=>{
  const response=await guest.request.get('/rss.xml')
  assert.equal(response.status(),200)
  assert(response.headers()['content-type'].startsWith('application/rss+xml'))
  return guest.evaluate(text=>{
    const xml=new DOMParser().parseFromString(text,'application/xml')
    if(xml.querySelector('parsererror')||xml.documentElement.getAttribute('version')!=='2.0')throw Error('RSS XML')
    return Array.from(xml.querySelectorAll('item'),item=>Object.fromEntries(
      Array.from(item.children,node=>[node.tagName,node.textContent])))
  },await response.text())
}
const bookId=await api('books',{title:'Пока ты полезен',description:'Описание книги',planned:40})
const title='Телефонный звонок & первое письмо'
const teaser='Вечер в Цюрихе. Пустая площадь и одно окно.'
const id=await api('chapters',{title,bookId,position:1,body:'Секрет сюжета '+key,teaser,published:true})
const draft=await api('chapters',{title:'Не показывать '+key,bookId,position:2,body:'Текст',scheduledAt:'2099-12-30T12:00'})
const post=await api('posts',{title:'Запись <тест> & '+key,kind:'Заметка',body:'Текст заметки',published:true})
await guest.goto('/')
assert.equal(await guest.locator('link[type="application/rss+xml"]').getAttribute('href'),origin+'/rss.xml')
assert.equal((await guest.request.get('/cards/read/'+draft+'.jpg')).status(),404)
async function card(path,description,save=false){
  const res=await guest.goto(path)
  assert.equal(res.status(),200,path)
  const meta=async key=>guest.locator('meta[property="og:'+key+'"]').getAttribute('content')
  assert.equal(await meta('url'),origin+path)
  assert.equal(await meta('description'),description)
  assert.equal(await meta('image'),origin+'/cards'+path+'.jpg')
  if(origin.startsWith('https://')){
    const tg=new URL(await guest.getByText('Telegram',{exact:true}).getAttribute('href'))
    const vk=new URL(await guest.getByText('ВКонтакте',{exact:true}).getAttribute('href'))
    assert.equal(tg.searchParams.get('url'),origin+path)
    assert.equal(vk.searchParams.get('url'),origin+path)
    assert.equal(tg.searchParams.get('text'),await meta('title'))
  }
  const pic=await guest.request.get('/cards'+path+'.jpg')
  assert.equal(pic.status(),200)
  const data=await pic.body()
  if(save&&process.argv[3])fs.writeFileSync(process.argv[3],data)
  const dimensions=await guest.evaluate(async encoded=>{
    const image=new Image()
    image.src='data:image/jpeg;base64,'+encoded
    await image.decode()
    return [image.naturalWidth,image.naturalHeight]
  },data.toString('base64'))
  assert.deepEqual(dimensions,[1200,630])
}
await card('/read/'+id,teaser,true)
await card('/news/'+post,'Текст заметки')
let feed=await rss()
const entry=feed.find(e=>e.link===origin+'/read/'+id)
assert.equal(entry.guid,entry.link)
assert.equal(entry.description,teaser)
assert(entry.title.includes(title))
assert(!JSON.stringify(feed).includes('Секрет сюжета '+key))
assert(!JSON.stringify(feed).includes('Не показывать '+key))
assert(!isNaN(Date.parse(entry.pubDate)))
await api('chapters',{...await api('chapters/'+id),title:'Исправленная глава'})
assert.equal((await rss()).filter(e=>e.guid===entry.guid).length,1)
await api('chapters',{...await api('chapters/'+id),published:false})
assert(!(await rss()).some(e=>e.guid===entry.guid))
assert.equal((await guest.request.get('/cards/read/'+id+'.jpg')).status(),404)
console.log('PASS RSS and cards')
if(process.argv[2]){
  await click('Видео')
  const response=p.waitForResponse(r=>r.url().endsWith('/api/media')&&r.request().method()==='POST')
  await p.locator('.dropzone input').setInputFiles(process.argv[2])
  const file=await (await response).json()
  const path='/videos/'+file.id
  assert.equal((await guest.request.get(path)).status(),404)
  await p.getByLabel('Название',{exact:true}).fill('Трейлер '+key)
  await p.getByLabel('Описание',{exact:true}).fill('Пробный ролик')
  await p.getByLabel('Источник и лицензия').fill('Архив автора')
  await p.getByLabel(/Опубликовать в разделе/).check()
  await click('Сохранить')
  await p.locator('.media-dialog').waitFor({state:'detached'})
  await guest.goto('/videos')
  assert.equal(await guest.locator('a[href="'+path+'"]').count(),1)
  await card(path,'Пробный ролик')
  if(process.argv[4])fs.writeFileSync(process.argv[4],await (await guest.request.get('/cards'+path+'.jpg')).body())
  assert((await rss()).some(e=>e.link===origin+path))
  const stream=await guest.request.get('/media/'+file.id+'/stream',{headers:{Range:'bytes=0-63'}})
  assert.equal(stream.status(),206)
  await guest.locator('video').evaluate(async el=>{el.muted=true;await el.play()})
  await guest.waitForFunction(()=>document.querySelector('video').currentTime>0)
  await p.locator('.tile').filter({hasText:key}).first().click()
  await p.getByLabel('Кто видит').selectOption('private')
  await click('Сохранить')
  await p.locator('.media-dialog').waitFor({state:'detached'})
  assert.equal((await guest.request.get(path)).status(),404)
  assert.equal((await guest.request.get('/cards'+path+'.jpg')).status(),404)
  assert.equal((await guest.request.get('/media/'+file.id+'/stream')).status(),404)
  assert(!(await rss()).some(e=>e.link===origin+path))
  console.log('PASS video listing, player and privacy')
}
}finally{await browser.close()}
})()
