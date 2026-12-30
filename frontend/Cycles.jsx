import React,{useState} from 'react'
import {api} from './api'
import './cycles.css'

const empty={id:0,title:'',description:'',visible:false,revision:0,volumes:[]}
const labels={hidden:'Скрыта',planned:'Задумана',preparing:'Готовится'}
function status(v){
  if(!v.released)return labels[v.announcement]
  return (v.released===v.planned?'Завершена':'Выходит')+' · '+v.released+' из '+v.planned+' глав'
}

export function Cycles({cycles,books,run,reload,setDirty,dirty,notify,chapters}){
  const [form,setForm]=useState(null)
  const [choice,setChoice]=useState('')
  function start(value){
    setForm(value);setChoice('');setDirty(false);notify('');window.scrollTo(0,0)
  }
  function change(patch){setForm({...form,...patch});setDirty(true)}
  function reorder(index,direction){
    const volumes=[...form.volumes]
    const [item]=volumes.splice(index,1)
    volumes.splice(index+direction,0,item)
    change({volumes})
  }
  function patch(index,value){
    change({volumes:form.volumes.map((v,i)=>index===i?{...v,...value}:v)})
  }
  function add(book){
    const volume=book?{bookId:book.id,title:book.title,planned:book.planned,released:book.released}:
      {bookId:0,title:'',planned:1,key:crypto.randomUUID()}
    change({volumes:[...form.volumes,{...volume,announcement:'hidden'}]})
    setChoice('')
  }
  async function finish(message){
    await reload();start(null);notify(message)
  }
  function save(event){
    event.preventDefault()
    run(async()=>{
      await api('cycles',form)
      await finish('Цикл сохранён.')
    })
  }
  function remove(series){
    if(!confirm('Удалить цикл «'+series.title+'»? Книги, главы и файлы останутся в библиотеке.'))return
    run(async()=>{
      await api('cycles/'+series.id+'?revision='+series.revision,null,'DELETE')
      await finish('Цикл удалён. Все книги сохранены.')
    })
  }
  if(!form)return <div className="cycles">
    <button className="primary" onClick={()=>start(empty)}>+ Новый цикл</button>
    {!cycles.length&&<section className="card"><h2>Соберите книги в серию</h2>
      <p>Добавьте готовые книги или наметьте будущие тома. Вы сами решаете, когда показать цикл читателям.</p></section>}
    {cycles.map(({series,volumes})=>{
      const live=series.visible&&volumes.some(v=>v.released||v.announcement!=='hidden')
      return <section className="card" key={series.id}>
        <div className="row"><h2>{series.title}</h2>
          {live?<a href={'/cycles/'+series.id} target="_blank" rel="noopener">Открыть на сайте ↗</a>:<span>{series.visible?'Нет видимых книг':'Черновик цикла'}</span>}</div>
        <p>{series.description}</p>
        {volumes.map(v=><div className="volume-row" key={v.bookId}>
          <b>{v.position}. {v.title}</b><span>{status(v)}</span>
          <button type="button" className="link" onClick={()=>chapters(v.bookId)}>Главы →</button></div>)}
        <div className="actions">
          <button onClick={()=>start({...series,volumes})}>Изменить цикл</button>
          <button className="link remove" onClick={()=>remove(series)}>Удалить цикл</button>
        </div>
      </section>
    })}
  </div>
  const unavailable=new Set(cycles.filter(c=>c.series.id!==form.id).flatMap(c=>c.volumes.map(v=>v.bookId)))
  const available=books.filter(b=>!unavailable.has(b.id)&&!form.volumes.some(v=>v.bookId===b.id))
  const selected=available.find(b=>b.id===Number(choice))
  return <form className="cycles" onSubmit={save}>
    <section className="card">
      <div className="row"><h2>{form.id?'Изменить цикл':'Новый цикл'}</h2>
        <button type="button" onClick={()=>{if(!dirty||confirm('Закрыть без сохранения?'))start(null)}}>К списку</button>
      </div>
      <label>Название цикла<input required maxLength={250} value={form.title} onChange={e=>change({title:e.target.value})}/></label>
      <label>Описание цикла<textarea rows="4" maxLength={5000} value={form.description} onChange={e=>change({description:e.target.value})}/></label>
      <label className="visibility"><input type="checkbox" checked={form.visible} onChange={e=>change({visible:e.target.checked})}/>Показывать цикл на сайте</label>
      <p>Скрытие цикла не меняет доступ к уже опубликованным книгам.</p>
    </section>
    <section className="card">
      <h2>Порядок чтения</h2>
      <p>Для будущей книги укажите, что показывать до выхода первой главы. Анонс открывает только название и статус.</p>
      {form.volumes.map((v,i)=><div className="volume-edit" key={v.bookId||v.key}>
        <div className="row"><b>Книга {i+1}{v.bookId?' · '+v.title:''}</b>
          <button type="button" aria-label={'Выше · '+(i+1)} disabled={!i} onClick={()=>reorder(i,-1)}>↑</button>
          <button type="button" aria-label={'Ниже · '+(i+1)} disabled={i===form.volumes.length-1} onClick={()=>reorder(i,1)}>↓</button>
          <button type="button" className="link" onClick={()=>change({volumes:form.volumes.filter((_,k)=>k!==i)})}>Убрать</button>
        </div>
        {!v.bookId&&<div className="new-volume">
          <label>Название новой книги<input required maxLength={250} value={v.title} onChange={e=>patch(i,{title:e.target.value})}/></label>
          <label>Глав по плану<input type="number" min="1" max="2000" required value={v.planned||''} onChange={e=>patch(i,{planned:+e.target.value})}/></label>
        </div>}
        {v.released>0?<p>{status(v)}</p>:<label>До выхода первой главы
          <select value={v.announcement} onChange={e=>patch(i,{announcement:e.target.value})}>
            <option value="hidden">Скрыть от читателей</option>
            <option value="planned">Задумана</option>
            <option value="preparing">Готовится</option>
          </select></label>}
      </div>)}
      <div className="actions">
        {available.length>0&&<><select aria-label="Книга из библиотеки" value={choice} onChange={e=>setChoice(e.target.value)}>
          <option value="">Книга из библиотеки</option>
          {available.map(b=><option key={b.id} value={b.id}>{b.title}</option>)}
        </select>
        <button type="button" disabled={!selected} onClick={()=>add(selected)}>Добавить в цикл</button></>}
        <button type="button" onClick={()=>add(null)}>+ Создать том</button>
      </div>
      {unavailable.size>0&&<p>Для переноса книги сначала уберите её из прежнего цикла и сохраните его.</p>}
    </section>
    <button className="primary">Сохранить цикл</button>
  </form>
}
