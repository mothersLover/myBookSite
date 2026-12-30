document.querySelectorAll('.copy-url').forEach(button=>{
  button.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(button.dataset.url)
      button.textContent='Ссылка скопирована'
      setTimeout(()=>button.textContent='Скопировать ссылку',2200)
    }catch{prompt('Скопируйте ссылку',button.dataset.url)}
  }
})
