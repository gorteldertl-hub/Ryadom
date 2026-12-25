import {post} from './notifications.js'
const $=id=>document.getElementById(id)
const modes=document.querySelectorAll('#themes button')
function highlight(){
  for(const button of modes)button.setAttribute('aria-pressed',String(button.dataset.mode===document.documentElement.dataset.preference))
}
for(const button of modes)button.onclick=()=>{
  window.chooseTheme(button.dataset.mode)
  highlight()
}
highlight()

const cache=new Map(), queue=new Set(), pending=new Set()
function paint(node,image){
  node.textContent=node.dataset.initial
  if(image){
    const img=new Image()
    img.alt=''
    img.onerror=()=>{if(img.parentNode===node)node.textContent=node.dataset.initial}
    img.src=image
    node.replaceChildren(img)
  }
}
function remember(id,image,ttl=180000){
  cache.set(id,{image,until:Date.now()+ttl})
  if(cache.size>200)cache.delete(cache.keys().next().value)
  for(const node of document.querySelectorAll('[data-avatar]')){
    if(node.dataset.avatar===id)paint(node,image)
  }
}
async function load(){
  const ids=[...queue].slice(0,8)
  if(!ids.length)return
  for(const id of ids){queue.delete(id);pending.add(id)}
  try{
    const rows=await post('/avatars',{ids})
    for(const id of ids)remember(id,rows.find(r=>r.owner===id)?.image||null)
  }catch{
    for(const id of ids)remember(id,cache.get(id)?.image||null,30000)
  }finally{
    for(const id of ids)pending.delete(id)
    if(queue.size)load()
  }
}
export function avatar(node,user){
  node.dataset.avatar=user.id
  node.dataset.initial=user.login[0].toUpperCase()
  const entry=cache.get(user.id)
  paint(node,entry?.image)
  if(!(entry?.until>Date.now())&&!pending.has(user.id)){
    if(!queue.size)queueMicrotask(load)
    queue.add(user.id)
  }
  return node
}

async function crop(file){
  if(file.size>25*1024*1024)throw Error('Выбери фото до 25 МБ.')
  if(!/^image\/(jpeg|png|webp|gif|heic|heif|avif|bmp)$/i.test(file.type))throw Error('Выбери фотографию в формате JPG, PNG или WebP.')
  const img=new Image(),url=URL.createObjectURL(file)
  try{
    img.src=url
    await img.decode().catch(()=>{throw Error('Не удалось открыть фото. Попробуй JPG или PNG.')})
    const w=img.naturalWidth,h=img.naturalHeight,side=Math.min(w,h)
    const canvas=document.createElement('canvas')
    for(const size of [256,192,128]){
      canvas.width=canvas.height=Math.min(size,side)
      const context=canvas.getContext('2d')
      context.fillStyle='#fff'
      context.fillRect(0,0,canvas.width,canvas.height)
      context.drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,canvas.width,canvas.height)
      const jpeg=canvas.toDataURL('image/jpeg',.84)
      if(jpeg.startsWith('data:image/jpeg;')&&jpeg.length<=64000)return jpeg
    }
    throw Error('Не удалось уменьшить фото.')
  }finally{URL.revokeObjectURL(url)}
}

export function initProfile(user){
  const photo=$('myAvatar'),pick=$('pickPhoto'),remove=$('removePhoto'),file=$('photoFile')
  const save=$('savePhoto'),cancel=$('cancelPhoto'),status=$('photoStatus')
  $('myLogin').textContent='@'+user.login
  photo.dataset.initial=user.login[0].toUpperCase()
  let current,draft
  function render(value,message=''){
    draft=value
    const editing=draft!==undefined
    paint(photo,editing?draft:current)
    pick.hidden=editing
    pick.textContent=current?'Изменить фото':'Добавить фото'
    remove.hidden=editing||!current
    $('confirmPhoto').hidden=!editing
    save.textContent=draft===null?'Удалить фото':'Сохранить'
    status.textContent=message
  }
  function busy(value){
    for(const button of [pick,remove,save,cancel])button.disabled=value
  }
  async function fetchProfile(){
    busy(true)
    status.textContent='Загрузка…'
    try{
      const rows=await post('/avatars',{ids:[user.id]})
      current=rows[0]?.image||null
      render()
    }catch{status.textContent='Не удалось загрузить фото. Открой профиль ещё раз.'}
    finally{busy(false)}
  }
  $('profileNav').addEventListener('click',()=>{
    if(!pick.disabled&&draft===undefined)fetchProfile()
  })
  pick.onclick=()=>file.click()
  file.onchange=async()=>{
    const chosen=file.files[0]
    if(!chosen)return
    file.value=''
    busy(true)
    status.textContent='Обработка фото…'
    try{render(await crop(chosen))}
    catch(e){render(undefined,e.message)}
    finally{busy(false)}
  }
  remove.onclick=()=>render(null,'Удалить фото профиля?')
  cancel.onclick=()=>render()
  save.onclick=async()=>{
    busy(true)
    status.textContent='Сохранение…'
    try{
      await post('/avatar',{image:draft})
      current=draft
      remember(user.id,current)
      render(undefined,current?'Фото сохранено':'Фото удалено')
    }catch{status.textContent='Не удалось сохранить. Попробуй ещё раз.'}
    finally{busy(false)}
  }
}
