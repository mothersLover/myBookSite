import React,{useEffect,useState} from 'react'
import {api} from './api'
import './stats.css'

const sources={telegram:'Telegram',vk:'ВКонтакте',direct:'Без источника',search:'Поиск',other:'Другие сайты'}
const types={chapter:'Главы',book:'Страницы книг',video:'Запуски видео',file:'Документы',pdf:'PDF',epub:'EPUB'}
function duration(n){return Math.floor(n/60)+' мин '+Math.round(n%60)+' с'}

export function Statistics(){
  const [days,setDays]=useState(7),[data,setData]=useState(null),[error,setError]=useState('')
  useEffect(()=>{
    let active=true
    setData(null)
    async function refresh(){
      try{
        const result=await api('stats?days='+days)
        if(active){setData(result);setError('')}
      }catch(e){if(active)setError(e.message)}
    }
    refresh()
    const timer=setInterval(refresh,60000)
    return ()=>{active=false;clearInterval(timer)}
  },[days])
  const s=data?.summary
  const peak=Math.max(1,...(data?.daily||[]).map(d=>d.views))
  return <div className="statistics">
    <div className="row">
      <select aria-label="Период статистики" value={days} onChange={e=>setDays(+e.target.value)}>
        {[1,7,30,365].map(n=><option key={n} value={n}>{n===1?'Сегодня':'Последние '+n+' дней'}</option>)}
      </select>
      {data&&<span>За последние 5 минут · <b>{data.online}</b></span>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {!data&&!error&&<p role="status">Загружаем статистику…</p>}
    {data&&<>
      <div className="metrics">{[
        ['Посетители',s.visitors],['Просмотры',s.views],['Читатели глав',s.readers],
        ['Чтение на читателя',duration(s.readers?Math.round(s.seconds/s.readers):0)],
        ['Ссылки на скачивание',s.downloads],['Запуски видео',s.videos]
      ].map(([label,n])=><section className="card" key={label}>{label}<strong>{n}</strong></section>)}</div>
      {!s.visitors?<section className="card">За этот период посещений пока нет.</section>:<>
        <section className="card"><h2>Посещения по дням</h2>
          <div className="trend">{data.daily.slice().reverse().map(d=><div key={d.date}>
            <time>{d.date.split('-').reverse().join('.')}</time>
            <div className="bars"><i style={{width:d.views/peak*100+'%'}}/><i style={{width:d.visitors/peak*100+'%'}}/></div>
            <span>{d.views} / {d.visitors}</span>
          </div>)}</div>
          <small>Просмотры / посетители · дни с посещениями по Москве</small>
        </section>
        <section className="card"><h2>Откуда пришли</h2>
          {data.sources.map(r=><div className="row" key={r.source}>{sources[r.source]}<b>{r.visitors}</b></div>)}
          <small>Уникальные посетители по первому источнику страницы за день. Приложения могут скрывать источник.</small>
        </section>
        {!!data.books.length&&<section className="card"><h2>До какой главы дошли</h2>
          {data.books.map(r=><div className="row statLine" key={r.id+'-'+r.furthest}>
            <span>{r.title} · глава {r.furthest}</span><b>{r.readers} чел.</b>
          </div>)}
          <small>Для каждого читателя учитывается глава с наибольшим номером, открытая за период. Читатель может вернуться позже.</small>
        </section>}
        {Object.entries(types).map(([type,title])=>{
          const rows=data.items.filter(r=>r.kind===type)
          return rows.length>0&&<section className="card" key={type}><h2>{title}</h2>
            {rows.map(r=><div className="statLine" key={r.item}>
              <b>{r.title}{r.position?' · '+r.position+'. '+r.chapter:''}</b>
              <div>{r.views} {type==='chapter'||type==='book'?'открытий':'действий'} · {r.visitors} уник.</div>
              {type==='chapter'&&<><progress max={r.visitors} value={r.finished} aria-label="Достигли конца главы"/>
                <div>До конца · {r.finished} из {r.visitors} · в среднем {duration(Math.round(r.seconds/r.visitors))}</div></>}
            </div>)}</section>
        })}
      </>}
      <p>Посетитель — один браузер. Администратор и распознанные боты исключены. Время чтения приблизительное, учитывается активная вкладка. Достижение конца главы означает прокрутку до конца после 10 секунд чтения. Скачивания учитываются по нажатию.</p>
    </>}
  </div>
}
