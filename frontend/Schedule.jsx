import React,{useState} from 'react'

export function moscow(){
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'})
    .format(new Date()).replace(' ','T')
}
function plusDays(start,n){
  if(!start)return ''
  const date=new Date(start+'Z')
  date.setUTCDate(date.getUTCDate()+n)
  return date.toISOString().slice(0,16)
}
export const tomorrow=()=>plusDays(moscow(),1).slice(0,10)+'T12:00'
export const fmt=date=>date?date.slice(0,10).split('-').reverse().join('.')+' в '+date.slice(11,16):'Без даты'
export const status=c=>c.published?'Опубликовано':c.scheduledAt?'В очереди':'Черновик'
export const conflict=(items,time,id)=>time && items.find(c=>c.id!==id && c.scheduledAt?.slice(0,16)===time.slice(0,16))

export function Batch({items,onSave,close}){
  const drafts=items.filter(c=>!c.published&&!c.scheduledAt)
  const [selected,setSelected]=useState(drafts.map(c=>c.id))
  const [start,setStart]=useState(tomorrow)
  const rows=drafts.filter(c=>selected.includes(c.id)).map((c,i)=>{
    const time=plusDays(start,i)
    return {...c,time,collision:conflict(items,time)}
  })
  const invalid=!start||start<=moscow()||!rows.length||rows.some(c=>c.collision)
  return <section className="card">
    <div className="row"><h2>Расставить даты подряд</h2><button onClick={close}>Отмена</button></div>
    <p>По одной главе в день, в порядке номеров. Снимите отметки с глав, которые нужно пропустить.</p>
    <label>Первый выпуск · Москва<input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/></label>
    {start<=moscow()&&<p className="error">Укажите будущее время по Москве.</p>}
    <button className="link" onClick={()=>setSelected(selected.length===drafts.length?[]:drafts.map(c=>c.id))}>{selected.length===drafts.length?'Снять все отметки':'Выбрать все'}</button>
    {drafts.map(c=>{
      const row=rows.find(r=>r.id===c.id)
      return <label className="check" key={c.id}>
        <input type="checkbox" checked={!!row} onChange={()=>setSelected(row?selected.filter(id=>id!==c.id):[...selected,c.id])}/>
        <b>{c.position}. {c.title}</b><span>{row?fmt(row.time):'Пропустить'}</span>
        {row?.collision&&<span className="error">Занято · {row.collision.title}</span>}
      </label>
    })}
    <button className="primary" disabled={invalid} onClick={()=>onSave({start,chapters:rows.map(({id,revision})=>({id,revision}))})}>Подтвердить расписание ({rows.length})</button>
  </section>
}

export function Release({form,change,items}){
  const collision=conflict(items,form.scheduledAt,form.id)
  return <section className="card release">
    <h2>Публикация</h2>
    <label>Анонс без спойлеров
      <textarea rows="4" maxLength={300} placeholder={form.bookId?'По умолчанию — книга и номер главы':'По умолчанию — начало записи'}
        value={form.teaser||''} onChange={e=>change({teaser:e.target.value})}/>
    </label>
    <p>{form.teaser?.length||0} из 300 символов · описание для поиска, RSS и карточек ссылок.</p>
    <p>Отправку в Telegram и ВКонтакте можно настроить в разделе «Автопубликация».</p>
    {form.published&&<p><a href={'/cards/'+(form.bookId?'read':'news')+'/'+form.id+'.jpg'} target="_blank" rel="noopener">Картинка опубликованной ссылки ↗</a></p>}
    <label>Когда выпустить
      <select value={form.mode} onChange={e=>change({mode:e.target.value,scheduledAt:form.scheduledAt||tomorrow()})}>
        <option value="draft">Оставить черновиком</option>
        <option value="schedule">В назначенное время</option>
        <option value="now">{form.published?'Оставить на сайте':'Сразу'}</option>
      </select>
    </label>
    {form.mode==='schedule'&&<>
      <label>Дата и время · Москва<input type="datetime-local" required value={form.scheduledAt||''} onChange={e=>change({scheduledAt:e.target.value})}/></label>
      {collision&&<p className="error">Время занято · {collision.title}</p>}
      {form.scheduledAt<=moscow()&&<p className="error">Выберите будущее время.</p>}
    </>}
    <button className="primary" disabled={form.mode==='schedule'&&(!!collision||!form.scheduledAt||form.scheduledAt<=moscow())}>
      {form.mode==='draft'?(form.published?'Снять с публикации':form.wasScheduled?'Отменить выпуск':'Сохранить черновик'):
       form.mode==='now'?(form.published?'Обновить на сайте':'Опубликовать'):(form.wasScheduled?'Сохранить расписание':'Запланировать')}
    </button>
    {form.bookId && form.id>0&&<p><a target="_blank" rel="noopener" href={'/admin/preview/'+form.id}>Предпросмотр сохранённой главы ↗</a></p>}
  </section>
}
