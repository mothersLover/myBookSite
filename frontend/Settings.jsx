import React,{useState} from 'react'
import {api} from './api'

function safeLink(url){
  try{
    const parsed=new URL(url)
    return parsed.protocol==='https:'&&!parsed.username&&!parsed.password
  }catch{return false}
}

export function Settings({settings,books,dirty,setDirty,run,notify,reload}){
  const [form,setForm]=useState(settings)
  const {links}=form
  function change(values){
    setForm({...form,...values})
    setDirty(true)
    notify('')
  }
  function update(i,values){
    change({links:links.map((link,n)=>n===i?{...link,...values}:link)})
  }
  function move(i,offset){
    const copy=links.slice()
    copy.splice(i+offset,0,copy.splice(i,1)[0])
    change({links:copy})
  }
  function save(event){
    event.preventDefault()
    run(async()=>{
      await api('settings',form)
      await reload()
      notify('Настройки сохранены.')
      window.scrollTo(0,0)
    })
  }
  return <form className="profile-form" onSubmit={save}>
    <section className="card lead">
      <h2>Сайт автора</h2>
      <div className="columns">
        <label>Имя автора<input required maxLength={120} value={form.author} onChange={e=>change({author:e.target.value})}/></label>
        <label>Название сайта<input maxLength={120} placeholder={form.author} value={form.title} onChange={e=>change({title:e.target.value})}/></label>
      </div>
      <div className="eyebrow">Название появится во вкладке главной страницы и в карточках публикаций. Если оставить поле пустым, используем имя автора.</div>
      <label>Книга на главной<select value={form.featured||''} onChange={e=>change({featured:+e.target.value||null})}>
        <option value="">Последняя добавленная</option>{books.map(b=><option key={b.id} value={b.id}>{b.title}</option>)}
      </select></label>
      <div className="eyebrow">Книга появится после выхода первой главы. Иллюстрации и слайдер настраиваются в разделе «Главная».</div>
    </section>
    <section className="card">
      <h2>Об авторе</h2>
      <p>Текст, почта и видимые ссылки появятся внизу страниц сайта. Оставьте ненужные поля пустыми.</p>
      <label>Коротко о себе<textarea rows={4} maxLength={1500} value={form.bio} onChange={e=>change({bio:e.target.value})}/></label>
      <label>Публичная почта<input type="email" placeholder="author@example.com" maxLength={254} value={form.email} onChange={e=>change({email:e.target.value})}/></label>
    </section>
    <section className="card">
      <h2>Соцсети и другие ссылки</h2>
      <p>Добавьте Telegram, ВКонтакте, YouTube или любую другую страницу с адресом https://.</p>
      {links.map((link,i)=><fieldset className="social-entry" key={i}>
        <legend>Ссылка {i+1}</legend>
        <div className="social-fields">
          <label>Подпись<input required maxLength={60} value={link.label} placeholder="Telegram" onChange={e=>update(i,{label:e.target.value})}/></label>
          <label>Адрес<input type="url" required pattern="https://.+" maxLength={1024} value={link.url} placeholder="https://t.me/…" onChange={e=>update(i,{url:e.target.value})}/></label>
        </div>
        <div className="row">
          <label className="check"><input type="checkbox" checked={link.visible} onChange={e=>update(i,{visible:e.target.checked})}/> Показывать на сайте</label>
          {safeLink(link.url)&&<a href={link.url} target="_blank" rel="noopener noreferrer">Проверить ↗</a>}
          <button type="button" disabled={!i} onClick={()=>move(i,-1)}>↑ Выше</button>
          <button type="button" disabled={i===links.length-1} onClick={()=>move(i,1)}>↓ Ниже</button>
          <button type="button" className="link" onClick={()=>change({links:links.filter((_,n)=>n!==i)})}>Удалить</button>
        </div>
      </fieldset>)}
      <button type="button" disabled={links.length>=20} onClick={()=>change({links:[...links,{label:'',url:'',visible:true}]})}>+ Добавить ссылку</button>
    </section>
    <div className="actions">
      <button className="primary" disabled={!dirty}>Сохранить настройки</button>
      <button type="button" disabled={!dirty} onClick={()=>{setForm(settings);setDirty(false);notify('')}}>Отменить изменения</button>
    </div>
  </form>
}
