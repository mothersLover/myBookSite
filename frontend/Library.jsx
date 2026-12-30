import React,{useState} from 'react'
import {fmt,status} from './Schedule'

export function Dashboard({book,items,open,go,add}){
  const queue=items.filter(c=>c.scheduledAt).sort((a,b)=>a.scheduledAt.localeCompare(b.scheduledAt))
  const drafts=items.filter(c=>!c.published&&!c.scheduledAt)
  const published=items.filter(c=>c.published).length
  const next=queue[0]
  const positions=new Map(items.map(c=>[c.position,c]))
  const gaps=queue.filter((c,i)=>i>0 && Date.parse(c.scheduledAt.slice(0,10))-Date.parse(queue[i-1].scheduledAt.slice(0,10))>86400000)
  const missing=Array.from({length:Math.max(0,...queue.map(c=>c.position))},(_,i)=>i+1)
    .filter(n=>!positions.has(n))
  return <>
    <section className="card lead">
      <div className="eyebrow">Ближайшая глава · Москва</div>
      <h1>{next?fmt(next.scheduledAt)+' выйдет «'+next.title+'»':published===book.planned?'Книга вышла целиком':'В расписании пока нет глав'}</h1>
      <p>{next?'Глава появится на сайте автоматически.':drafts.length?'Выберите дату для готового черновика.':'Добавляйте главы и управляйте публикациями в разделе «Главы».'}</p>
      <div className="actions">
        {next?<button className="primary" onClick={()=>open(next)}>Открыть главу</button>:drafts.length?<button className="primary" onClick={()=>open(drafts[0])}>Назначить дату</button>:add}
        <button onClick={()=>go('Главы')}>Все главы</button>
      </div>
    </section>
    <section className="card">
      <h2>Вышло {published} из {book.planned} глав</h2>
      <div className="windows">{Array.from({length:book.planned},(_,i)=>{
        const c=positions.get(i+1)
        return c?<button key={i} title={c.title+' · '+status(c)} aria-label={'Глава '+(i+1)} onClick={()=>open(c)} className={'window '+(c.published?'lit':c.scheduledAt?'queued':'')}/>:<span key={i} className="window"/>
      })}</div>
      <p>В очереди — {queue.length} · Черновиков — {drafts.length}</p>
    </section>
    <div className="columns">
      <section className="card"><h2>Что нужно сделать</h2>
        {!!missing.length&&<p>Пропущены номера перед выпуском — {missing.join(', ')}</p>}
        {gaps.map(c=><p key={c.id}>Перерыв перед главой {c.position} · {fmt(c.scheduledAt)}</p>)}
        {drafts.slice(0,5).map(c=><button key={c.id} className="task" onClick={()=>open(c)}>Назначить дату · {c.position}. {c.title} →</button>)}
        {!drafts.length&&!gaps.length&&!missing.length&&<p>Нет пропусков в расписании и черновиков без даты.</p>}
      </section>
      <section className="card"><h2>Очередь публикаций</h2>
        {!queue.length&&<p>Запланированные главы появятся здесь.</p>}
        {queue.slice(0,5).map(c=><button key={c.id} className="task" onClick={()=>open(c)}>{fmt(c.scheduledAt)} · {c.title}</button>)}
      </section>
    </div>
  </>
}

export function Listing({items,open,posts=false}){
  const [filter,setFilter]=useState('Все')
  const [query,setQuery]=useState('')
  const visible=items.filter(c=>(filter==='Все'||filter===status(c))&&
      [c.position,c.title,c.part].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="card listing">
    <div className="toolbar">
      <input type="search" aria-label="Поиск" placeholder="Поиск по названию" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="Состояние" value={filter} onChange={e=>setFilter(e.target.value)}>
        {['Все','Черновик','В очереди','Опубликовано'].map(s=><option key={s}>{s}</option>)}
      </select>
    </div>
    <div className="entry labels"><span>{posts?'Запись':'Глава'}</span><span>Состояние</span><span>Дата · Москва</span><span>Действие</span></div>
    {visible.map(c=><div className="entry" key={c.id}>
      <div><b>{!posts&&c.position+'. '}{c.title}</b><div>{posts?c.kind:c.part}</div></div>
      <span className={c.scheduledAt?'amber':c.published?'green':''}>{status(c)}</span>
      <span>{fmt(c.scheduledAt||c.publishedAt)}</span>
      <button className="link" onClick={()=>open(c)}>{c.scheduledAt?'Перенести':c.published?'Изменить':'Открыть'}</button>
    </div>)}
    {!visible.length&&<p>{items.length?'Совпадений нет.':posts?'Здесь будут ваши новости и заметки.':'Добавьте первую главу.'}</p>}
  </section>
}
