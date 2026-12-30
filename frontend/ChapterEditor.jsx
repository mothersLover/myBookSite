import React,{useEffect,useRef,useState} from 'react'
import {Editor,Node,Extension} from '@tiptap/core'
import {TextSelection} from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import TextAlign from '@tiptap/extension-text-align'
import Superscript from '@tiptap/extension-superscript'
import Subscript from '@tiptap/extension-subscript'
import {Picker} from './Media'
import {asHtml,clean} from './word'

const ParagraphIndent=Extension.create({
  name:'paragraphIndent',priority:1100,
  addGlobalAttributes(){
    return [{
      types:['paragraph'],
      attributes:{indent:{
        default:null,
        parseHTML:el=>el.dataset.indent||null,
        renderHTML:attrs=>attrs.indent?{'data-indent':attrs.indent}:{}
      }}
    }]
  },
  addKeyboardShortcuts(){
    const set=indent=>{
      if(!this.editor.isActive('paragraph')||this.editor.isActive('listItem'))return false
      this.editor.commands.updateAttributes('paragraph',{indent})
      return true
    }
    return {Tab:()=>set('yes'),'Shift-Tab':()=>set('no')}
  }
})

const LineDivider=Node.create({
  name:'lineDivider',group:'block',atom:true,
  parseHTML(){return [{tag:'hr[data-line]',priority:100}]},
  renderHTML(){return ['hr',{'data-line':'true'}]}
})

function insertLine(editor){
  editor.chain().focus().command(({tr,state})=>{
    const divider=state.schema.nodes.lineDivider.create()
    tr.replaceSelectionWith(divider)
    let pos=null
    tr.doc.descendants((node,index)=>{if(node===divider)pos=index+node.nodeSize})
    if(pos===null)return false
    const next=tr.doc.resolve(pos).nodeAfter
    if(!next?.isTextblock)tr.insert(pos,state.schema.nodes.paragraph.create({indent:'no'}))
    tr.setSelection(TextSelection.create(tr.doc,pos+1))
    tr.scrollIntoView()
    return true
  }).run()
}

const Footnote=Node.create({
  name:'footnote',group:'inline',inline:true,atom:true,
  addAttributes(){return {text:{default:'',parseHTML:n=>n.dataset.note}}},
  parseHTML(){return [{tag:'span[data-note]'}]},
  renderHTML({node}){return ['span',{'data-note':node.attrs.text,title:node.attrs.text}]}
})

function note(editor){
  const current=editor.getAttributes('footnote').text
  const text=prompt('Текст сноски',current||'')
  if(text===null)return
  const command=editor.chain().focus()
  if(text.trim())command.insertContent({type:'footnote',attrs:{text:text.trim()}}).run()
  else if(current)command.deleteSelection().run()
}

function link(editor){
  const href=prompt('Ссылка (https://). Чтобы убрать ссылку, очистите поле.',editor.getAttributes('link').href||'')
  if(href===null)return
  const chain=editor.chain().focus().extendMarkRange('link')
  if(!href.trim())return chain.unsetLink().run()
  if(!/^(https?:\/\/|mailto:)/i.test(href.trim()))return alert('Введите полный адрес ссылки.')
  if(editor.state.selection.empty&&!editor.isActive('link')){
    chain.insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]}).run()
  }else chain.setLink({href:href.trim()}).run()
}

function addImage(file,editor){
  if(!file)return
  if(!['image/jpeg','image/webp','image/png'].includes(file.type)||file.size>3145728)
    return alert('Выберите PNG, JPEG или WebP до 3 МБ.')
  const alt=prompt('Описание иллюстрации','')
  if(alt===null)return
  const reader=new FileReader()
  reader.onload=()=>{if(!editor.isDestroyed)editor.chain().focus().setImage({src:reader.result,alt}).run()}
  reader.readAsDataURL(file)
}

const tools=[
  ['Ж','Полужирный','toggleBold','bold'],['К','Курсив','toggleItalic','italic'],
  ['Ч','Подчёркнутый','toggleUnderline','underline'],['З','Зачёркнутый','toggleStrike','strike'],
  ['x²','Верхний индекс','toggleSuperscript','superscript'],['x₂','Нижний индекс','toggleSubscript','subscript'],
  ['Цитата','Цитата','toggleBlockquote','blockquote'],['• Список','Маркированный список','toggleBulletList','bulletList'],
  ['1. Список','Нумерованный список','toggleOrderedList','orderedList'],
  ['⁂','Отбивка','setHorizontalRule'],['↶','Отменить','undo'],['↷','Повторить','redo']
]

export function ChapterEditor({form,change,busy}){
  const host=useRef(),image=useRef(),dialog=useRef(),preview=useRef()
  const lastChange=useRef(null)
  const [editor,setEditor]=useState(null)
  const [,refresh]=useState(0)
  useEffect(()=>{
    const instance=new Editor({
      element:host.current,content:asHtml(form),
      extensions:[ParagraphIndent,LineDivider,StarterKit.configure({
        heading:{levels:[2,3,4]},code:false,codeBlock:false,
        link:{openOnClick:false,autolink:false,HTMLAttributes:{target:null,rel:null}}
      }),Footnote,Image.configure({allowBase64:true,inline:true}),Superscript,Subscript,
      TextAlign.configure({types:['heading','paragraph']})],
      editorProps:{
        attributes:{class:'prose manuscript',role:'textbox','aria-label':'Текст главы','aria-multiline':'true'},
        transformPastedHTML:html=>clean(html).innerHTML
      },
      onUpdate:({editor})=>{
        lastChange.current=editor.getHTML()
        change({body:lastChange.current,rich:true})
      },
      onSelectionUpdate:()=>refresh(n=>n+1)
    })
    setEditor(instance)
    return ()=>instance.destroy()
  },[])
  useEffect(()=>{
    if(!editor)return
    if(form.rich && lastChange.current===form.body)return
    const html=asHtml(form)
    if(editor.getHTML()!==html)editor.commands.setContent(html,{emitUpdate:false})
    lastChange.current=null
  },[editor,form.body,form.rich])
  useEffect(()=>{editor?.setEditable(!busy,false)},[editor,busy])
  function showPreview(){
    preview.current.replaceChildren(...clean(editor.getHTML()).childNodes)
    dialog.current.showModal()
  }
  return <section className="writing">
    {editor&&<div className="edittools" role="toolbar" aria-label="Оформление главы"
      onMouseDown={e=>{if(e.target.tagName==='BUTTON')e.preventDefault()}}>
      <select aria-label="Стиль абзаца" value={editor.getAttributes('heading').level||0}
        onChange={e=>{const level=+e.target.value;const chain=editor.chain().focus()
          if(level)chain.setHeading({level}).run();else chain.setParagraph().run()}}>
        <option value="0">Текст</option><option value="2">Заголовок</option><option value="3">Подзаголовок</option><option value="4">Раздел</option>
      </select>
      <select aria-label="Выравнивание" value={['center','right','justify'].find(a=>editor.isActive({textAlign:a}))||'left'}
        onChange={e=>editor.chain().focus().setTextAlign(e.target.value).run()}>
        <option value="left">Слева</option><option value="center">По центру</option><option value="right">Справа</option><option value="justify">По ширине</option>
      </select>
      {tools.map(([label,title,cmd,mark])=><button type="button" key={cmd} title={title} aria-label={title}
        className={mark} aria-pressed={mark?editor.isActive(mark):undefined}
        onClick={()=>{editor.chain().focus()[cmd]().run();refresh(n=>n+1)}}>{label}</button>)}
      <button type="button" title="Красная строка (Tab)" onClick={()=>editor.chain().focus().updateAttributes('paragraph',{indent:'yes'}).run()}>Отступ</button>
      <button type="button" title="Без отступа (Shift+Tab)" onClick={()=>editor.chain().focus().updateAttributes('paragraph',{indent:'no'}).run()}>Без отступа</button>
      <button type="button" title="Вставить горизонтальную линию" onClick={()=>insertLine(editor)}>─ Линия</button>
      <button type="button" onClick={()=>note(editor)}>Сноска</button>
      <button type="button" onClick={()=>link(editor)}>Ссылка</button>
      <Picker inline kind="image" label="Медиатека" choose={asset=>editor.chain().focus().setImage({src:'/media/'+asset.id+'/display',alt:asset.description}).run()}/>
      <button type="button" onClick={()=>image.current.click()}>Встроить с компьютера</button>
      <input hidden ref={image} type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{addImage(e.target.files[0],editor);e.target.value=''}}/>
      <button type="button" onClick={showPreview}>Предпросмотр</button>
    </div>}
    <div ref={host}/>
    {editor&&<small>Знаков с пробелами — {editor.getText().length.toLocaleString('ru-RU')}</small>}
    <dialog ref={dialog} className="proof">
      <button type="button" onClick={()=>dialog.current.close()}>Закрыть</button>
      <h1>{form.title}</h1>
      <article ref={preview} className="prose" onClick={e=>{
        if(e.target.matches('[data-note]'))alert(e.target.dataset.note)
        if(e.target.closest('a'))e.preventDefault()
      }}/>
    </dialog>
  </section>
}
