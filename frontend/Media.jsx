import React,{useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {api} from './api'
import './media.css'

const kinds={image:'Изображения',video:'Видео',document:'Документы'}
const accept={image:'.jpg,.jpeg,.png,.webp',video:'.mp4,.mov,.webm',document:'.pdf,.epub,.docx'}
const url=(item,variant='thumb')=>'/media/'+item.id+'/'+variant
const size=n=>n<1048576?Math.ceil(n/1024)+' КБ':(n/1048576).toFixed(1)+' МБ'

function Thumb({item}){
  return item.kind==='document'?<span className="filetype">{item.extension.toUpperCase()}</span>:
    <img alt="" loading="lazy" src={url(item)}/>
}

function Cards({items,select,checked}){
  return <div className="tiles">{items.map(item=>
    <button type="button" className="tile" key={item.id} data-id={item.id} aria-pressed={checked?.includes(item.id)} onClick={()=>select(item)}>
      {checked?.includes(item.id)&&<b>✓ {checked.indexOf(item.id)+1}</b>}
      <Thumb item={item}/>
      <strong>{item.title}</strong>
      <span>{item.kind==='video'?'▶ ':''}{item.listedAt?'В разделе «Видео»':item.visible?'Для читателей':'Только я'} · {size(item.bytes)}</span>
    </button>)}</div>
}

export function Details({initial,close,update,remove}){
  const [file,setFile]=useState({...initial,listed:!!initial.listedAt}),[used,setUsed]=useState([])
  const [error,setError]=useState(''),[busy,setBusy]=useState(false)
  const ref=useRef()
  const changed=Object.keys(file).some(key=>file[key]!== (key==='listed'?!!initial.listedAt:initial[key]))
  const visual=file.kind!=='document'
  useEffect(()=>{
    ref.current.showModal()
    api('media/'+file.id+'/usage').then(setUsed).catch(e=>setError(e.message))
  },[])
  useEffect(()=>{
    const warn=e=>{if(changed){e.preventDefault();e.returnValue=''}}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[changed])
  function exit(){
    if(!busy&&(!changed||confirm('Закрыть без сохранения изменений?')))close()
  }
  async function send(deleting){
    if(deleting&&!confirm('Удалить «'+file.title+'» и все его копии?'))return
    setBusy(true);setError('')
    try{
      const path='media/'+file.id
      if(deleting){await api(path,null,'DELETE');remove(file.id)}
      else update(await api(path,file))
      close()
    }catch(e){setError(e.message);setBusy(false)}
  }
  const field=(key,label,required=false)=><label>{label}<input required={required} maxLength={key==='title'?250:1000}
    value={file[key]} onChange={e=>setFile({...file,[key]:e.target.value})}/></label>
  return createPortal(<dialog className="media-dialog" ref={ref} onCancel={e=>{e.preventDefault();exit()}}>
    <div className="row"><h2>Сведения о файле</h2><button onClick={exit}>Закрыть</button></div>
    <div className="metadata">
      <section>
        {file.kind==='video'?<video controls playsInline preload="metadata" poster={url(file,'display')}>
          <source src={url(file,'stream.mp4')} type="video/mp4"/></video>:
          visual?<img alt={file.description} src={url(file,'display')}/>:<Thumb item={file}/>}
        <p>{file.filename} · {size(file.bytes)}</p>
        {file.archived?<p>Оригинал в резервной копии. <a href={url(file,'stream')} download>Скачать MP4</a></p>:
          <a href={url(file,'original')} download>Скачать оригинал</a>}
        <h3>Где используется</h3>
        {used.length?used.map((label,i)=><p key={i}>{label}</p>):<p>Пока нет привязок.</p>}
      </section>
      <form onSubmit={e=>{e.preventDefault();e.stopPropagation();send(false)}}>
        <fieldset disabled={busy}>
          {field('title','Название',true)}
          {field('description','Описание',visual&&file.visible)}
          {field('caption','Подпись')}
          {visual&&<label className="ai-check"><input type="checkbox" checked={file.ai} onChange={e=>setFile({...file,ai:e.target.checked})}/>Создано с помощью нейросети</label>}
          {field('credit','Источник и лицензия',visual&&file.visible&&!file.ai)}
          <label>Кто видит<select value={file.visible?'public':'private'} onChange={e=>setFile({...file,visible:e.target.value==='public',listed:e.target.value==='public'&&file.listed})}>
            <option value="private">Только я</option><option value="public">Читатели после публикации</option>
          </select></label>
          {file.kind==='video'&&<label className="ai-check"><input type="checkbox" checked={file.listed}
            onChange={e=>setFile({...file,listed:e.target.checked,visible:e.target.checked||file.visible})}/>
            Опубликовать в разделе «Видео» и RSS</label>}
          {initial.listedAt&&<p><a target="_blank" rel="noopener" href={'/videos/'+file.id}>Смотреть на сайте</a> · <a target="_blank" rel="noopener" href={'/cards/videos/'+file.id+'.jpg'}>Карточка ссылки</a></p>}
          <p>{file.listed?'После сохранения ролик будет доступен всем.':file.visible?'Доступ откроется вместе с книгой, главой или записью.':'Файл скрыт от читателей во всех публикациях.'}</p>
          {error&&<p role="alert">{error}</p>}
          <div className="row"><button className="primary">Сохранить</button>
            {remove&&<button type="button" className="remove" onClick={()=>send(true)}>Удалить</button>}</div>
        </fieldset>
      </form>
    </div>
  </dialog>,document.body)
}

export function Media({kind,pick,checked}){
  const [files,setFiles]=useState([]),[selected,setSelected]=useState(null)
  const [query,setQuery]=useState(''),[type,setType]=useState(kind||''),[visibility,setVisibility]=useState('')
  const [status,setStatus]=useState('Загрузка…'),[busy,setBusy]=useState(false)
  const input=useRef()
  const [jobs,setJobs]=useState([]),[revision,reload]=useState(0)
  const [queueError,setQueueError]=useState('')
  useEffect(()=>{
    let active=true,timer
    async function refresh(){
      try{
        const pending=kind&&kind!=='video'?[]:await api('video-jobs')
        if(!active)return
        const items=await api('media')
        if(!active)return
        setFiles(items);setJobs(pending);setQueueError('')
        setStatus(old=>old==='Загрузка…'?'':old)
        if(pending.some(job=>job.state!=='failed'))timer=setTimeout(refresh,2500)
      }catch(e){if(active){setQueueError(e.message);timer=setTimeout(refresh,10000)}}
    }
    refresh()
    return ()=>{active=false;clearTimeout(timer)}
  },[kind,revision])
  async function queueAction(job,retry){
    if(!retry&&!confirm('Удалить исходный файл «'+job.filename+'» из очереди?'))return
    try{
      const path='video-jobs/'+job.id
      if(retry)await api(path+'/retry',{})
      else await api(path,null,'DELETE')
    }catch(e){setStatus(e.message)}
    finally{reload(v=>v+1)}
  }
  function update(asset){setFiles(old=>[asset,...old.filter(a=>a.id!==asset.id)])}
  async function upload(list){
    if(!list.length||busy)return
    setBusy(true)
    const errors=[]
    let queued=0
    for(const [i,file] of list.entries()){
      setStatus('Загрузка · '+(i+1)+' из '+list.length+' · '+file.name)
      try{
        const video=/\.(mp4|mov|webm)$/i.test(file.name)
        if(kind==='video'&&!video)throw Error('Выберите MP4, MOV или WebM.')
        const limit=video?500:100
        if(file.size>limit*1048576)throw Error('Размер превышает '+limit+' МБ.')
        const form=new FormData()
        form.append('file',file)
        const asset=await api('media',form)
        if(asset.state){
          queued++
          setQuery('');setVisibility('');setType(kind||'')
          reload(v=>v+1)
          continue
        }
        update(asset)
        setQuery('');setVisibility('');setType(kind||'')
        if(list.length===1)setSelected(asset)
      }catch(e){errors.push(file.name+' — '+e.message)}
    }
    setStatus(errors.length?errors.join(' · '):queued?'Отправлено в обработку · '+queued+'. Когда видео появится ниже, откройте его для публикации.':'Загружено файлов — '+list.length+'. Новые файлы видны только вам.')
    setBusy(false)
  }
  const filtered=files.filter(f=>(!type||f.kind===type)&&(!visibility||visibility===(f.visible?'public':'private'))&&
    [f.title,f.filename,f.description,f.credit,f.caption].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="media-library">
    <div className="dropzone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();upload([...e.dataTransfer.files])}}>
      <div><b>Перетащите файлы сюда</b><p>{kind?accept[kind]:'JPG, PNG, WebP, MP4, MOV, WebM, PDF, EPUB, DOCX'} · {kind==='video'?'до 500 МБ':kind?'до 100 МБ':'видео до 500 МБ, остальные до 100 МБ'}</p></div>
      <input type="file" hidden ref={input} multiple accept={accept[kind]||Object.values(accept).join(',')}
        onChange={e=>{upload([...e.target.files]);e.target.value=''}}/>
      <button type="button" disabled={busy} className="primary" onClick={()=>input.current.click()}>{kind==='video'?'+ Загрузить видео':'+ Загрузить файлы'}</button>
    </div>
    {status&&<p role="status">{status}</p>}
    {queueError&&<p role="alert">{queueError}</p>}
    {!!jobs.length&&<section className="video-queue">
      <h3>Очередь видео · {jobs.length}</h3>
      <p>После окончания загрузки вкладку можно закрыть. Обработка продолжится на сервере. Готовые видео видны только вам.</p>
      {jobs.map(job=><div key={job.id} className="row">
        <div><b>{job.filename}</b> · {size(job.bytes)}
          <div>{job.state==='processing'?'Создаём превью и MP4…':job.state==='queued'?'Ожидает обработки':job.error}</div></div>
        {job.state==='failed'&&<button type="button" onClick={()=>queueAction(job,true)}>Повторить</button>}
        {job.state!=='processing'&&<button type="button" onClick={()=>queueAction(job,false)}>Убрать из очереди</button>}
      </div>)}
    </section>}
    <div className="filters">
      <input type="search" aria-label="Поиск файлов" placeholder="Поиск по названию, подписи, источнику" value={query} onChange={e=>setQuery(e.target.value)}/>
      {!kind&&<select aria-label="Тип файла" value={type} onChange={e=>setType(e.target.value)}>
        <option value="">Все типы</option>{Object.entries(kinds).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>}
      <select aria-label="Доступ" value={visibility} onChange={e=>setVisibility(e.target.value)}>
        <option value="">Любой доступ</option><option value="private">Только я</option><option value="public">Для читателей</option></select>
    </div>
    {pick&&<p>{checked?'Отметьте файлы в нужном порядке.':'Выберите файл для вставки.'} Личные файлы будут скрыты на сайте.</p>}
    {filtered.length?<Cards items={filtered} select={pick||setSelected} checked={checked}/>:<p>{files.length?'Нет подходящих файлов.':'Медиатека пока пуста.'}</p>}
    {selected&&<Details initial={selected} close={()=>setSelected(null)} update={asset=>{update(asset);setStatus('Сведения сохранены.')}}
      remove={id=>{setFiles(files.filter(f=>f.id!==id));setStatus('Файл удалён.')}}/>}
  </section>
}

export function Attachments({value=[],choose}){
  const ref=useRef()
  const [details,setDetails]=useState(null)
  const [picked,setPicked]=useState(null),[files,setFiles]=useState([]),[error,setError]=useState('')
  const open=picked!==null
  useEffect(()=>{
    if(open){ref.current.showModal();return}
    let active=true
    api('media').then(list=>{if(active){setFiles(list);setError('')}}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[open])
  function move(i,offset){
    const list=value.slice()
    list.splice(i+offset,0,list.splice(i,1)[0])
    choose(list)
  }
  function toggle(file){
    setPicked(list=>list.includes(file.id)?list.filter(id=>id!==file.id):[...list,file.id])
  }
  return <section className="post-files">
    <div className="row"><b>Вложения · {value.length}</b><button type="button" onClick={()=>setPicked(value)}>Выбрать файлы</button></div>
    <p>Первое открытое изображение или видео станет обложкой анонса. Личные файлы читатели не увидят.</p>
    {error&&<p role="alert">{error}</p>}
    {value.map((id,i)=>{
      const file=files.find(f=>f.id===id)
      return <div key={id} className="chosen">
        {file&&<Thumb item={file}/>}
        <span>{i+1}. {file?.title||'Файл'}{file&&!file.visible?' · Только я':''}</span>
        {file&&<button type="button" onClick={()=>setDetails(file)}>Доступ и подпись</button>}
        <button type="button" aria-label={'Вверх '+(i+1)} disabled={!i} onClick={()=>move(i,-1)}>↑</button>
        <button type="button" aria-label={'Вниз '+(i+1)} disabled={i===value.length-1} onClick={()=>move(i,1)}>↓</button>
        <button type="button" onClick={()=>choose(value.filter(v=>v!==id))}>Убрать</button>
      </div>
    })}
    {details&&<Details initial={details} close={()=>setDetails(null)}
      update={file=>setFiles(list=>list.map(f=>f.id===file.id?file:f))}/>}
    {open&&createPortal(<dialog className="media-dialog" ref={ref} onCancel={()=>setPicked(null)}>
      <div className="row attachment-header"><h2>Вложения</h2>
        <button type="button" onClick={()=>setPicked(null)}>Отмена</button>
        <button type="button" className="primary" onClick={()=>{choose(picked);setPicked(null)}}>Готово · {picked.length}</button>
      </div>
      <Media pick={toggle} checked={picked}/>
    </dialog>,document.body)}
  </section>
}

export function Picker({kind,label,value,choose,inline=false}){
  const ref=useRef()
  const [open,setOpen]=useState(false),[selected,setSelected]=useState(null)
  useEffect(()=>{
    if(value&&value!==selected?.id)api('media').then(data=>setSelected(data.find(f=>f.id===value))).catch(()=>setSelected(null))
    if(!value)setSelected(null)
  },[value])
  useEffect(()=>{if(open)ref.current.showModal()},[open])
  return <>
    <button type="button" onClick={()=>setOpen(true)}>{label}</button>
    {!inline&&value&&<div className="chosen">
      {selected&&<><Thumb item={selected}/><span>{selected.title}{!selected.visible?' · Только я':''}</span></>}
      <button type="button" onClick={()=>choose(null)}>Убрать</button></div>}
    {open&&createPortal(<dialog className="media-dialog" ref={ref} onCancel={()=>setOpen(false)}>
      <div className="row"><h2>{label}</h2><button type="button" onClick={()=>setOpen(false)}>Закрыть</button></div>
      <Media kind={kind} pick={asset=>{setOpen(false);if(!inline)setSelected(asset);choose(asset)}}/>
    </dialog>,document.body)}
  </>
}
