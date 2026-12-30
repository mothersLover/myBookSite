import {read,write,track,readingRatio} from './places.js'
const el = id => document.getElementById(id)
const article = document.querySelector('article')
let size = Number(read('fontSize')) || 21
let night = read('night') === 'true'
function apply(){
  size = Math.min(34,Math.max(16,size))
  article.style.fontSize = size+'px'
  el('scale').textContent = Math.round(size/21*100)+'%'
  el('less').disabled = size<=16
  el('more').disabled = size>=34
  document.body.classList.toggle('night',night)
  el('theme').setAttribute('aria-pressed',String(night))
  el('theme').querySelector('span').textContent = night ? 'Светлый фон' : 'Ночной режим'
  write('fontSize',size)
  write('night',night)
  progress()
}
function progress(){
  const ratio=readingRatio(article)
  const percent=(ratio===1?100:Math.min(99,Math.round(ratio*100)))+'%'
  el('progress').textContent=percent
  el('fill').style.width=percent
}

el('theme').onclick = () => {night=!night;apply()}
addEventListener('scroll',progress,{passive:true})
addEventListener('resize',progress)
apply()
document.fonts.ready.then(progress)
article.querySelectorAll('[data-note]').forEach((note,i)=>{
  note.tabIndex=0
  note.setAttribute('role','button')
  note.setAttribute('aria-label','Сноска '+(i+1))
  note.setAttribute('aria-expanded','false')
  note.onclick=()=>{
    const expanded=note.getAttribute('aria-expanded')!=='true'
    note.setAttribute('aria-expanded',String(expanded))
    note.setAttribute('aria-label',expanded?note.dataset.note:'Сноска '+(i+1))
    progress()
  }
  note.onkeydown=e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();note.click()}
  }
})
article.querySelectorAll('img').forEach(img=>img.addEventListener('load',progress))
const keepPlace=track(article,progress) || (fn=>fn())
el('less').onclick=()=>keepPlace(()=>{size--;apply()})
el('more').onclick=()=>keepPlace(()=>{size++;apply()})
