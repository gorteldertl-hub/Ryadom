// One local image per signed-in account. Keep it separate from the public avatar.
async function wallpaperStore(uid, value){
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('ryadom-wallpapers',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('photos')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
  try{
    return await new Promise((resolve,reject)=>{
      const read=value===undefined
      const tx=db.transaction('photos',read?'readonly':'readwrite')
      const store=tx.objectStore('photos')
      const request=read?store.get(uid):value?store.put(value,uid):store.delete(uid)
      tx.oncomplete=()=>resolve(request.result)
      tx.onabort=()=>reject(tx.error)
    })
  }finally{db.close()}
}

async function prepare(file){
  if(file.size>30*1024*1024)throw Error('Выбери фото до 30 МБ.')
  if(!/^image\/(jpeg|png|webp|gif|heic|heif|avif|bmp)$/i.test(file.type))throw Error('Выбери фотографию в формате JPG, PNG или WebP.')
  const source=URL.createObjectURL(file)
  try{
    const img=new Image()
    img.src=source
    await img.decode()
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,1920/Math.max(img.naturalWidth,img.naturalHeight))
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88))
    if(!blob)throw Error()
    return blob
  }catch{throw Error('Не удалось открыть фото. Попробуй JPG или PNG.')}
  finally{URL.revokeObjectURL(source)}
}

export async function initWallpaper(uid){
  const $=id=>document.getElementById(id)
  const file=$('wallFile'),pick=$('wallPick'),remove=$('wallRemove'),dim=$('wallDim')
  const save=$('wallSave'),cancel=$('wallCancel'),state=$('wallState')
  let saved=null,draft=null
  function busy(value){
    for(const control of [pick,remove,dim,save,cancel])control.disabled=value
  }
  function show(node,item){
    node.classList.toggle('hasPhoto',!!item)
    node.style.setProperty('--photo',item?'url("'+item.url+'")':'none')
    node.style.setProperty('--shade','rgba(0,0,0,'+(item?.dim||0)/100+')')
  }
  function preview(message=''){
    show($('wallPreview'),draft)
    pick.textContent=draft?'Изменить фото':'Выбрать фото'
    remove.hidden=$('wallControls').hidden=!draft
    dim.value=draft?.dim??35
    $('wallPercent').textContent=dim.value+'%'
    $('wallActions').hidden=draft?.url===saved?.url&&draft?.dim===saved?.dim
    save.textContent=draft?'Сохранить':'Вернуть цвет темы'
    state.textContent=message
  }
  function replace(next,message){
    if(draft&&draft.url!==saved?.url)URL.revokeObjectURL(draft.url)
    draft=next
    preview(message)
  }
  pick.onclick=()=>file.click()
  file.onchange=async()=>{
    const photo=file.files[0]
    if(!photo)return
    file.value=''
    busy(true)
    state.textContent='Подготовка фото…'
    try{
      const blob=await prepare(photo)
      replace({blob,url:URL.createObjectURL(blob),dim:draft?.dim??saved?.dim??35})
    }catch(error){state.textContent=error.message}
    finally{busy(false)}
  }
  dim.oninput=()=>{
    draft={...draft,dim:Number(dim.value)}
    preview()
  }
  remove.onclick=()=>replace(null)
  cancel.onclick=()=>replace(saved)
  save.onclick=async()=>{
    busy(true)
    try{
      await wallpaperStore(uid,draft&&{blob:draft.blob,dim:draft.dim})
      const previous=saved
      saved=draft
      show($('history'),saved)
      if(previous&&previous.url!==saved?.url)URL.revokeObjectURL(previous.url)
      preview(saved?'Фон сохранён':'Восстановлен фон темы')
    }catch{state.textContent='Не удалось сохранить фон. Проверь доступ к хранилищу браузера и свободное место.'}
    finally{busy(false)}
  }
  try{
    const item=await wallpaperStore(uid)
    if(item){
      saved={...item,url:URL.createObjectURL(item.blob)}
      show($('history'),saved)
      replace(saved)
    }
  }catch{state.textContent='Не удалось прочитать фон из хранилища браузера.'}
  finally{busy(false)}
}
