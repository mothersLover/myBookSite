// Pass local DOCX paths. Only use with disposable Compose on 18083, tmpfs database.
const {chromium}=require('playwright')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const baseURL='http://127.0.0.1:18083'

function source(file){
  // Read only final Word text, omitting tracked deletions and moved-from content.
  return JSON.parse(execFileSync('python',['-c',String.raw`
import sys,json,zipfile,xml.etree.ElementTree as ET
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
doc=zipfile.ZipFile(sys.argv[1])
root=ET.fromstring(doc.read('word/document.xml'))
def text(n):
    if n.tag in (w+'del',w+'moveFrom'): return ''
    if n.tag==w+'t': return n.text or ''
    if n.tag in (w+'tab',w+'br'): return ' '
    return ''.join(map(text,n))
markers={}
if 'word/numbering.xml' in doc.namelist():
    lists=ET.fromstring(doc.read('word/numbering.xml'))
    for num in lists.findall(w+'num'):
        index=num.find(w+'abstractNumId').get(w+'val')
        level=lists.find(w+'abstractNum[@'+w+'abstractNumId="'+index+'"]/'+w+'lvl[@'+w+'ilvl="0"]')
        if level is not None and level.find(w+'numFmt').get(w+'val')=='bullet':
            markers[num.get(w+'numId')]=level.find(w+'lvlText').get(w+'val')
lines=[]
join=False
for p in root.iter(w+'p'):
    line=text(p)
    num=p.find(w+'pPr/'+w+'numPr/'+w+'numId')
    if num is not None:
        mark=markers.get(num.get(w+'val'))
        if mark in ('-','–','—') and line.strip() and not line.strip().startswith(('-','–','—')):
            line=mark+' '+line
    if lines and join: lines[-1]+=line
    else: lines.append(line)
    join=p.find(w+'pPr/'+w+'rPr/'+w+'del') is not None
print(json.dumps(lines))
`,file],{maxBuffer:20000000}))
}
async function inspect(locator){
  return locator.evaluate(root=>{
    const all=s=>[...root.querySelectorAll(s)]
    return {text:all('p,h2,h3,h4,hr,li:not(:has(p))').map(n=>{
      if(n.matches('hr'))return '***'
      const copy=n.cloneNode(true)
      copy.querySelectorAll('br:not(.ProseMirror-trailingBreak)').forEach(br=>br.replaceWith(' '))
      return copy.textContent
    }),
      notes:all('[data-note]').map(n=>n.dataset.note),
      marks:all('strong,em,u,s,sup,sub').map(n=>[n.tagName,n.textContent]),
      headings:all('h2,h3,h4').length, images:all('img[src]').length,
      indents:all('p[data-indent]').map(n=>n.dataset.indent)}
  })
}
const norm=lines=>lines.join(' ').trim().replace(/\s+/g,' ')
function compare(a,b,label){
  const x=norm(a.text),y=norm(b.text)
  let i=0
  while(i<x.length&&x[i]===y[i])i++
  if(x!==y)console.log(label,'lengths',x.length,y.length,'first difference',i)
  assert(x===y,label)
  for(const key of ['notes','marks','headings','images','indents'])
    if(key in a)assert(JSON.stringify(a[key])===JSON.stringify(b[key]),label+' '+key)
}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const context=await browser.newContext({baseURL})
    const p=await context.newPage()
    assert(process.argv.length>2,'Pass DOCX paths to check')
    p.setDefaultTimeout(15000)
    const click=name=>p.getByRole('button',{name,exact:true}).first().click()
    await p.goto('/admin')
    await p.locator('[name=password]').fill(process.env.ADMIN_PASSWORD)
    await click('Войти')
    for(const [index,file] of process.argv.slice(2).entries()){
      const raw=source(file)
      await click('Книги')
      await click('+ Новая книга')
      await p.getByLabel('Название книги').fill(randomUUID())
      await click('Сохранить книгу')
      await click('+ Добавить главу')
      await p.locator('input[accept=".docx"]').setInputFiles(file)
      await p.locator('.import-report').waitFor()
      const editor=p.locator('.manuscript')
      await editor.locator('p,h2,h3,h4').first().waitFor()
      const initial=await inspect(editor)
      console.log(index+1,'Word blocks',raw.length,'editor',initial.text.length,'marks',initial.marks.length,
        'headings',initial.headings,'indents',initial.indents.length,'notes',initial.notes.length,
        'images',initial.images,'warnings',await p.locator('.import-report details p').count())
      // TipTap can append an empty paragraph after a list.
      assert(initial.text.length===raw.length||
        (initial.text.length===raw.length+1&&initial.text.at(-1)===''))
      compare({text:raw},initial,'Word to editor')
      const save=async()=>{
        const response=p.waitForResponse(r=>r.url().endsWith('/api/chapters')&&r.request().method()==='POST')
        await click('Сохранить черновик')
        const r=await response
        assert.equal(r.status(),200)
        await p.getByText('Черновик сохранён.').waitFor()
        return r.json()
      }
      const id=await save()
      const preview=await p.context().newPage()
      await preview.goto(baseURL+'/admin/preview/'+id)
      compare(initial,await inspect(preview.locator('article')),'saved preview')
      await click('Открыть')
      compare(initial,await inspect(editor),'reopened')
      await editor.focus()
      await p.keyboard.press('Control+End')
      await p.keyboard.press('Enter')
      await p.keyboard.insertText('DOCX_CHECK')
      const edited=await inspect(editor)
      assert(norm(edited.text)===norm([...initial.text,'DOCX_CHECK']))
      await save()
      await preview.reload()
      compare(edited,await inspect(preview.locator('article')),'edited preview')
      await preview.close()
      console.log('PASS',index+1)
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e.message,e.stack.split('\n').slice(-2));process.exitCode=1})
