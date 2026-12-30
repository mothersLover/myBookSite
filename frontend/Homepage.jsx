import React,{useEffect,useRef,useState} from 'react'
import {api} from './api'
import {Details} from './Media'
import './homepage.css'

export function Homepage({books,settings,dirty,setDirty,run,notify,reload}){
  const [images,setImages]=useState([]),[albums,setAlbums]=useState({})
  const [ready,setReady]=useState(false),[selected,setSelected]=useState(null)
  const [featured,setFeatured]=useState(settings.featured)
  const [bookId,setBookId]=useState(settings.featured||books.find(b=>b.released)?.id||books[0]?.id)
  const [ai,setAi]=useState(false),[credit,setCredit]=useState(''),[query,setQuery]=useState('')
  const [progress,setProgress]=useState('')
  const input=useRef()
  const album=albums[bookId]||{bookId,slides:[],seconds:6,revision:0}
  const index=new Map(images.map(img=>[img.id,img]))
  const slides=album.slides.map(id=>index.get(id)).filter(Boolean)
  const available=images.filter(i=>!album.slides.includes(i.id)&&
    (i.title+' '+i.filename).toLowerCase().includes(query.trim().toLowerCase()))
  function refresh(){
    return Promise.all([api('media'),api('galleries')]).then(([files,items])=>{
      setImages(files.filter(f=>f.kind==='image'))
      setAlbums(Object.fromEntries(items.map(a=>[a.bookId,a])))
      setReady(true)
    })
  }
  useEffect(()=>{refresh().catch(e=>notify(e.message))},[])
  function update(patch){
    setAlbums(prev=>({...prev,[bookId]:{...album,...patch,modified:true}}))
    setDirty(true)
  }
  function move(i,delta){
    const order=[...album.slides]
    const [item]=order.splice(i,1)
    order.splice(i+delta,0,item)
    update({slides:order})
  }
  async function upload(files){
    if(!files.length)return
    const added=[],errors=[]
    try{
      for(const [i,file] of files.entries()){
        setProgress('Загрузка и обработка · '+(i+1)+' из '+files.length)
        try{
          if(!/\.(jpe?g|png|webp)$/i.test(file.name)||file.size>104857600)
            throw Error('Выберите JPG, PNG или WebP до 100 МБ.')
          const data=new FormData()
          data.append('file',file)
          let asset=await api('media',data)
          if(ai||credit.trim()){
            asset=await api('media/'+asset.id,{...asset,visible:true,ai,credit,description:asset.title})
          }
          added.push(asset)
        }catch(e){errors.push(file.name+' — '+e.message)}
      }
      if(added.length){
        setImages(prev=>[...added,...prev])
        update({slides:[...album.slides,...added.map(i=>i.id)]})
      }
      notify(errors.length?errors.join(' · '):'Добавлено картинок — '+added.length+'. Сохраните изменения для показа на сайте.')
    }finally{setProgress('')}
  }
  function save(){
    run(async()=>{
      const changes=Object.values(albums).filter(a=>a.modified).map(({modified,...item})=>item)
      await api('galleries',{featured,albums:changes})
      await reload()
      await refresh()
      notify('Настройки главной сохранены.')
      window.scrollTo(0,0)
    })
  }
  if(!books.length)return <section className="card">Сначала создайте книгу в разделе «Книги».</section>
  if(!ready)return <p>Загрузка галерей…</p>
  return <div className="home-settings">
    <section className="card">
      <label>Книга на главной<select value={featured||''} onChange={e=>{
        const id=+e.target.value||null
        setFeatured(id);setBookId(id||books.find(b=>b.released)?.id||books[0].id);setDirty(true)
      }}>
        <option value="">Автоматически · последняя добавленная с главами</option>
        {books.map(b=><option key={b.id} value={b.id}>{b.title}{!b.released?' · без опубликованных глав':''}</option>)}
      </select></label>
      <p>Пока у выбранной книги нет опубликованных глав, на главной показывается последняя доступная книга.</p>
    </section>
    <section className="card">
      <div className="row"><h2>Слайдер книги</h2>
        <select aria-label="Галерея книги" value={bookId} onChange={e=>setBookId(+e.target.value)}>
          {books.map(b=><option value={b.id} key={b.id}>{b.title}</option>)}
        </select>
      </div>
      <p>Можно подготовить галерею другой книги, не меняя главную. Первой появится верхняя доступная картинка.</p>
      <label>Смена картинок<select value={album.seconds} onChange={e=>update({seconds:+e.target.value})}>
        <option value="0">Только вручную</option>
        {Array.from({length:58},(_,i)=><option key={i} value={i+3}>Каждые {i+3} сек.</option>)}
      </select></label>
      {!slides.some(i=>i.visible)&&<p className="hint">Пока нет доступных картинок. Будет показана обложка или иллюстрация площади.</p>}
      {slides.map((img,i)=><div className="slide-row" key={img.id}>
        <img src={'/media/'+img.id+'/thumb'} alt=""/>
        <div><b>{i+1}. {img.title}</b><div>{img.visible?'Для читателей':'Только я · скрыто'}</div>
          <button className="link" onClick={()=>setSelected(img)}>Подпись и доступ</button></div>
        <div className="actions">
          <button disabled={!i} aria-label={'Слайд выше · '+(i+1)} onClick={()=>move(i,-1)}>↑</button>
          <button disabled={i===slides.length-1} aria-label={'Слайд ниже · '+(i+1)} onClick={()=>move(i,1)}>↓</button>
          <button className="link" onClick={()=>update({slides:album.slides.filter(id=>id!==img.id)})}>Убрать</button>
        </div>
      </div>)}
      <h3>Загрузить новые картинки</h3>
      <label className="ai-check"><input type="checkbox" checked={ai} onChange={e=>setAi(e.target.checked)}/>Созданы с помощью нейросети</label>
      <label>Общий источник и лицензия<input value={credit} maxLength={1000} placeholder="Например, личный архив автора" onChange={e=>setCredit(e.target.value)}/></label>
      <p>{ai||credit.trim()?'Новые файлы будут открыты читателям после публикации. Описания берутся из имён файлов.':'Без отметки ИИ или источника новые картинки видны только вам. Доступ можно изменить в карточке.'}</p>
      <input hidden ref={input} type="file" accept=".png,.jpg,.jpeg,.webp" multiple
        onChange={e=>{const files=[...e.target.files];e.target.value='';run(()=>upload(files))}}/>
      <button onClick={()=>input.current.click()}>+ Загрузить картинки</button>
      {progress&&<p>{progress}</p>}
      <h3>Добавить из медиатеки</h3>
      <input type="search" aria-label="Поиск картинок" placeholder="Поиск по названию" value={query} onChange={e=>setQuery(e.target.value)}/>
      <div className="pool">{available.map(img=><button key={img.id} onClick={()=>update({slides:[...album.slides,img.id]})}>
        <img loading="lazy" src={'/media/'+img.id+'/thumb'} alt=""/><span>+ {img.title}{img.visible?'':' · Только я'}</span>
      </button>)}</div>
      {!available.length&&<p>Нет других подходящих изображений.</p>}
    </section>
    <div className="row gallery-save"><button disabled={!dirty} className="primary" onClick={save}>Сохранить главную</button>
      <a href="/" target="_blank" rel="noopener">Открыть сайт ↗</a></div>
    {selected&&<Details initial={selected} close={()=>setSelected(null)}
      update={asset=>setImages(images.map(i=>i.id===asset.id?asset:i))}
      />}
  </div>
}
