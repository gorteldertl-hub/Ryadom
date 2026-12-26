import {initSocial,visit,panel,display,fetchCards,filtered} from './social.js'
import {initActions,bindRow,pinnedBar,sync,ready} from './actions.js'
import {initProfile,avatar} from './appearance.js'
import {startGames,leave} from "./games.js"
import {api} from './api.js'
import './viewport.js'
import {closeEmoji} from './emoji.js'
import {initNotifications,stopNotifications,incoming} from './notifications.js'
import {showPresence} from './presence.js'
const $=selector=>document.querySelector(selector)
function el(tag,text,cls=''){
  const node=document.createElement(tag)
  node.textContent=text
  node.className=cls
  return node
}
let me, peer, registering=false, revision=0, timer, unsubscribe
const input=$('textarea'), drafts=new Map()
function warn(error){
  if(error.status===401 && me) return location.reload()
  $('#error').hidden=false
  $('#error').textContent=error instanceof TypeError?'Нет связи с сервером':error.message
  clearTimeout(timer)
  timer=setTimeout(()=>$('#error').hidden=true,4500)
}
$('#toggle').onclick=()=>{
  registering=!registering
  $('#heading').textContent=registering?'Регистрация':'Вход'
  $('#submit').textContent=registering?'Зарегистрироваться':'Войти'
  $('#toggle').textContent=registering?'Уже есть аккаунт':'Создать аккаунт'
  $('[name=password]').autocomplete=registering?'new-password':'current-password'
}
$('#auth').onsubmit=async e=>{
  e.preventDefault()
  $('#submit').disabled=true
  try{
    const credentials=Object.fromEntries(new FormData(e.target))
    start(await (registering?api.register:api.login)(credentials))
    e.target.reset()
  }catch(err){warn(err)}finally{$('#submit').disabled=false}
}
$('#exit').onclick=async()=>{
  try{await leave();await stopNotifications();await api.logout();unsubscribe();location.reload()}catch(err){warn(err)}
}
function start(user){
  me=user
  startGames(user,warn,refresh)
  $('#auth').hidden=$('#error').hidden=true
  $('#shell').hidden=false
  $('#account').textContent='@'+me.login
  unsubscribe=api.subscribe(()=>refresh(true),(id,nonce)=>{
    if(peer?.id===id&&!workspace.hidden&&$('#games').hidden&&!document.hidden&&document.hasFocus())return
    incoming(id,nonce)
  })
  initNotifications(user.id,api.token,async id=>{
    if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))return
    try{
      const login=await api.profile(id)
      if(!login)return
      $('#chatsNav').click()
      select({id,login})
    }catch(e){warn(e)}
  })
  initActions(user,()=>{
    if(dialog)dialog.version=undefined
    refresh()
  },warn,api.persist)
  initSocial(user,warn,refresh,select)
  initProfile(user)
  refresh()
}
function select(person){
  closeEmoji()
  if(peer) drafts.set(peer.id,input.value)
  peer=person
  dialog=peer?{id:peer.id,after:0,seen:0,loading:false,read:0,unread:0,rows:new Map()}:null
  input.value=drafts.get(peer?.id)||''
  $('#shell').classList.toggle('open',!!peer)
  $('#chat').hidden=!peer
  $('#empty').hidden=!!peer
  $('#pinned').hidden=true
  if(peer){
    display(peer,$('#name'))
    fetchCards([peer.id],true).catch(()=>{})
    sync().catch(()=>{})
  }
  if(peer)avatar($('#peerAvatar'),peer)
  showPresence($('#lastSeen'),peer)
  box.replaceChildren()
  if(dialog) for(const m of outbox.values())if(m.recipient===dialog.id)put(dialog,m)
  $('#search').value=''
  refresh()
}
const workspace=$('#workspace'),pageTitle=$('#pageTitle')
const navigation=document.querySelectorAll('#bottomNav button')
for(const button of navigation)button.onclick=()=>{
  const chats=button.id==='chatsNav'
  for(const item of navigation)item.removeAttribute('aria-current')
  button.setAttribute('aria-current','page')
  workspace.hidden=!chats
  pageTitle.hidden=chats
  $('#pageHeading').textContent=chats?'':button.textContent.trim()
  $('#profilePanel').hidden=button.id!=='profileNav'
  panel(button.id==='settingsNav'?'menu':'')
  if(chats)$('#messagesTab').click()
}
$('#name').onclick=()=>visit(peer)
$('#peerAvatar').onclick=()=>visit(peer)
$('#back').onclick=()=>{input.blur();select(null)}
$('#search').oninput=()=>refresh(true)
function renderList(users,query){
  if(!query)users=filtered(users)
  fetchCards(users.map(u=>u.id)).catch(()=>{})
  const ids=users.map(u=>u.id)
  if(peer)ids.push(peer.id)
  api.trackPresence(ids)
  const list=$('#list')
  list.replaceChildren()
  if(!users.length) list.append(el('p',query?'Никого не нашли':!ready?'Загрузка чатов…':'Пока нет чатов. Введите логин друга в поиске.'))
  for(const u of users){
    const item=el('button','',u.id===peer?.id?'person active':'person')
    const info=el('div','')
    const status=el('small','','presence')
    showPresence(status,u)
    if(u.id===peer?.id)showPresence($('#lastSeen'),u)
    const title=el('strong','')
    display(u,title)
    info.append(title,status,el('small',query?'@'+u.login:u.body||'Начать диалог'))
    item.append(avatar(el('b',''),u),info)
    if(u.unread) item.append(el('span',u.unread))
    item.onclick=()=>select(u)
    list.append(item)
  }
}
const box=$('#history'),outbox=new Map(),chains=new Map()
let dialog,lastList=0,listBusy=false
const timeFormat=new Intl.DateTimeFormat('ru',{hour:'2-digit',minute:'2-digit'})
function label(row){
  const m=row.message
  const mark=m.sender!==me.id?'':m.failed?' · Не отправлено':!m.id?' · Отправляется…':m.seen?'  ✓✓':'  ✓'
  row.note.textContent=timeFormat.format(m.sent)+(m.edited?' · изм.':'')+mark
  row.retry.hidden=!m.failed
}
function put(d,m){
  const key=m.sender+':'+m.nonce
  let row=d.rows.get(key)
  if(row?.message.id && !m.id)return
  if(!row){
    const node=el('div',m.body,m.sender===me.id?'bubble own':'bubble')
    const note=el('small',''),retry=el('button','Повторить','retry')
    node.append(note,retry)
    row={node,note,retry,message:m}
    bindRow(row)
    retry.onclick=()=>queue(row.message)
    d.rows.set(key,row)
  }
  if(row.message.body!==m.body)row.node.firstChild.textContent=m.body
  row.message=m
  if(m.id && m.sender===me.id)outbox.delete(m.nonce)
  if(m.id && m.sender===me.id && m.id<=d.seen)m.seen=1
  label(row)
}
function draw(d,force=false){
  if(d!==dialog)return
  const follow=force||box.scrollHeight-box.scrollTop-box.clientHeight<70
  const rows=[...d.rows.values()].sort((a,b)=>(a.message.id||Infinity)-(b.message.id||Infinity))
  pinnedBar(d.id,rows)
  const nodes=[]
  let day=''
  for(const row of rows){
    if(row.sent!==row.message.sent){
      row.sent=row.message.sent
      row.day=new Date(row.sent).toLocaleDateString('ru')
    }
    if(row.day!==day)nodes.push(el('small',day=row.day,'date'))
    nodes.push(row.node)
  }
  if(!rows.length)nodes.push(el('p',ready?'Напишите первое сообщение':'Загрузка переписки…'))
  box.replaceChildren(...nodes)
  if(follow)box.scrollTop=box.scrollHeight
}
async function loadDialog(d){
  if(d.loading)return
  d.loading=true
  try{
    const {rows,seen,snapshot}=await api.messages(d.id,d)
    if(d!==dialog)return
    if(snapshot){
      const ids=new Set(rows.map(m=>m.sender+':'+m.nonce))
      for(const [key,row] of d.rows)if(row.message.id&&!ids.has(key))d.rows.delete(key)
    }
    if(seen>d.seen){
      d.seen=seen
      for(const row of d.rows.values()){
        const m=row.message
        if(m.sender===me.id && m.id<=seen && !m.seen){m.seen=1;label(row)}
      }
    }
    for(const m of rows){
      d.after=m.id
      if(m.recipient===me.id&&!m.seen)d.unread=m.id
      put(d,m)
    }
    if(snapshot||rows.length||!box.childElementCount)draw(d)
    if(d.unread>d.read&&!document.hidden&&!workspace.hidden&&$('#games').hidden){
      const through=d.unread
      if(!d.marking){
        d.marking=true
        api.read(d.id,through).then(()=>{d.read=through;lastList=0}).catch(warn).finally(()=>d.marking=false)
      }
    }
  }catch(e){if(d===dialog)warn(e)}finally{d.loading=false}
}
function refresh(force=true){
  if(!me||workspace.hidden||!$('#games').hidden)return
  if(dialog)loadDialog(dialog)
  if(!force&&(listBusy||Date.now()-lastList<(dialog?4000:1500)))return
  const stamp=++revision,query=$('#search').value.trim().replace(/^@/,'')
  listBusy=true
  lastList=Date.now()
  api.contacts(query).then(users=>{
    if(stamp===revision)renderList(users,query)
  }).catch(warn).finally(()=>{if(stamp===revision)listBusy=false})
}
document.onvisibilitychange=()=>{if(!document.hidden)refresh()}
function queue(m){
  if(m.id||outbox.get(m.nonce)?.sending)return
  m.sending=true
  m.failed=false
  outbox.set(m.nonce,m)
  const id=m.recipient
  if(dialog?.id===id){put(dialog,m);draw(dialog,true)}
  const send=async()=>{
    try{
      const saved=await api.send(id,m.body,m.nonce)
      outbox.delete(m.nonce)
      if(dialog?.id===id){put(dialog,saved);draw(dialog)}
      lastList=0
    }catch(error){
      if(!outbox.has(m.nonce))return
      m.failed=true
      if(dialog?.id===id){put(dialog,m);draw(dialog)}
      warn(error)
    }finally{m.sending=false}
  }
  const task=(chains.get(id)||Promise.resolve()).then(send,send)
  chains.set(id,task)
  task.finally(()=>{if(chains.get(id)===task)chains.delete(id)})
}
input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
    e.preventDefault()
    $('#composer').requestSubmit()
  }
}
$('#composer button[type=submit]').onpointerdown=e=>{
  if(document.activeElement===input)e.preventDefault()
}
$('#composer').onsubmit=e=>{
  e.preventDefault()
  const body=input.value.trim()
  if(!peer||!body)return
  const nonce=crypto.randomUUID()
  input.value=''
  drafts.delete(peer.id)
  input.focus({preventScroll:true})
  queue({sender:me.id,recipient:peer.id,nonce,body,sent:Date.now()})
}
api.me().then(start).catch(err=>{
  $('#auth').hidden=false
  if(err.status!==401)warn(err)
})

// Use the same back action for a horizontal touch gesture and the header arrow.
const chatView=$('#chat')
const compact=matchMedia('(max-width:720px)')
let swipe
function cancelSwipe(){
  swipe=null
  chatView.style.removeProperty('--swipe-progress')
  chatView.classList.remove('swipe-ready')
}
document.addEventListener('pointerdown',event=>{
  cancelSwipe()
  if(!compact.matches||!peer||event.pointerType!=='touch'||!event.isPrimary)return
  if(!chatView.contains(event.target)||event.target.closest('button,form,a,input,textarea'))return
  if(!window.getSelection()?.isCollapsed||window.visualViewport?.scale>1.01)return
  swipe={id:event.pointerId,x:event.clientX,y:event.clientY,chat:dialog,
    distance:Math.min(96,chatView.clientWidth*.22)}
},{passive:true})
function trackSwipe(event){
  if(!swipe||event.pointerId!==swipe.id)return
  const dx=event.clientX-swipe.x,dy=Math.abs(event.clientY-swipe.y)
  if(Math.max(Math.abs(dx),dy)<10)return false
  if(dx<dy*1.6||swipe.chat!==dialog||!compact.matches||!window.getSelection()?.isCollapsed){
    cancelSwipe()
    return false
  }
  chatView.style.setProperty('--swipe-progress',Math.min(1,dx/swipe.distance))
  chatView.classList.toggle('swipe-ready',dx>=swipe.distance)
  return dx>=swipe.distance
}
chatView.addEventListener('pointermove',trackSwipe,{passive:true})
chatView.addEventListener('pointerup',event=>{
  const back=trackSwipe(event)
  cancelSwipe()
  if(back){
    input.blur()
    const previous=dialog
    requestAnimationFrame(()=>{if(previous===dialog)$('#back').click()})
  }
})
chatView.addEventListener('pointercancel',cancelSwipe)
chatView.addEventListener('contextmenu',cancelSwipe)
window.addEventListener('blur',cancelSwipe)
