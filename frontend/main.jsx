import React, {useState, useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import mammoth from 'mammoth/mammoth.browser'
import '@fontsource-variable/jost'
import '@fontsource-variable/literata'

import '@fontsource-variable/literata/wght-italic.css'
import {ChapterEditor} from './ChapterEditor'
import {readWord} from './word'
import {Batch,Release} from './Schedule'
import {Dashboard,Listing} from './Library'
import './cabinet.css'

import {Homepage} from './Homepage'
import {Cycles} from './Cycles'
import {api} from './api'
import {Media,Picker,Attachments} from './Media'
import {Social} from './Social'
import {SystemPanel} from './SystemPanel'
import {Statistics} from './Statistics'
import {Settings} from './Settings'

const tabs=['Сводка','Главная','Книги','Циклы','Главы','Новости и заметки','Видео','Файлы','Автопубликация','Статистика','Настройки','Система']
const blank={id:0,title:'',body:'',published:false,revision:0,mode:'draft'}

function Admin(){
  const [cycles,setCycles]=useState([])
  const [books,setBooks]=useState([]), [data,setData]=useState(null)
  const [posts,setPosts]=useState([]),[settings,setSettings]=useState({})
  const [tab,setTab]=useState(tabs[0]),[batch,setBatch]=useState(false)
  const [report,setReport]=useState(null)
  const [versions,setVersions]=useState([])
  const [form,setForm]=useState(null), [message,setMessage]=useState(''), [busy,setBusy]=useState(false)
  const [dirty,setDirty]=useState(false)
  const isChapter=form && 'bookId' in form
  const isPost=form && 'kind' in form
  const book=data?.book, items=data?.chapters||[]
  async function run(fn){
    setBusy(true);setMessage('')
    try{await fn()}catch(e){setMessage(e.message)}finally{setBusy(false)}
  }
  async function load(id){
    const [list,news,options,catalog]=await Promise.all([api('books'),api('posts'),api('settings'),api('cycles')])
    const selected=id||list[0]?.id
    const details=selected?await api('books/'+selected):null
    setCycles(catalog);setBooks(list);setPosts(news);setSettings(options);setData(details)
    setForm(null);setDirty(false);setBatch(false)
  }
  useEffect(()=>{run(()=>load())},[])
  useEffect(()=>{
    if(form||batch||busy||dirty||tab==='Система')return
    let active=true
    const timer=setInterval(async()=>{
      try{
        const details=book?await api('books/'+book.id):null
        const news=await api('posts')
        if(active){setData(details);setPosts(news)}
      }catch(e){if(active)setMessage(e.message)}
    },15000)
    return ()=>{active=false;clearInterval(timer)}
  },[book?.id,form,batch,busy,dirty,tab])
  useEffect(()=>{
    function warn(e){if(dirty){e.preventDefault();e.returnValue=''}}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  function go(target){
    if(target===tab&&['Циклы','Главная','Система','Настройки','Автопубликация'].includes(tab))return
    if(dirty&&!confirm('Закрыть без сохранения?'))return
    run(async()=>{await load(tab==='Система'?null:book?.id);setTab(target);window.scrollTo(0,0)})
  }
  function change(patch){setForm(current=>({...current,...patch}));setDirty(true)}
  function edit(value){
    setMessage('');setReport(null);setVersions([]);setForm(value);setDirty(false);window.scrollTo(0,0)
  }
  function open(item){
    run(async()=>{
      const post=tab==='Новости и заметки'
      const path=(post?'posts/':'chapters/')+item.id
      const value=await api(path)
      edit({...value,mode:value.published?'now':value.scheduledAt?'schedule':'draft',
        wasScheduled:!!value.scheduledAt,scheduledAt:value.scheduledAt?.slice(0,16)})
      if(!post)setVersions(await api(path+'/versions'))
    })
  }
  function save(event){
    event.preventDefault()
    run(async()=>{
      if(!isChapter&&!isPost){
        await load(await api('books',form));setTab('Главы');setMessage('Книга сохранена.');return
      }
      const published=form.mode==='now'
      if(form.published && !published && !confirm('Снять с публикации?'))return
      const {mode,wasScheduled,...values}=form
      await api(isChapter?'chapters':'posts',{...values,published,scheduledAt:mode==='schedule'?form.scheduledAt:null})
      await load(book?.id)
      setTab(isChapter?'Главы':'Новости и заметки')
      setMessage(published?'Опубликовано.':mode==='schedule'?'Время выпуска сохранено.':'Черновик сохранён.')
      window.scrollTo(0,0)
    })
  }
  async function importWord(file){
    if(!file || (form.body && !confirm('Заменить текст в редакторе?')))return
    if(file.size>20*1024*1024)throw Error('Размер DOCX превышает 20 МБ.')
    if(isChapter){
      const imported=await readWord(file)
      setReport(imported.report)
      change({body:imported.body,rich:true,title:form.title||file.name.replace(/\.docx$/i,'')})
      setMessage('DOCX загружен в редактор. Проверьте текст перед сохранением.')
      return
    }
    const {value}=await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()})
    if(!value.trim())throw Error('В документе нет текста.')
    change({body:value.trim(),title:form.title||file.name.replace(/\.docx$/i,'')})
    setMessage('Текст импортирован. Проверьте абзацы перед сохранением.')
  }
  async function fileAction(fmt,file){
    const url='books/'+data.book.id+'/files/'+fmt
    if(file){
      const body=new FormData()
      body.append('file',file)
      await api(url,body)
    }else if(confirm('Удалить файл '+fmt.toUpperCase()+'?')) await api(url,null,'DELETE')
    else return
    await load(data.book.id)
    setMessage(file?'Файл загружен.':'Файл удалён.')
  }

  const next=book && Array.from({length:book.planned},(_,i)=>i+1).find(n=>!items.some(c=>c.position===n))
  const add=next?<button className="primary" onClick={()=>edit({...blank,bookId:book.id,position:next,part:''})}>+ Добавить главу</button>:null
  const create=<button className="primary" onClick={()=>edit({id:0,title:'',description:'',planned:1})}>+ Новая книга</button>
  const needsBook=['Сводка','Главы','Файлы'].includes(tab)
  return <fieldset disabled={busy} className="layout">
    <aside><b>{settings.author||'Кабинет автора'}</b>
      <nav>{tabs.map(t=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>go(t)}>{t}</button>)}</nav>
      <div><a href="/" target="_blank" rel="noopener">Открыть сайт ↗</a>
      <button form="logout" type="submit">Выйти</button></div>
    </aside>
    <div className="workspace">
      <div className="row"><h1>{form?(isChapter?'Глава':isPost?'Запись':form.id?'Изменить книгу':'Новая книга'):tab}</h1>
        {form?<button onClick={()=>go(tab)}>К списку</button>:needsBook&&book&&
          <select aria-label="Выбрать книгу" value={book.id} onChange={e=>run(()=>load(e.target.value))}>
            {books.map(b=><option key={b.id} value={b.id}>{b.title}</option>)}</select>}
      </div>
      <div role="status">{busy?'Загрузка…':message}</div>
      {form?<form onSubmit={save} className={isChapter||isPost?'editing':''}>
        <section className="card">
        {isChapter&&<h2>{book.title}</h2>}
        {isPost&&<Attachments value={form.attachments} choose={files=>change({attachments:files,attachment:files[0]||null})}/>}
        {isPost&&<label>Вид<select value={form.kind} onChange={e=>change({kind:e.target.value})}><option>Новость</option><option>Заметка</option></select></label>}
        {(isChapter||isPost)&&<label>Загрузить DOCX · {isChapter?'с форматированием, до 20 МБ':'только текст и абзацы'}
          <input type="file" accept=".docx" onChange={e=>{const f=e.target.files[0];e.target.value='';run(()=>importWord(f))}}/></label>}
        {isChapter&&report&&<div className="import-report">
          Сносок — {report.notes}, иллюстраций — {report.images}.
          {report.tracked&&<p>В Word есть отслеживаемые правки. Импортирован итоговый текст без истории изменений. Проверьте исправленные места.</p>}
          {report.dashItems>0&&<p>Пунктов с дефисом или тире, перенесённых как отдельные абзацы, — {report.dashItems}. Уже набранные знаки сохранены.</p>}
          {report.warnings.length>0&&<details><summary>Проверьте оформление · {report.warnings.length} предупреждений</summary>
            {report.warnings.map(w=><p key={w}>{w}</p>)}</details>}
        </div>}
        <label>Название {isChapter?'главы':isPost?'записи':'книги'}<input required maxLength={250} value={form.title} onChange={e=>change({title:e.target.value})}/></label>
        {isChapter&&<div className="toolbar">
          <label>Номер главы<input type="number" min="1" max={book.planned} required value={form.position} onChange={e=>change({position:+e.target.value})}/></label>
          <label>Часть книги<input maxLength={150} list="parts" value={form.part} onChange={e=>change({part:e.target.value})}/></label>
          <datalist id="parts">{[...new Set(items.map(c=>c.part).filter(Boolean))].map(x=><option key={x}>{x}</option>)}</datalist>
        </div>}
        {isChapter?<ChapterEditor {...{form,change,busy}}/>:isPost?<label>Текст<textarea rows="14" required maxLength={1000000} value={form.body} onChange={e=>change({body:e.target.value})}/></label>:
          <><label>Количество глав по плану<input type="number" min="1" max="2000" required value={form.planned} onChange={e=>change({planned:+e.target.value})}/></label>
          <label>Аннотация<textarea rows="6" maxLength={5000} value={form.description} onChange={e=>change({description:e.target.value})}/></label>
          <p className="eyebrow">Начало аннотации используется в описании страницы книги для поисковиков.</p>
          <div className="asset-controls">
            <Picker kind="image" label="Выбрать обложку" value={form.cover} choose={f=>change({cover:f?.id||null})}/>
            <Picker kind="video" label="Выбрать трейлер" value={form.trailer} choose={f=>change({trailer:f?.id||null})}/>
          </div>
          <button className="primary">Сохранить книгу</button></>}
        {versions.length>0&&<details><summary>Предыдущие версии ({versions.length})</summary>
          <p>Выберите версию, чтобы подставить текст и название. Изменения вступят в силу после сохранения.</p>
          {versions.map(v=><button type="button" className="task" key={v.revision} onClick={()=>run(async()=>{
            if(!dirty||confirm('Заменить текущий текст и название?')){
              setReport(null);change(await api('chapters/'+form.id+'/versions/'+v.revision))
              setMessage('Версия загружена в редактор. Проверьте текст и сохраните изменения.')
            }
          })}>{v.saved} · {v.title}</button>)}
        </details>}
        </section>
        {(isChapter||isPost)&&<Release form={form} change={change} items={isPost?[]:items}/>}
      </form>:needsBook&&!book&&tab!=='Файлы'?<section className="card lead"><h2>Начните с первой книги</h2>
        <p>Задайте название и количество глав, затем добавьте текст или загрузите DOCX.</p>{create}</section>:
      tab==='Автопубликация'?<Social setDirty={setDirty}/>:
      tab==='Статистика'?<Statistics/>:
      tab==='Система'?<SystemPanel {...{dirty,setDirty}}/>:
      tab==='Сводка'?<Dashboard {...{book,items,open,go,add}}/>:
      tab==='Главная'?<Homepage {...{books,settings,dirty,setDirty,run}} notify={setMessage} reload={()=>load(book?.id)}/>:
      tab==='Циклы'?<Cycles {...{cycles,books,run,dirty,setDirty}} notify={setMessage}
          reload={()=>load(book?.id)} chapters={id=>run(async()=>{await load(id);setTab('Главы')})}/>:
      tab==='Книги'?<>{create}{books.map(b=><section className="card" key={b.id}>
        <h2>{b.title}</h2>
        {cycles.filter(c=>c.volumes.some(v=>v.bookId===b.id)).map(c=><button className="link" key={c.series.id} onClick={()=>go('Циклы')}>
          {c.series.title} · Книга {c.volumes.find(v=>v.bookId===b.id).position}</button>)}
        <p>{b.description}</p><div className="actions">
          <button onClick={()=>edit(b)}>Изменить книгу</button>
          <button onClick={()=>run(async()=>{await load(b.id);setTab('Главы')})}>Главы →</button></div>
      </section>)}</>:
      tab==='Главы'?batch?<Batch items={items} close={()=>setBatch(false)} onSave={payload=>run(async()=>{
        await api('schedule',{bookId:book.id,...payload});await load(book.id);setMessage('Расписание сохранено.')
      })}/>:<>
        <div className="actions">{add||<button onClick={()=>edit(book)}>Изменить количество глав</button>}
        {items.some(c=>!c.published&&!c.scheduledAt)&&<button onClick={()=>{setMessage('');setBatch(true)}}>Расставить даты подряд</button>}</div>
        <Listing key={book.id} {...{items,open}}/></>:
      tab==='Новости и заметки'?<><button className="primary" onClick={()=>edit({...blank,kind:'Новость'})}>+ Новая запись</button>
        <p>Анонсы вышедших глав появляются в <a href="/news" target="_blank">ленте сайта</a> автоматически.</p>
        <Listing items={posts} open={open} posts/></>:
      tab==='Видео'?<><p>Загрузите ролик, укажите описание и источник, затем отметьте «Опубликовать в разделе „Видео“ и RSS». Обработка длинного видео может занять несколько минут.</p>
        <div className="row"><a href="/videos" target="_blank" rel="noopener">Открыть видео на сайте ↗</a><a href="/rss.xml" target="_blank" rel="noopener">RSS-лента ↗</a></div>
        <Media key="video" kind="video"/></>:
      tab==='Файлы'?<><Media/>{book&&<section className="card">
      <h2>Файлы для скачивания</h2><p>После выхода первой главы файлы доступны всем. Обновляйте их вручную.</p>
      {['epub','pdf'].map(fmt=><div className="row line" key={fmt}><strong>{fmt.toUpperCase()} · {data.formats.includes(fmt)?'Загружен':'Нет файла'}</strong>
        <input aria-label={fmt} type="file" accept={'.'+fmt} onChange={e=>{const f=e.target.files[0];if(f)run(()=>fileAction(fmt,f));e.target.value=''}}/>
        {data.formats.includes(fmt)&&<button onClick={()=>run(()=>fileAction(fmt))}>Удалить</button>}</div>)}
      </section>}</>:<Settings key={JSON.stringify(settings)} {...{settings,books,dirty,setDirty,run}}
        notify={setMessage} reload={()=>load(book?.id)}/>}
    </div>
  </fieldset>
}
createRoot(document.getElementById('root')).render(<Admin/>)
