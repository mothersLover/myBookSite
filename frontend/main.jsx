import React, {useState, useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import mammoth from 'mammoth/mammoth.browser'
import '@fontsource-variable/jost'
import '@fontsource-variable/literata'

async function api(url, body, method = body ? 'POST' : 'GET') {
  const headers = {'X-CSRF-TOKEN':document.querySelector('meta[name=csrf]').content}
  if (body && !(body instanceof FormData)) {
    headers['Content-Type']='application/json'
    body=JSON.stringify(body)
  }
  const r=await fetch('/admin/api/'+url,{headers,method,body})
  if(r.redirected || r.status===403) throw Error('Сессия истекла. Войдите снова в другой вкладке.')
  if(r.status===409) throw Error(url==='chapters'?'Этот номер главы уже занят.':'В книге есть главы с большими номерами.')
  if(!r.ok) throw Error('Проверьте поля и формат файла. Максимальный размер файла — 100 МБ.')
  return r.json()
}

function Admin(){
  const [books,setBooks]=useState([]), [data,setData]=useState(null)
  const [form,setForm]=useState(null), [message,setMessage]=useState(''), [busy,setBusy]=useState(false)
  const [dirty,setDirty]=useState(false)
  const isChapter=form && 'bookId' in form
  async function run(fn){
    setBusy(true);setMessage('')
    try{await fn()}catch(e){setMessage(e.message)}finally{setBusy(false)}
  }
  async function load(id){
    const list=await api('books')
    setBooks(list)
    const selected=id||list[0]?.id
    setData(selected?await api('books/'+selected):null)
    setForm(null);setDirty(false)
  }
  useEffect(()=>{run(()=>load())},[])
  useEffect(()=>{
    function warn(e){if(dirty){e.preventDefault();e.returnValue=''}}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  function change(patch){setForm({...form,...patch});setDirty(true)}
  function edit(value){setMessage('');setForm(value);setDirty(false)}
  function save(event){
    event.preventDefault()
    const action=event.nativeEvent.submitter?.value
    run(async()=>{
      if(!isChapter){await load(await api('books',form));setMessage('Книга сохранена.');return}
      const published=action==='publish'
      if(form.published && !published && !confirm('Снять главу с публикации?'))return
      const id=await api('chapters',{...form,published})
      await load(form.bookId)
      setMessage(published?'Глава опубликована.':'Черновик сохранён.')
      if(!published)setForm(await api('chapters/'+id))
    })
  }
  async function importWord(file){
    if(!file || (form.body && !confirm('Заменить текст в редакторе?')))return
    if(file.size>20*1024*1024)throw Error('Размер DOCX превышает 20 МБ.')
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
  const book=data?.book
  const next=book && Array.from({length:book.planned},(_,i)=>i+1).find(n=>!data.chapters.some(c=>c.position===n))
  return <fieldset disabled={busy}>
    <div role="status">{busy?'Загрузка…':message}</div>
    {form?<form onSubmit={save} className="editor">
      <div className="row"><h1>{isChapter?book.title:form.id?'Изменить книгу':'Новая книга'}</h1>
      <button type="button" onClick={()=>{if(!dirty||confirm('Закрыть без сохранения?'))edit(null)}}>К списку</button></div>
      {isChapter&&<label>Загрузить DOCX · только текст и абзацы
        <input type="file" accept=".docx" onChange={e=>{const f=e.target.files[0];e.target.value='';run(()=>importWord(f))}}/></label>}
      <label>Название {isChapter?'главы':'книги'}<input required maxLength={250} value={form.title} onChange={e=>change({title:e.target.value})}/></label>
      {isChapter?<><label>Номер главы<input type="number" min="1" max={book.planned} required value={form.position} onChange={e=>change({position:+e.target.value})}/></label>
        <label>Текст главы<textarea rows="14" required maxLength={1000000} value={form.body} onChange={e=>change({body:e.target.value})}/></label></>:
        <><label>Количество глав по плану<input type="number" min="1" max="2000" required value={form.planned} onChange={e=>change({planned:+e.target.value})}/></label>
        <label>Аннотация<textarea rows="6" maxLength={5000} value={form.description} onChange={e=>change({description:e.target.value})}/></label></>}
      <div className="row">{isChapter?<><button value="draft">{form.published?'Снять с публикации':'Сохранить черновик'}</button>
        {form.id>0&&!dirty&&<a target="_blank" rel="noopener" href={'/admin/preview/'+form.id}>Предпросмотр</a>}
        <button className="primary" value="publish">{form.published?'Обновить на сайте':'Опубликовать'}</button></>:<button className="primary">Сохранить книгу</button>}</div>
    </form>:<>
      <div className="row"><h1>Мои книги</h1>
      {book&&<select aria-label="Выбрать книгу" value={book.id} onChange={e=>run(()=>load(e.target.value))}>{books.map(b=><option key={b.id} value={b.id}>{b.title}</option>)}</select>}
      <button onClick={()=>edit({id:0,title:'',description:'',planned:1})}>+ Новая книга</button></div>
      {book?<><div className="row"><h2>{book.title}</h2><button onClick={()=>edit(book)}>Изменить книгу</button></div>
      <p>Опубликовано {data.chapters.filter(c=>c.published).length} из {book.planned}</p>
      {next?<button className="primary" onClick={()=>edit({id:0,bookId:book.id,title:'',position:next,body:'',published:false})}>+ Добавить главу</button>:<p>Для добавления глав увеличьте их количество в настройках книги.</p>}
      {data.chapters.map(c=><div className="row line" key={c.id}><strong>{c.position}. {c.title}</strong>
        <a href={c.published?'/read/'+c.id:'/admin/preview/'+c.id} target="_blank" rel="noopener">{c.published?'Опубликована':'Черновик'}</a>
        <button onClick={()=>run(async()=>edit(await api('chapters/'+c.id)))}>Изменить</button></div>)}
      <h2>Файлы для скачивания</h2><p>После выхода первой главы файлы доступны всем. Обновляйте их вручную.</p>
      {['epub','pdf'].map(fmt=><div className="row line" key={fmt}><strong>{fmt.toUpperCase()} · {data.formats.includes(fmt)?'Загружен':'Нет файла'}</strong>
        <input aria-label={fmt} type="file" accept={'.'+fmt} onChange={e=>{const f=e.target.files[0];if(f)run(()=>fileAction(fmt,f));e.target.value=''}}/>
        {data.formats.includes(fmt)&&<button onClick={()=>run(()=>fileAction(fmt))}>Удалить</button>}</div>)}</>:<p>Создайте первую книгу, затем добавьте главу.</p>}
    </>}
  </fieldset>
}
createRoot(document.getElementById('root')).render(<Admin/>)
