export async function api(url, body, method = body ? 'POST' : 'GET') {
  const headers = {'X-CSRF-TOKEN':document.querySelector('meta[name=csrf]').content}
  if (body && !(body instanceof FormData)) {
    headers['Content-Type']='application/json'
    body=JSON.stringify(body)
  }
  const r=await fetch('/admin/api/'+url,{headers,method,body})
  if(r.redirected || r.status===403) throw Error('Сессия истекла. Войдите снова в другой вкладке.')
  if(!r.ok && r.headers.get('content-type')?.includes('application/json')){
    const error=await r.json()
    throw Error(error.message||'Не удалось выполнить действие. Проверьте данные.')
  }
  if(!r.ok) throw Error('Проверьте поля и формат файла. Лимит видео — 500 МБ, остальных файлов — 100 МБ.')
  return r.json()
}
