const el = id => document.getElementById(id)
const article = document.querySelector('article')
let size = Number(localStorage.getItem('fontSize')) || 21
let night = localStorage.getItem('night') === 'true'
function apply(){
  size = Math.min(34,Math.max(16,size))
  article.style.fontSize = size+'px'
  document.body.classList.toggle('night',night)
  el('theme').textContent = night ? 'Светлый фон' : 'Затемнение'
  localStorage.setItem('fontSize',size)
  localStorage.setItem('night',night)
  progress()
}
function progress(){
  const height = document.documentElement.scrollHeight-innerHeight
  el('progress').textContent = (height>0 ? Math.min(100,Math.max(0,Math.round(scrollY/height*100))) : 100)+'%'
}
el('less').onclick = () => {size--;apply()}
el('more').onclick = () => {size++;apply()}
el('theme').onclick = () => {night=!night;apply()}
addEventListener('scroll',progress,{passive:true})
addEventListener('resize',progress)
apply()
document.fonts.ready.then(progress)
