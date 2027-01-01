import React,{useEffect,useState} from 'react'
import {api} from './api'
import './social.css'

const names={telegram:'Telegram',vk:'ВКонтакте'}
const states={queued:'В очереди',sending:'Отправляем',sent:'Отправлено',failed:'Ошибка',unknown:'Проверьте канал',cancelled:'Отменено'}
const categories={chapters:'Новые главы',news:'Новости',notes:'Заметки'}
const active=c=>c.chapters||c.news||c.notes

export function Social({setDirty}){
  const [data,setData]=useState(null),[edits,setEdits]=useState({})
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
  const [refresh,reload]=useState(0)
  useEffect(()=>{
    let live=true,timer
    async function poll(){
      try{
        const result=await api('social')
        if(live)setData(result)
      }catch(e){if(live)setError(e.message)}
      if(live)timer=setTimeout(poll,12000)
    }
    poll()
    return ()=>{live=false;clearTimeout(timer)}
  },[refresh])
  function change(c,patch){
    setEdits({...edits,[c.network]:{...c,...patch}})
    setDirty(true);setError('');setNotice('')
  }
  async function save(c,disconnect=false){
    const name=names[c.network]
    if(disconnect&&!confirm('Отключить '+name+' и удалить токен с сервера?'))return
    if(!disconnect&&active(c)&&!confirm('Разрешить автоматическую отправку новых публикаций в '+name+' · '+c.target+'?'))return
    setBusy(true);setError('');setNotice('')
    try{
      await api('social/'+c.network,{...c,disconnect})
      const rest={...edits}
      delete rest[c.network]
      setEdits(rest);setDirty(Object.keys(rest).length>0)
      setNotice(name+(disconnect?' отключён.':' · настройки сохранены.'))
      reload(n=>n+1)
    }catch(e){setError(e.message)}
    finally{setBusy(false)}
  }
  async function retry(j){
    if(!confirm('Убедитесь, что поста нет в '+names[j.network]+' · '+j.target+'. Отправить повторно?'))return
    setBusy(true);setError('');setNotice('')
    try{
      await api('social/retry/'+j.id,{checked:true})
      reload(n=>n+1)
    }catch(e){setError(e.message)}
    finally{setBusy(false)}
  }
  if(!data)return <p>{error||'Загружаем настройки…'}</p>
  return <fieldset disabled={busy} className="social">
    <section className="card lead">
      <h2>Публикации в соцсетях</h2>
      <p>Пост уходит при первом выходе материала на сайте, в том числе по расписанию. Редактирование и повторная публикация не создают дубликатов. Снятие с сайта не удаляет уже отправленные посты.</p>
      <p>Для главы отправим карточку с обложкой, анонс и ссылку на чтение. Для новости или заметки — карточку, текст и ссылку на все вложения. Если текст слишком длинный, используем анонс или начало записи.</p>
      {!data.base.startsWith('https://')&&<p role="alert">На локальном сайте отправка отключена. Настраивайте каналы на рабочем сайте с HTTPS.</p>}
    </section>
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    <div className="columns">{data.channels.map(saved=>{
      const c=edits[saved.network]||saved,tg=c.network==='telegram'
      return <form className="card" key={c.network} onSubmit={e=>{e.preventDefault();save(c)}}>
        <div className="row"><h2>{names[c.network]}</h2><b>{active(saved)&&saved.connected?'Включено':'Выключено'}</b></div>
        <p>{tg?'Добавьте бота в администраторы канала с правом публикации сообщений.':'Укажите сообщество, в котором вы можете публиковать от его имени. Нужен пользовательский токен администратора с доступом к стене и фотографиям.'}</p>
        <label>{tg?'Канал Telegram':'ID сообщества ВКонтакте'}
          <input required value={c.target} placeholder={tg?'@channel или -100…':'Число без минуса'} onChange={e=>change(c,{target:e.target.value.trim()})}/></label>
        <label>{tg?'Токен бота':'Токен пользователя VK'}
          <input type="password" disabled={!data.base.startsWith('https://')} autoComplete="new-password" value={c.token||''} placeholder={saved.connected?'Сохранён · введите для замены':'Введите токен'} onChange={e=>change(c,{token:e.target.value.trim()})}/></label>
        {Object.entries(categories).map(([field,label])=><label key={field} className="category">
          <input type="checkbox" checked={c[field]} onChange={e=>change(c,{[field]:e.target.checked})}/>{label}</label>)}
        <div className="actions">
          <button className="primary" disabled={!edits[c.network]}>Сохранить · {names[c.network]}</button>
          {saved.connected&&<button type="button" onClick={()=>save(c,true)}>Отключить</button>}
        </div>
      </form>
    })}</div>
    <p className="eyebrow">Токены хранятся отдельно от ZIP. Сохранение не отправляет пробный пост. После восстановления архива включите нужные каналы заново.</p>
    <section className="card">
      <div className="row"><h2>Журнал отправки</h2><button onClick={()=>reload(v=>v+1)}>Обновить</button></div>
      {!data.jobs.length&&<p>Пока нет отправок.</p>}
      {data.jobs.map(j=><div key={j.id} className="delivery">
        <div><b>{j.title}</b><div>{names[j.network]} · {j.target} · {new Date(j.created+'+03:00').toLocaleString('ru',{timeZone:'Europe/Moscow'})} МСК</div></div>
        <div><b>{states[j.state]}</b><div>{j.detail}</div></div>
        {['failed','unknown'].includes(j.state)&&<button type="button" onClick={()=>retry(j)}>Повторить</button>}
      </div>)}
    </section>
  </fieldset>
}
