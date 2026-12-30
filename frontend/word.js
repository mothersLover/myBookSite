import mammoth from 'mammoth/mammoth.browser'
import DOMPurify from 'dompurify'

const safeImage=/^data:image\/(?:png|jpeg|webp);base64,/i
export function clean(html){
  const root=DOMPurify.sanitize(html,{
    RETURN_DOM:true,
    ALLOWED_TAGS:['p','strong','b','em','i','s','strike','del','u','sub','sup','a','img','br',
      'ol','ul','li','h1','h2','h3','h4','h5','h6','blockquote','hr','span','table','tr','td','th','tbody'],
    ALLOWED_ATTR:['data-note','data-line','data-indent','alt','title','src','href','id','style','class','start']
  })
  for(const node of root.querySelectorAll('[style]')){
    const align=node.style.textAlign
    node.removeAttribute('style')
    if(['left','center','right','justify'].includes(align))node.style.textAlign=align
  }
  for(const img of root.querySelectorAll('img')){
    if(!safeImage.test(img.getAttribute('src')||'')&&!/^\/media\/[a-f0-9-]{36}\/display$/.test(img.getAttribute('src')||''))img.replaceWith(img.alt||'[Изображение пропущено]')
  }
  for(const a of root.querySelectorAll('a')){
    if(!/^(https?:|mailto:|#)/i.test(a.getAttribute('href')||''))a.replaceWith(...a.childNodes)
  }
  return root
}

export function asHtml(value){
  if(value.rich)return value.body
  const root=document.createElement('div')
  for(const line of value.body.split(/\r?\n/)){
    const text=line.trim()
    if(!text)continue
    const node=document.createElement(text==='***'?'hr':'p')
    if(text!=='***')node.textContent=text
    root.append(node)
  }
  return root.innerHTML
}

export async function readWord(file){
  const alignments={center:'center',right:'right',both:'justify',end:'right'}
  const styleMap=['u => u','strike => s',"p[style-name='Quote'] => blockquote > p:fresh",
    "p[style-name='Цитата'] => blockquote > p:fresh",
    "r[style-name='Emphasis'] => em","r[style-name='Strong'] => strong",
    "r[style-name='Выделение'] => em","r[style-name='Сильное выделение'] => strong"]
  for(const align of ['left','right','center','justify']){
    for(const indent of ['auto','yes','no']){
      styleMap.push("p[style-name='Book-"+align+"-"+indent+"'] => p."+align+".indent-"+indent+":fresh")
    }
  }
  let skipped=0
  const result=await mammoth.convertToHtml({arrayBuffer:await file.arrayBuffer()},{
    includeEmbeddedStyleMap:false,styleMap,ignoreEmptyParagraphs:false,
    transformDocument:mammoth.transforms.paragraph(p=>{
      const align=alignments[p.alignment]
      const indent=p.indent?.firstLine!=null?(+p.indent.firstLine>0?'yes':'no'):'auto'
      if((align||indent!=='auto')&&!p.numbering&&!/heading|заголовок|quote|цитата/i.test(p.styleName||p.styleId||''))
        return {...p,styleName:'Book-'+(align||'left')+'-'+indent}
      return p
    }),
    convertImage:mammoth.images.imgElement(async image=>{
      if(!['image/png','image/jpeg','image/webp'].includes(image.contentType)){
        skipped++;return {src:''}
      }
      const data=await image.read('base64')
      if(data.length>4194304){skipped++;return {src:''}}
      return {src:'data:'+image.contentType+';base64,'+data}
    })
  })
  const root=clean(result.value)
  const warnings=[...new Set(result.messages.map(m=>m.message))]
  if(skipped)warnings.push('Пропущено иллюстраций — '+skipped+'. Допустимы PNG, JPEG, WebP до 3 МБ.')
  if(root.querySelector('table'))warnings.push('Таблицы преобразованы в текст. Проверьте порядок абзацев.')
  for(const row of root.querySelectorAll('tr')){
    const p=document.createElement('p')
    p.textContent=Array.from(row.cells,c=>c.textContent.trim()).join(' · ')
    row.replaceWith(p)
  }
  for(const p of root.querySelectorAll('p')){
    const align=['center','right','justify'].find(a=>p.classList.contains(a))
    if(align)p.style.textAlign=align
    if(p.classList.contains('indent-yes'))p.dataset.indent='yes'
    if(p.classList.contains('indent-no'))p.dataset.indent='no'
    if(/^\*\s*\*\s*\*$/.test(p.textContent.trim())&&!p.querySelector('img'))p.replaceWith(document.createElement('hr'))
  }
  for(const title of root.querySelectorAll('h1,h5,h6')){
    const h=document.createElement(title.tagName==='H1'?'h2':'h4')
    h.append(...title.childNodes)
    title.replaceWith(h)
  }
  const notes=new Map()
  for(const li of root.querySelectorAll('li[id^="footnote-"],li[id^="endnote-"]')){
    li.querySelectorAll('a[href*="-ref-"]').forEach(a=>a.remove())
    notes.set('#'+li.id,Array.from(li.childNodes,node=>node.textContent.trim()).filter(Boolean).join(' '))
    const list=li.parentElement
    li.remove()
    if(!list.children.length)list.remove()
  }
  for(const a of root.querySelectorAll('sup a')){
    const note=notes.get(a.getAttribute('href'))
    if(!note){
      if(/^#(footnote|endnote)-/.test(a.getAttribute('href')))warnings.push('Проверьте сноску '+a.textContent+' — текст отсутствует.')
      continue
    }
    const span=document.createElement('span')
    span.dataset.note=note
    a.parentElement.replaceWith(span)
  }
  const images=root.querySelectorAll('img').length
  if(!root.textContent.trim()&&!images)throw Error('Не удалось извлечь текст и иллюстрации.')
  if(root.innerHTML.length>12000000)throw Error('Слишком много данных. Уменьшите иллюстрации в Word.')
  return {body:root.innerHTML,report:{images,notes:root.querySelectorAll('[data-note]').length,warnings}}
}
