import {placeFor,keyFor,write} from './places.js'

const resume=document.querySelector('.resume')
const start=document.getElementById('read-start')
const clear=document.querySelector('.forget-place')
const chapters=[...document.querySelectorAll('a[data-chapter]')]
const percent=point=>point.finished?100:Math.min(99,Math.round(point.ratio*100))

function refresh(){
  for(const link of document.querySelectorAll('[data-library-book]')){
    const place=placeFor(link.dataset.libraryBook)
    if(place)link.dataset.mark='Есть закладка'
    else delete link.dataset.mark
  }
  if(!resume)return
  for(const link of chapters)delete link.dataset.mark
  const place=placeFor(resume.dataset.book)
  const i=chapters.findIndex(link=>link.dataset.chapter===place?.chapter)
  clear.hidden=!place
  resume.hidden=i<0
  start.classList.toggle('primary',resume.hidden)
  start.classList.toggle('secondary',!resume.hidden)
  if(i<0)return
  const marked=chapters[i]
  const next=place.finished?chapters[i+1]:null
  const target=next||marked
  marked.dataset.mark=place.finished?'Прочитано':'Закладка · '+percent(place)+'%'
  resume.href=target.href
  const detail=document.createElement('small')
  detail.textContent='Глава '+target.dataset.position+(next?'':' · '+percent(place)+'%')
  resume.replaceChildren(next?'Читать следующую главу':place.finished?'Вернуться к концу главы':'Продолжить чтение',detail)
}
if(clear)clear.onclick=()=>{
  if(confirm('Удалить сохранённое место этой книги в этом браузере?')){
    if(!write(keyFor(resume.dataset.book),null))alert('Браузер не разрешил удалить закладку.')
    refresh()
  }
}
refresh()
addEventListener('pageshow',refresh)
addEventListener('storage',refresh)
