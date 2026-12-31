// Run on the disposable booksseocheck site (port 18081).
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const baseURL='http://127.0.0.1:18081'
const origin=process.env.PUBLIC_URL||baseURL

async function test(browser){
  const guest=await browser.newPage({baseURL})
  const admin=await browser.newPage({baseURL})
  const robots=await guest.request.get('/robots.txt')
  assert.match(robots.headers()['content-type'],/^text\/plain/)
  const rules=await robots.text()
  assert(rules.includes('Sitemap: '+origin+'/sitemap.xml'))
  assert(rules.includes('Disallow: /admin/'))
  async function sitemap(){
    const res=await guest.request.get('/sitemap.xml',{maxRedirects:0})
    assert.equal(res.status(),200)
    assert.match(res.headers()['content-type'],/^application\/xml/)
    const urls=await guest.evaluate(xml=>{
      const doc=new DOMParser().parseFromString(xml,'application/xml')
      if(doc.documentElement.namespaceURI!=='http://www.sitemaps.org/schemas/sitemap/0.9'||
        doc.documentElement.localName!=='urlset')throw Error('Invalid sitemap')
      return Array.from(doc.querySelectorAll('url > loc'),n=>n.textContent)
    },await res.text())
    assert.equal(new Set(urls).size,urls.length)
    for(const url of urls){
      assert.equal(new URL(url).origin,origin)
      assert.match(url.slice(origin.length),/^\/(?:(?:news|videos)(?:\/[\da-f-]+)?|(?:books|cycles|read)\/\d+)?$/)
    }
    return urls.map(url=>url.slice(origin.length))
  }
  async function meta(path,params=''){
    assert.equal((await guest.goto(path+params)).status(),200,path)
    assert.equal(await guest.locator('link[rel=canonical]').getAttribute('href'),origin+path)
    const desc=await guest.locator('meta[name=description]').getAttribute('content')
    assert(desc.trim())
    return desc
  }
  const before=await sitemap()
  for(const path of ['/','/news','/videos']){
    assert(before.includes(path))
    await meta(path)
  }
  await admin.goto('/admin')
  await admin.locator('[name=password]').fill(process.env.ADMIN_PASSWORD)
  await admin.getByText('Войти').click()
  const token=await admin.locator('meta[name=csrf]').getAttribute('content')
  const api=async(path,data)=>{
    const res=await admin.request.fetch('/admin/api/'+path,{method:data?'POST':'GET',headers:{'X-CSRF-TOKEN':token},data})
    assert.equal(res.status(),200,path)
    return res.json()
  }
  const title='Книга & «Снег»'
  const book=await api('books',{title,description:'Зима   в Лондоне.\nНачало & конец.',planned:3})
  const cycle=await api('cycles',{title:'Серия',description:'',visible:true,volumes:[{bookId:book,announcement:'hidden'}]})
  const chapter={bookId:book,title:'Вечер',body:'SECRET',position:1}
  const id=await api('chapters',chapter)
  await api('chapters',{...chapter,position:2,scheduledAt:'2099-12-01T10:00'})
  const post=await api('posts',{kind:'Новость',title:'Тест',body:'Событие'})
  assert.deepEqual(await sitemap(),before)
  await admin.goto('/admin/preview/'+id)
  assert.match(await admin.locator('meta[name=robots]').getAttribute('content'),/noindex/)
  assert.equal(await admin.locator('link[rel=canonical]').count(),0)
  await api('chapters',{...await api('chapters/'+id),published:true})
  await api('posts',{...await api('posts/'+post),published:true})
  const added=['/books/'+book,'/read/'+id,'/cycles/'+cycle,'/news/'+post]
  assert.deepEqual((await sitemap()).sort(),[...before,...added].sort())
  assert.equal(await meta(added[0],'?ref=test'),'Зима в Лондоне. Начало & конец.')
  assert((await guest.title()).includes(title))
  const fallback=await meta(added[1])
  assert(fallback.includes(title)&&fallback.includes('Вечер')&&!fallback.includes('SECRET'))
  await meta(added[2],'?book='+book)
  await meta(added[3])
  const teaser='Тест "кавычек" & <описания>'
  await api('chapters',{...await api('chapters/'+id),teaser})
  assert.equal(await meta(added[1]),teaser)
  assert.equal(await guest.locator('meta[property="og:description"]').getAttribute('content'),teaser)
  await api('books',{id:book,title,description:'Зима ❄️ '.repeat(60),planned:3})
  const shortened=await meta(added[0])
  assert(Array.from(shortened).length<=200&&shortened.endsWith('…'))
  await api('books',{id:book,title,description:'',planned:3})
  assert((await meta(added[0])).includes(title))
  await api('chapters',{...await api('chapters/'+id),published:false})
  await api('posts',{...await api('posts/'+post),published:false})
  assert.deepEqual(await sitemap(),before)
  console.log('PASS robots, sitemap, public visibility, metadata, escaping and canonical links')
}
chromium.launch({channel:'chrome'}).then(async browser=>{
  try{await test(browser)}finally{await browser.close()}
})
