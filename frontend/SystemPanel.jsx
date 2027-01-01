import React,{useEffect,useState} from 'react'
import {api} from './api'
import './system.css'

const labels={manual:'Ручная',daily:'Ежедневная',safety:'Страховочная',deploy:'Перед обновлением'}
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

const groups={queue:'Очередь видео',image:'Исходные изображения',video:'Оригиналы видео',document:'Документы медиатеки',
  stream:'Видео для просмотра',preview:'Миниатюры и иллюстрации',card:'Карточки ссылок',books:'PDF и EPUB книг',other:'Прочие файлы'}

function Storage({disabled,refresh,cloudCopy}){
  const [report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
  async function inspect(file,archive=false){
    if(archive){
      if(prompt('Убрать оригинал «'+file.title+'» с сервера? Останутся MP4 и превью. Для получения оригинала понадобится ZIP с Яндекс Диска. Введите ОРИГИНАЛ.')!=='ОРИГИНАЛ')return
    }else if(file&&!confirm('Удалить «'+file.title+'» ('+file.filename+') и его версии из медиатеки? Отменить удаление нельзя.'))return
    setBusy(true);setError('')
    try{
      if(file){
        if(archive)await api('media/'+file.id+'/archive',{archive:cloudCopy.name,confirmation:'ОРИГИНАЛ'})
        else await api('media/'+file.id,null,'DELETE')
        setReport(null);refresh()
      }
      setReport(await api('storage'))
    }catch(e){setError(e.message)}
    finally{setBusy(false)}
  }
  const sizes=Object.entries(report?.sizes||{}).sort((a,b)=>b[1]-a[1])
  const total=sizes.reduce((sum,[,n])=>sum+n,0)
  return <section className="card storage">
    <div className="row"><h2>Хранение файлов</h2>
      <button disabled={busy} onClick={()=>inspect()}>{busy?'Проверяем…':report?'Проверить заново':'Проверить файлы'}</button>
    </div>
    <p>Проверка покажет размеры, одинаковые оригиналы и файлы без привязок. Файлы не удаляются автоматически.</p>
    {error&&<p role="alert">{error}</p>}
    {report&&<>
      <strong>{size(total)}</strong> без архивов · в медиатеке {report.count}
      {sizes.map(([key,n])=><div key={key} className="storage-size">
        <span>{groups[key]}</span><progress aria-label={groups[key]} value={n} max={total||1}/><b>{size(n)}</b>
      </div>)}
      {report.missing>0&&<p role="alert">Отсутствует файлов на диске · {report.missing}. Проверьте копии до очистки.</p>}
      <h3>Без привязок · {size(report.unusedBytes)}</h3>
      <p>Учитываются черновики, история глав и галереи. Проверьте, нужны ли материалы для будущих публикаций.</p>
      {report.candidates.map(f=><div className="row storage-file" key={f.id}>
        <div><b>{f.title}</b><div>{f.filename} · {size(f.bytes)}</div>
          {f.duplicate?'Есть дубликат · ':''}{f.unused?'Без привязок':'Используется'}
        </div>
        <a href={'/media/'+f.id+(f.archived?'/stream':'/original')} download>{f.archived?'Скачать MP4':'Скачать'}</a>
        {f.unused&&<button disabled={disabled||busy} onClick={()=>inspect(f)}>Удалить</button>}
      </div>)}
      {!report.candidates.length&&<p>Дубликатов и файлов без привязок нет.</p>}
      {!!report.videos.length&&<details><summary>Оригиналы видео</summary>
        <p>{cloudCopy?'Перед удалением сверим видео с ручной копией от '+date(cloudCopy.created)+' и проверим архив на Яндекс Диске.':'Для освобождения места подключите Яндекс Диск и создайте ручную копию.'} Сохраните этот ZIP. В следующих копиях останутся только версия для просмотра, превью и ссылка на архив.</p>
        {report.videos.map(v=><div key={v.id} className="row storage-file">
          <div><b>{v.title}</b> · {size(v.bytes)}
            {v.archive&&<p>На Яндекс Диске · kuzbook-{v.archive} · внутри files/{v.id}-original</p>}</div>
          {!v.archive&&cloudCopy&&<button disabled={disabled||busy} onClick={()=>inspect(v,true)}>Убрать оригинал с сервера</button>}
        </div>)}
      </details>}
    </>}
  </section>
}

function Performance(){
  const [report,setReport]=useState(null),[error,setError]=useState('')
  useEffect(()=>{
    let active=true,timer
    async function poll(){
      try{
        const data=await api('performance')
        if(active){setReport(data);setError('')}
      }catch(e){if(active)setError(e.message)}
      if(active)timer=setTimeout(poll,10000)
    }
    poll()
    return ()=>{active=false;clearTimeout(timer)}
  },[])
  const last=report?.samples.at(-1)
  if(!last||error)return <p>{error||'Собираем показатели сервера…'}</p>
  const ram=s=>s.memoryTotal?Math.round(s.memoryUsed*100/s.memoryTotal):null
  const samples=report.samples.slice(-6)
  const requests=samples.reduce((n,s)=>n+s.requests,0)
  const errors=samples.reduce((n,s)=>n+s.errors,0)
  const ms=samples.reduce((n,s)=>n+s.requests*s.averageMs,0)
  const alerts=[]
  if(samples.length===6&&samples.every(s=>s.cpu>=90))alerts.push('Высокая нагрузка на процессор.')
  if(ram(last)>=90)alerts.push('На сервере осталось меньше 11% оперативной памяти.')
  if(errors)alerts.push('Ошибки сервера за минуту · '+errors)
  if(report.failed)alerts.push('Видео с ошибками · '+report.failed+'. Проверьте раздел «Видео».')
  const minutes=Math.floor(report.uptime/60000)
  return <section className="card performance">
    <div className="row"><h2>Производительность сервера</h2><span>Обновлено в {new Date(last.at).toLocaleTimeString('ru')}</span></div>
    {!!alerts.length&&<p role="alert">{alerts.join(' ')}</p>}
    <div className="meters">{[['Процессор',s=>s.cpu],['Оперативная память',ram]].map(([label,read])=>
      <div key={label}>
        <div className="row">{label}<strong>{read(last)==null?'—':read(last)+'%'}</strong></div>
        <div className="history" role="img" aria-label={label+' за последние 15 минут'}>
          {report.samples.map(s=><i key={s.at} className={read(s)>=90?'high':''}
            style={{height:read(s)==null?0:Math.max(2,read(s))+'%'}}
            title={new Date(s.at).toLocaleTimeString('ru')+' · '+(read(s)==null?'—':read(s)+'%')}/>)}
        </div>
      </div>)}
    </div>
    <div className="eyebrow">До 15 минут с шагом 10 секунд · после перезапуска история начинается заново</div>
    <dl>{[
      ['Память сервера',last.memoryTotal?size(last.memoryUsed)+' из '+size(last.memoryTotal):'Нет данных'],
      ['Память Java',size(report.heapUsed)+' из '+size(report.heapMax)],
      ['База данных',size(report.database)],
      ['Запросы за минуту',requests],
      ['Среднее время ответа',requests?Math.round(ms/requests)+' мс':'Нет запросов'],
      ['Ошибки 5xx',errors],
      ['Видео в работе и очереди',report.queued],
      ['С запуска сайта',Math.floor(minutes/60)+' ч '+minutes%60+' мин']
    ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <small>Время обработки в приложении без админки. В Docker Desktop память и процессор относятся к виртуальной машине Linux.</small>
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
    <Performance/>
    <Storage disabled={dirty} refresh={()=>setUpdate(n=>n+1)} cloudCopy={data.connected&&copies.find(c=>c.type==='manual'&&c.uploaded)}/>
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
