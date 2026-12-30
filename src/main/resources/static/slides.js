const slider=document.querySelector('.slideshow')
if(slider&&slider.querySelector('.slide-controls')){
  const controls=slider.querySelector('.slide-controls')
  const slides=slider.querySelectorAll('figure')
  const play=controls.querySelector('[data-play]')
  const delay=Number(slider.dataset.seconds)*1000
  let index=0,timer,touch
  let running=delay>0&&!matchMedia('(prefers-reduced-motion: reduce)').matches
  controls.hidden=false
  function show(step){
    slides[index].hidden=true
    index=(index+step+slides.length)%slides.length
    slides[index].hidden=false
    controls.querySelector('span').textContent=(index+1)+' / '+slides.length
    schedule()
  }
  function schedule(){
    clearTimeout(timer)
    if(play)play.textContent=running?'Пауза':'Продолжить'
    if(running&&!document.hidden)timer=setTimeout(()=>show(1),delay)
  }
  controls.querySelector('[data-back]').onclick=()=>show(-1)
  controls.querySelector('[data-forward]').onclick=()=>show(1)
  if(play)play.onclick=()=>{running=!running;schedule()}
  slider.addEventListener('keydown',e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault()
      show(e.key==='ArrowRight'?1:-1)
    }
  })
  slider.addEventListener('touchstart',e=>{touch=e.touches.length===1?e.touches[0]:null},{passive:true})
  slider.addEventListener('touchend',e=>{
    if(!touch)return
    const dx=e.changedTouches[0].clientX-touch.clientX
    const dy=e.changedTouches[0].clientY-touch.clientY
    if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy))show(dx<0?1:-1)
    touch=null
  })
  document.addEventListener('visibilitychange',schedule)
  schedule()
}
