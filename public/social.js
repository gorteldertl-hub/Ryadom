import {post} from './notifications.js'
import {avatar} from './appearance.js'
import {api} from './api.js'
const $=id=>document.getElementById(id)
const cards=new Map(),loading=new Set()
const defaults={name:'',bio:'',colors:['#372581','#6343d8','#2582b7','#ffffff'],angle:135}
let me,warn,refresh,select,folderId='',folders=[],version=0,loaded=false
function button(label,fn){
  const b=document.createElement('button')
  b.type='button'
  b.textContent=label
  b.onclick=fn
  return b
}
export function display(person,node){
  node.dataset.user=person.id
  node.dataset.login=person.login
  node.dir='auto'
  node.textContent=cards.get(person.id)?.name||person.login
}
export async function fetchCards(ids,force=false){
  const now=Date.now()
  const need=[...new Set(ids)].filter(id=>!loading.has(id)&&(force||!(cards.get(id)?.until>now)))
  for(const id of need)loading.add(id)
  try{
    while(need.length){
      const batch=need.slice(0,50)
      const rows=await post('/profiles',{ids:batch})
      for(const id of batch){
        remember(id,rows.find(r=>r.id===id)||defaults)
        loading.delete(id)
      }
      need.splice(0,batch.length)
    }
  }finally{for(const id of need)loading.delete(id)}
}
function remember(id,data){
  cards.set(id,{...data,until:Date.now()+60000})
  for(const node of document.querySelectorAll('[data-user]')){
    if(node.dataset.user===id)node.textContent=data.name||node.dataset.login
  }
  if(id===me.id&&$('cardForm').hidden)cover($('ownCover'),me,data)
}
function cover(node,user,card=defaults){
  const [a,b,c,text]=card.colors
  node.style.background='linear-gradient('+card.angle+'deg,'+[a,b,c].join(',')+')'
  node.style.color=text
  node.querySelector('h2').textContent=card.name||user.login
  node.querySelector('span').textContent='@'+user.login
  node.querySelector('p').textContent=card.bio
}
export async function visit(person){
  const node=$('peerCover')
  if(!person)return
  if(person.id===me.id){$('profileNav').click();return}
  cover(node,person,cards.get(person.id))
  avatar(node.querySelector('b'),person)
  $('writePeer').onclick=()=>{
    $('visitor').close()
    $('chatsNav').click()
    select(person)
  }
  if(!$('visitor').open)$('visitor').showModal()
  try{
    await fetchCards([person.id],true)
    if(node.querySelector('b').dataset.avatar===person.id)cover(node,person,cards.get(person.id))
  }catch{warn(Error('Не удалось загрузить оформление профиля'))}
}
async function fromLink(){
  const login=new URLSearchParams(location.hash.slice(1)).get('profile')
  if(!login||!/^[a-z0-9_]{3,24}$/.test(login))return
  history.replaceState(null,'',location.pathname+location.search)
  try{
    const id=await api.lookup(login)
    if(!id)throw Error('Профиль не найден')
    visit({id,login})
  }catch(e){warn(e)}
}
function initCard(){
  const form=$('cardForm'),swatches=[...document.querySelectorAll('#swatches input')]
  const mode=$('fillMode'),angle=$('angle')
  function preview(){
    const colors=swatches.map(s=>s.value)
    const solid=mode.selectedIndex===1
    if(solid)colors[1]=colors[2]=colors[0]
    for(const i of [1,2])swatches[i].parentNode.hidden=solid
    angle.parentNode.hidden=solid
    const data={name:$('displayName').value.trim(),bio:$('bio').value.trim(),colors,angle:Number(angle.value)}
    cover($('ownCover'),me,data)
    $('cardHint').textContent=colors.slice(0,3).includes(colors[3])?'Текст совпадает с одним из цветов фона.':'Логин останется прежним. Поиск работает только по логину.'
    return data
  }
  cover($('ownCover'),me)
  $('editCard').onclick=async()=>{
    try{
      if(!cards.has(me.id))await fetchCards([me.id])
      const data=cards.get(me.id)
      if(!data)throw Error('Профиль загружается. Попробуй ещё раз.')
      $('displayName').value=data.name
      $('bio').value=data.bio
      swatches.forEach((s,i)=>s.value=data.colors[i])
      angle.value=data.angle
      mode.selectedIndex=Number(new Set(data.colors.slice(0,3)).size===1)
      form.hidden=false
      $('editCard').hidden=true
      preview()
      $('displayName').focus()
    }catch(e){warn(e)}
  }
  form.oninput=preview
  $('cancelCard').onclick=()=>{
    form.hidden=true
    $('editCard').hidden=false
    cover($('ownCover'),me,cards.get(me.id))
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    const data=preview()
    const save=form.querySelector('button')
    save.disabled=true
    try{
      await post('/profile',data)
      remember(me.id,data)
      $('cancelCard').click()
      refresh()
    }catch{warn(Error('Не удалось сохранить профиль'))}
    finally{save.disabled=false}
  }
  const link=location.origin+'/#profile='+me.login
  $('showQR').onclick=async()=>{
    try{
      const {default:qrcode}=await import('./qr.js')
      const qr=qrcode(0,'M')
      qr.addData(link)
      qr.make()
      const canvas=$('qrImage'),n=qr.getModuleCount()
      canvas.width=canvas.height=(n+8)*8
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.fillStyle='black'
      for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*8,(y+4)*8,8,8)
      $('cardLink').textContent=$('cardLink').href=link
      $('copyProfile').textContent='Скопировать ссылку'
      $('qrSheet').showModal()
    }catch{warn(Error('Не удалось открыть QR-код'))}
  }
  $('copyProfile').onclick=async()=>{
    try{await navigator.clipboard.writeText(link);$('copyProfile').textContent='Ссылка скопирована'}
    catch{$('copyProfile').textContent='Скопируй ссылку выше'}
  }
  window.addEventListener('hashchange',fromLink)
  fromLink()
}
export function filtered(users){
  const active=folders.find(f=>f.id===folderId)
  if(!active)return users
  const ids=new Set(active.chats)
  return users.filter(u=>ids.has(u.id))
}
function showFolders(){
  if(!folders.some(f=>f.id===folderId))folderId=''
  const tabs=$('folderTabs'),list=$('folderList')
  tabs.replaceChildren()
  list.replaceChildren()
  for(const f of [{id:'',name:'Все'},...folders]){
    const tab=button(f.name,()=>{
      folderId=f.id
      $('search').value=''
      for(const item of tabs.children)item.setAttribute('aria-pressed',String(item===tab))
      refresh()
    })
    tab.setAttribute('aria-pressed',String(folderId===f.id))
    tabs.append(tab)
    if(f.id)list.append(button(f.name+' · '+f.chats.length,()=>editFolder(f)))
  }
  tabs.append(button('＋',()=>{$('settingsNav').click();panel('folderPanel');editFolder()}))
  tabs.lastChild.setAttribute('aria-label','Создать папку')
  $('newFolder').disabled=!loaded
}
function endFolder(){
  $('folderForm').hidden=true
  $('newFolder').hidden=$('folderList').hidden=false
}
async function syncFolders(){
  const data=await post('/folders',{})
  if(data.version>=version&&$('folderForm').hidden){
    folders=data.folders
    version=data.version
    loaded=true
    showFolders()
    refresh()
  }
}
async function editFolder(folder){
  try{
    if(!loaded)await syncFolders()
    const contacts=await api.contacts('')
    const form=$('folderForm')
    $('newFolder').hidden=$('folderList').hidden=true
    form.hidden=false
    $('folderName').value=folder?.name||''
    $('removeFolder').hidden=!folder
    const list=$('folderChats')
    list.replaceChildren()
    const selected=new Set(folder?.chats||[])
    if(!contacts.length)list.textContent='Когда появятся чаты, их можно будет добавить сюда.'
    fetchCards(contacts.map(u=>u.id)).catch(()=>{})
    for(const u of contacts){
      const label=document.createElement('label'),check=document.createElement('input'),name=document.createElement('strong')
      check.type='checkbox'
      check.checked=selected.has(u.id)
      check.onchange=()=>check.checked?selected.add(u.id):selected.delete(u.id)
      display(u,name)
      label.append(check,name,' @'+u.login)
      list.append(label)
    }
    const save=async next=>{
      const controls=[...form.elements]
      controls.forEach(c=>c.disabled=true)
      try{
        const result=await post('/folders',{folders:next,version})
        if(result.conflict){
          endFolder()
          await syncFolders()
          throw Error('Папки изменились на другом устройстве. Проверь список.')
        }
        version=result.version
        folders=result.folders
        endFolder()
        showFolders()
        refresh()
      }catch(e){warn(e)}
      finally{controls.forEach(c=>c.disabled=false)}
    }
    form.onsubmit=e=>{
      e.preventDefault()
      const name=$('folderName').value.trim()
      if(!name)return warn(Error('Введи название папки'))
      const data={name,chats:[...selected],id:folder?.id||crypto.randomUUID()}
      save(folder?folders.map(f=>f.id===folder.id?data:f):[...folders,data])
    }
    $('removeFolder').onclick=()=>{
      if(confirm('Удалить папку? Переписки сохранятся.'))save(folders.filter(f=>f.id!==folder.id))
    }
    $('folderName').focus()
  }catch(e){warn(e)}
}
const categories=[...document.querySelectorAll('#settingsMenu button')]
export function panel(id){
  $('settingsMenu').hidden=id!=='menu'
  $('settingsBack').hidden=!categories.some(b=>b.dataset.panel===id)
  for(const b of categories)$(b.dataset.panel).hidden=b.dataset.panel!==id
  if(!$('settingsBack').hidden)$('pageHeading').textContent=''
  if(id==='menu')$('pageHeading').textContent='Настройки'
  $('pageTitle').scrollTop=0
  if(id!=='folderPanel')endFolder()
  if(id==='folderPanel')syncFolders().catch(warn)
}
export function initSocial(user,onError,reload,open){
  me=user;warn=onError;refresh=reload;select=open
  for(const b of categories)b.onclick=()=>panel(b.dataset.panel)
  $('settingsBack').onclick=()=>panel('menu')
  for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close()
  $('newFolder').onclick=()=>editFolder()
  $('cancelFolder').onclick=endFolder
  $('profileNav').addEventListener('click',()=>fetchCards([me.id],true).catch(warn))
  initCard()
  fetchCards([me.id]).catch(()=>{})
  syncFolders().catch(warn)
  window.addEventListener('focus',()=>syncFolders().catch(()=>{}))
}
