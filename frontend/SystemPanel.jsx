import React,{useEffect,useState} from 'react'
import {api} from './api'
import './system.css'

const labels={manual:'Ручная',daily:'Ежедневная',safety:'Страховочная'}
function size(bytes){
  const i=Math.min(4,Math.max(0,Math.floor(Math.log2(bytes||1)/10)))
  return (bytes/1024**i).toLocaleString('ru',{maximumFractionDigits:1})+' '+['Б','КБ','МБ','ГБ','ТБ'][i]
}
function date(value){
  return new Date(typeof value==='string'?value+'+03:00':value)
    .toLocaleString('ru',{dateStyle:'short',timeStyle:'medium',timeZone:'Europe/Moscow'})
}

function Disk({disk,title}){
  const used=disk.total-disk.free
  const low=disk.free<Math.max(5*1024**3,disk.total*.1)
  return <section className={'card disk'+(low?' low':'')}>
    <h2>{title}</h2>
    <strong>Свободно {size(disk.free)}</strong> из {size(disk.total)}
    <progress aria-label={'Занято · '+title} max={disk.total} value={used}/>
    Занято {size(used)} · {Math.round(used/disk.total*100)}%
    {low&&<p role="alert">Мало свободного места. Скачайте старые копии и освободите диск.</p>}
  </section>
}

export function SystemPanel({dirty,setDirty}){
  const [data,setData]=useState(null),[form,setForm]=useState(null)
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const [update,setUpdate]=useState(0)
  useEffect(()=>{
    let active=true,timer
    async function refresh(){
      let delay=5000
      try{
        const result=await api('system/status')
        if(!active)return
        setData(result);setForm(old=>old||result.schedule);setError('')
        delay=result.job?1200:30000
      }catch(e){if(active)setError(e.message)}
      if(active)timer=setTimeout(refresh,delay)
    }
    refresh()
    return ()=>{active=false;clearTimeout(timer)}
  },[update])
  async function action(path,params={},message=''){
    setBusy(true);setNotice('')
    try{
      await api('system/'+path,params)
      if(path==='schedule')setDirty(false)
      setNotice(message);setUpdate(n=>n+1)
    }catch(e){setNotice(path==='disk'?'Не удалось подключить Диск. Проверьте токен и доступ к папке приложения.':e.message)}
    finally{setBusy(false)}
  }
  function change(patch){setDirty(true);setForm({...form,...patch});setNotice('')}
  function restore(copy){
    const confirmation=prompt('Заменить базу, главы, расписание публикаций и файлы данными от '+date(copy.created)+' МСК? Сначала сохраним текущее состояние. Сайт временно станет недоступен. Для подтверждения введите ВОССТАНОВИТЬ.')
    if(confirmation==='ВОССТАНОВИТЬ')action('restore',{name:copy.name,confirmation})
    else if(confirmation!==null)setNotice('Восстановление отменено. Подтверждение не совпало.')
  }
  if(!data)return <p role="status">{error||'Проверяем хранилище…'}</p>
  const {copies,files,backups,schedule,job}=data
  const shared=files.total===backups.total&&Math.abs(files.free-backups.free)<1024**2
  return <fieldset className="system" disabled={busy||!!job}>
    <div role="status">{error||(job?(job==='upload'?'Отправляем архив на Яндекс Диск…':job==='restore'?'Идёт восстановление сайта…':'Создаём архив…'):notice||data.error)}</div>
    <section className="card lead">
      <div className="row"><h2>Резервные копии</h2>
        <button className="primary" onClick={()=>action('backup')}>Создать копию</button></div>
      <p>{copies.length?'Последняя копия · '+date(copies[0].created)+' МСК':'Копий пока нет'}</p>
      База сайта, книги, иллюстрации и видео сохраняются в ZIP. Пока создаётся копия, сайт доступен для чтения.
      <p className="eyebrow">{data.connected?'Ручные копии сохраняются на сервере и отправляются на Яндекс Диск.':'Копии сохраняются только на сервере. Подключите Яндекс Диск ниже.'} Внутри есть неопубликованные материалы.</p>
      {data.restored&&<div>Последнее восстановление · {date(data.restored)} МСК</div>}
    </section>
    <section className="card">
      <div className="row"><h2>Яндекс Диск</h2><b>{data.connected?'Подключён':'Не подключён'}</b></div>
      <p>Кнопка «Создать копию» отправляет ZIP в папку приложения. Ежедневные и страховочные копии остаются на сервере. Удаление локальной копии не затрагивает Диск.</p>
      <details><summary>{data.connected?'Сменить токен':'Подключить Диск'}</summary>
        <p>Создайте приложение в <a href="https://oauth.yandex.ru/" target="_blank" rel="noreferrer">Яндекс OAuth</a> с правом «Доступ к папке приложения на Диске» (cloud_api:disk.app_folder). Получите токен для своего аккаунта. Токен хранится на сервере отдельно от ZIP.</p>
        <form onSubmit={e=>{e.preventDefault();const input=e.target.elements.token
          if(input.value.trim())action('disk',{token:input.value.trim()},'Яндекс Диск подключён.')
          input.value=''}}>
          <label>OAuth-токен<input name="token" type="password" autoComplete="off" required maxLength={2048}/></label>
          <button>Проверить и сохранить</button>
        </form>
      </details>
      {data.connected&&<button onClick={()=>confirm('Отключить Яндекс Диск и удалить токен с сервера?')&&action('disk',{token:''},'Диск отключён.')}>Отключить Диск</button>}
    </section>
    <div className="columns">
      <Disk title={shared?'Диск Docker':'Файлы сайта'} disk={files}/>
      {!shared&&<Disk title="Диск архивов" disk={backups}/>}
      <section className="card"><h2>Архивы на диске</h2>
        <strong>{size(copies.reduce((sum,c)=>sum+c.size,0))}</strong> · всего {copies.length}
        <p className="eyebrow">Данные обновляются каждые 30 секунд. Показано место внутри Docker.</p>
        <button onClick={()=>setUpdate(n=>n+1)}>Обновить</button>
      </section>
    </div>
    <form className="card" onSubmit={e=>{e.preventDefault();action('schedule',form,'Расписание сохранено.')}}>
      <h2>Ежедневное копирование</h2>
      <p>{schedule.enabled?'Следующая копия · '+date(schedule.next)+' МСК':'Автоматическое копирование выключено'}</p>
      <label className="check"><input type="checkbox" checked={form.enabled} onChange={e=>change({enabled:e.target.checked})}/> Создавать копию каждый день</label>
      <div className="actions">
        <label>Время по Москве<input type="time" required value={form.time} onChange={e=>change({time:e.target.value})}/></label>
        <label>Хранить копий<input type="number" min="1" max="90" required value={form.keep} onChange={e=>change({keep:e.target.value})}/></label>
        <button className="primary" disabled={!dirty}>Сохранить расписание</button>
      </div>
      <div className="eyebrow">После успешной ежедневной копии лишние ежедневные архивы удаляются. Ручные и созданные перед восстановлением остаются.</div>
    </form>
    <section className="card"><h2>История копий</h2>
      {copies.map(c=><div className="row backup" key={c.name}>
        <div><b>{date(c.created)} МСК</b><div>{labels[c.type]} · {size(c.size)}</div>
          {c.uploaded&&<div>Отправлено на Яндекс Диск ✓</div>}</div>
        {data.connected&&<button onClick={()=>action('upload',{name:c.name})}>{c.uploaded?'Отправить повторно':'На Яндекс Диск'}</button>}
        <a href={'/admin/api/system/download/'+c.name} download>Скачать ZIP</a>
        <button disabled={dirty} onClick={()=>restore(c)}>Восстановить</button>
        <button className="link" onClick={()=>confirm('Удалить архив от '+date(c.created)+' МСК без возможности отмены?')&&action('delete',{name:c.name})}>Удалить</button>
      </div>)}
      {!copies.length&&<p>Здесь появятся готовые архивы.</p>}
    </section>
  </fieldset>
}
