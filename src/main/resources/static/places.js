// Store only numeric location data, scoped to this site and browser profile.
export const keyFor=book=>'reading-place.v1.'+book

export function read(key){
  try{return localStorage.getItem(key)}catch{return null}
}
export function write(key,value){
  try{
    if(value===null)localStorage.removeItem(key)
    else localStorage.setItem(key,value)
    return true
  }catch{return false}
}

export function placeFor(book){
  try{
    const p=JSON.parse(read(keyFor(book)))
    if(p&&typeof p.chapter==='string'&&/^\d+$/.test(p.chapter)&&
       Number.isFinite(p.ratio)&&p.ratio>=0&&p.ratio<=1)return p
  }catch{}
  return null
}

export function track(article,progress){
  const {book,chapter,revision}=article.closest('main').dataset
  if(!book)return
  const key=keyFor(book)
  const start=location.hash==='#start'
  const previous=placeFor(book)
  const saved=!start&&previous?.chapter===chapter?previous:null
  if(start)history.replaceState(history.state,'',location.pathname+location.search)

  const header=document.querySelector('header')
  const blocks=article.children
  const maxScroll=()=>Math.max(0,document.documentElement.scrollHeight-innerHeight)
  function current(){
    const height=maxScroll()
    const ratio=height?Math.max(0,Math.min(1,scrollY/height)):0
    const point={chapter,revision,ratio,finished:height>0&&height-scrollY<=2}
    const top=header.getBoundingClientRect().bottom
    // Find the first block still visible below the sticky header.
    let lo=0,hi=blocks.length
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(blocks[mid].getBoundingClientRect().bottom<=top)lo=mid+1
      else hi=mid
    }
    const rect=blocks[lo]?.getBoundingClientRect()
    if(rect?.height&&top>=rect.top){
      point.block=lo
      point.offset=(top-rect.top)/rect.height
    }
    return point
  }

  let pending=false,timer,restoring=!!saved,observer,restoredAt
  function save(){
    clearTimeout(timer)
    if(!pending||restoring)return
    pending=false
    write(key,JSON.stringify(current()))
  }
  function changed(){
    pending=true
    clearTimeout(timer)
    timer=setTimeout(save,180)
  }
  function release(){
    restoring=false
    observer?.disconnect()
    document.documentElement.style.removeProperty('overflow-anchor')
  }
  function position(point){
    const max=maxScroll()
    let target=point.finished?max:point.ratio*max
    if(!point.finished&&revision===point.revision&&Number.isInteger(point.block)&&
       point.offset>=0&&point.offset<=1&&blocks[point.block]){
      const rect=blocks[point.block].getBoundingClientRect()
      target=scrollY+rect.top+rect.height*point.offset-header.getBoundingClientRect().bottom
    }
    scrollTo(0,target)
    restoredAt=scrollY
    progress()
  }
  function restore(){
    if(restoring)position(saved)
  }
  if(saved){
    // Avoid competing with browser scroll anchoring while the fonts are loading.
    document.documentElement.style.overflowAnchor='none'
    restore()
    // Images above the bookmark and web fonts can change line wrapping after the initial scroll.
    if('ResizeObserver' in window){
      observer=new ResizeObserver(restore)
      observer.observe(article)
      observer.observe(header)
    }
    document.fonts.ready.then(restore)
    addEventListener('pageshow',e=>{
      if(!e.persisted)restore()
    },{once:true})
    for(const event of ['pointerdown','touchstart','wheel','keydown']){
      addEventListener(event,release,{once:true,passive:true})
    }
    setTimeout(release,5000)
  }else{
    if(start)scrollTo(0,0)
    pending=true
    save()
  }
  addEventListener('scroll',()=>{
    if(restoring&&scrollY===restoredAt)return
    release()
    changed()
  },{passive:true})
  addEventListener('pagehide',()=>{save();release()})
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)save()
  })
  addEventListener('storage',e=>{
    if(e.key===key||e.key===null){
      pending=false
      release()
    }
  })
  return apply=>{
    const point=current()
    release()
    apply()
    position(point)
    changed()
  }
}
