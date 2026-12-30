/* Read-only checks against the local site. Needs a published book with two chapters. */
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const p=await browser.newPage({baseURL:process.env.MOBILE_URL||'http://127.0.0.1:8080',
      viewport:{width:360,height:780},isMobile:true,hasTouch:true})
    p.setDefaultTimeout(5000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    const open=async url=>{
      assert.equal((await p.goto(url)).status(),200,url)
      await p.evaluate(()=>document.fonts.ready)
    }
    await open('/')
    const links=await p.locator('a[href^="/"]').evaluateAll(as=>as.map(a=>a.pathname))
    const chapters=[...new Set(links.filter(u=>u.startsWith('/read/')))]
    assert(chapters.length>=2)
    const paths=new Set(['/','/news','/videos',...chapters.slice(0,3)])
    for(const prefix of ['/books/','/cycles/','/news/','/videos/']){
      const link=links.find(u=>u.startsWith(prefix))
      if(link)paths.add(link)
    }
    await open('/videos')
    const video=p.locator('a[href^="/videos/"]').first()
    if(await video.count())paths.add(await video.getAttribute('href'))
    for(const path of paths){
      await open(path)
      for(const width of [320,360,375,390,430,680,720,768,844,1024]){
        await p.setViewportSize({width,height:width===844?390:780})
        assert.equal(await p.evaluate(()=>Math.max(innerWidth,document.documentElement.scrollWidth)),width,path+' at '+width)
        if(path.startsWith('/read/')&&width<=844){
          assert(await p.locator('header button').evaluateAll(bs=>bs.every(b=>b.offsetWidth>=44&&b.offsetHeight>=44)))
        }
      }
    }
    await p.setViewportSize({width:320,height:650})
    await open(chapters[0])
    await p.tap('#theme')
    await p.tap('#more')
    await p.reload()
    const night=async()=>{
      await p.locator('body.night #theme[aria-pressed=true]').waitFor()
      assert.equal(await p.locator('#scale').innerText(),'105%')
      assert.equal(await p.locator('body').evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(29, 34, 37)')
    }
    await night()
    await p.locator('nav a[href^="/read/"]').first().tap()
    await night()
    await p.evaluate(()=>document.fonts.ready)
    const key=await p.evaluate(()=>'reading-place.v1.'+document.querySelector('main').dataset.book)
    await p.evaluate(()=>scrollBy(0,document.querySelector('article').getBoundingClientRect().height*.4))
    const block=await p.evaluate(()=>{
      const top=document.querySelector('header').getBoundingClientRect().bottom
      const nodes=[...document.querySelector('article').children]
      const index=nodes.findIndex(x=>x.getBoundingClientRect().bottom>top)
      const r=nodes[index].getBoundingClientRect()
      scrollBy(0,r.top+r.height/2-top)
      return index
    })
    await p.waitForFunction(([key,i])=>JSON.parse(localStorage.getItem(key)).block===i,[key,block])
    await p.setViewportSize({width:780,height:320})
    await p.waitForFunction(i=>{
      const r=document.querySelector('article').children[i].getBoundingClientRect()
      const top=document.querySelector('header').getBoundingClientRect().bottom
      return r.top<=top+1&&r.bottom>top
    },block)
    await p.evaluate(()=>scrollBy(0,document.querySelector('article').getBoundingClientRect().bottom-innerHeight))
    await p.waitForFunction(key=>document.querySelector('#progress').textContent==='100%'&&JSON.parse(localStorage.getItem(key)).finished,key)
    await p.tap('#theme')
    await p.reload()
    await p.locator('body:not(.night) #theme[aria-pressed=false]').waitFor()
    assert.deepEqual(errors,[])
    console.log('PASS',Array.from(paths),'10 widths, touch, theme, scale, rotation, end of chapter')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
