// Run on the disposable booksseocheck site (port 18081).
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const baseURL='http://127.0.0.1:18081'
const origin=process.env.PUBLIC_URL||baseURL

async function test(browser){
  const guest=await browser.newPage({baseURL})
  const admin=await browser.newPage({baseURL})
  const selector='head script[type="application/ld+json"]'
  async function graph(){
    const raw=await guest.locator(selector).textContent()
    assert(!raw.includes('<')&&!raw.includes('SECRET'))
    const doc=JSON.parse(raw)
    assert.equal(doc['@context'],'https://schema.org')
    return Object.fromEntries(doc['@graph'].map(node=>[node['@type'],node]))
  }
  async function trail(paths){
    const crumbs=(await graph()).BreadcrumbList.itemListElement
    assert.deepEqual(crumbs.map(c=>c.item),paths.map(path=>origin+path))
    crumbs.forEach((c,i)=>{
      assert.equal(c['@type'],'ListItem')
      assert.equal(c.position,i+1)
      assert(c.name)
    })
  }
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
    if(path!=='/')await trail(['/',path])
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
  const settings=await api('settings')
  const bio='Автор & «Снег» </script> зимой'
  await api('settings',{...settings,author:'Автор',bio,links:[
    {label:'Telegram',url:'https://t.me/author',visible:true},
    {label:'VK',url:'https://vk.com/SECRET',visible:false}
  ]})
  const title='Книга & «Снег»'
  const book=await api('books',{title,description:'Зима   в Лондоне.\nНачало & конец.',planned:3})
  const cycle=await api('cycles',{title:'Серия',description:'',visible:true,volumes:[{bookId:book,announcement:'hidden'}]})
  const chapter={bookId:book,title:'Вечер',body:'SECRET',position:1}
  const id=await api('chapters',chapter)
  await api('chapters',{...chapter,title:'SECRET',position:2,scheduledAt:'2099-12-01T10:00'})
  const post=await api('posts',{kind:'Новость',title:'Тест',body:'Событие'})
  assert.deepEqual(await sitemap(),before)
  await admin.goto('/admin/preview/'+id)
  assert.equal(await admin.locator(selector).count(),0)
  assert.match(await admin.locator('meta[name=robots]').getAttribute('content'),/noindex/)
  assert.equal(await admin.locator('link[rel=canonical]').count(),0)
  await api('chapters',{...await api('chapters/'+id),published:true})
  await api('posts',{...await api('posts/'+post),published:true})
  const added=['/books/'+book,'/read/'+id,'/cycles/'+cycle,'/news/'+post]
  await api('settings',{...await api('settings'),featured:book})
  await meta('/')
  const home=await graph()
  assert.equal(home.Person.name,'Автор')
  assert.equal(home.Person.description,bio)
  assert.deepEqual(home.Person.sameAs,['https://t.me/author'])
  assert.equal(home.Book.name,title)
  assert.equal(home.Book.author['@id'],home.Person['@id'])
  assert(!home.BreadcrumbList)
  assert.deepEqual((await sitemap()).sort(),[...before,...added].sort())
  assert.equal(await meta(added[0],'?ref=test'),'Зима в Лондоне. Начало & конец.')
  assert((await guest.title()).includes(title))
  const detail=await graph()
  assert.equal(detail.Book.hasPart.length,1)
  assert.equal(detail.Book.hasPart[0].url,origin+added[1])
  await trail(['/',added[2],added[0]])
  const fallback=await meta(added[1])
  assert(fallback.includes(title)&&fallback.includes('Вечер')&&!fallback.includes('SECRET'))
  const read=await graph()
  assert.equal(read.Chapter.isPartOf['@id'],detail.Book['@id'])
  assert.equal(read.Chapter.author['@id'],home.Person['@id'])
  assert.equal(read.Chapter['@id'],detail.Book.hasPart[0]['@id'])
  assert.equal(read.Chapter.position,1)
  assert.match(read.Chapter.datePublished,/\+03:00$/)
  await trail(['/',added[2],added[0],added[1]])
  await meta(added[2],'?book='+book)
  assert.equal((await graph()).BookSeries['@id'],detail.Book.isPartOf['@id'])
  await meta(added[3])
  await trail(['/','/news',added[3]])
  const teaser='Тест "кавычек" & <описания>'
  await api('chapters',{...await api('chapters/'+id),teaser})
  assert.equal(await meta(added[1]),teaser)
  assert.equal((await graph()).Chapter.description,teaser)
  assert.equal(await guest.locator('meta[property="og:description"]').getAttribute('content'),teaser)
  await api('books',{id:book,title,description:'Зима ❄️ '.repeat(60),planned:3})
  const shortened=await meta(added[0])
  assert(Array.from(shortened).length<=200&&shortened.endsWith('…'))
  await api('books',{id:book,title,description:'',planned:3})
  assert((await meta(added[0])).includes(title))
  await api('cycles',{id:cycle,revision:0,title:'SECRET',description:'',visible:false,volumes:[{bookId:book,announcement:'hidden'}]})
  await meta(added[1])
  await trail(['/',added[0],added[1]])
  assert(!(await graph()).Book.isPartOf)
  await api('chapters',{...await api('chapters/'+id),published:false})
  await api('posts',{...await api('posts/'+post),published:false})
  assert.deepEqual(await sitemap(),before)
  await api('settings',settings)
  console.log('PASS sitemap, metadata, JSON-LD, breadcrumbs, visibility and escaping')
}
chromium.launch({channel:'chrome'}).then(async browser=>{
  try{await test(browser)}finally{await browser.close()}
})
