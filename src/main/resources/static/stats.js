(()=>{
  if(navigator.doNotTrack==='1'||navigator.globalPrivacyControl||navigator.webdriver)return
  let visitor
  try{
    const option=document.getElementById('stats-enabled')
    if(option){
      document.getElementById('stats-options').hidden=false
      option.checked=!localStorage.getItem('stats-disabled')
      option.onchange=()=>{
        if(option.checked)localStorage.removeItem('stats-disabled')
        else{
          localStorage.setItem('stats-disabled','1')
          localStorage.removeItem('reader-id')
        }
        location.reload()
      }
    }
    if(localStorage.getItem('stats-disabled'))return
    visitor=localStorage.getItem('reader-id')
    if(!visitor){
      visitor=crypto.randomUUID()
      localStorage.setItem('reader-id',visitor)
    }
  }catch{return}
  const [,section,id]=location.pathname.split('/')
  const kind=section==='read'?'chapter':section==='books'?'book':'page'
  const item=kind==='page'?(section||'home'):id
  let source='direct'
  if(document.referrer){
    const ref=new URL(document.referrer)
    const host=ref.hostname
    source=ref.origin===location.origin?'internal':
      /(^|\.)(t\.me|telegram\.org)$/.test(host)?'telegram':
      /(^|\.)(vk\.com|vk\.ru)$/.test(host)?'vk':
      /(^|\.)(google\.[a-z.]+|yandex\.[a-z.]+|ya\.ru|bing\.com)$/.test(host)?'search':'other'
  }
  function send(kind,item,seconds=0,finished=false){
    if(localStorage.getItem('reader-id')!==visitor)return
    fetch('/visit',{method:'POST',keepalive:true,mode:'same-origin',
      headers:{'Content-Type':'application/json','X-Site-Visit':'1'},
      body:JSON.stringify({visitor,source,kind,item,seconds,finished})}).catch(()=>{})
  }
  let opened=false,last=Date.now(),active=last,elapsed=0
  function open(){
    if(!opened&&!document.hidden){opened=true;send(kind,item)}
    active=last=Date.now()
  }
  open()
  for(const name of ['scroll','keydown','pointerdown','mousemove'])addEventListener(name,()=>active=Date.now(),{passive:true})
  function tick(){
    const now=Date.now(),seconds=Math.min(30,Math.floor((now-last)/1000))
    last=now
    if(!opened||seconds<1||now-active>120000)return
    elapsed+=seconds
    send(kind,item,seconds,kind==='chapter'&&elapsed>=10&&document.querySelector('article')?.getBoundingClientRect().bottom<=innerHeight+1)
  }
  setInterval(()=>{if(!document.hidden)tick()},30000)
  document.addEventListener('visibilitychange',()=>document.hidden?tick():open())
  document.addEventListener('playing',event=>{
    const v=event.target
    const match=v.currentSrc?.match(/\/media\/([\da-f-]+)\/stream/)
    if(match&&!v.dataset.counted){v.dataset.counted='1';send('video',match[1])}
  },true)
  document.addEventListener('click',event=>{
    const link=event.target.closest('a')
    if(!link||link.origin!==location.origin)return
    const book=link.pathname.match(/^\/books\/(\d+)\/download\/(pdf|epub)$/i)
    const file=link.pathname.match(/^\/media\/([\da-f-]+)\/original$/)
    if(book)send(book[2].toLowerCase(),book[1])
    if(file)send('file',file[1])
  })
})()
