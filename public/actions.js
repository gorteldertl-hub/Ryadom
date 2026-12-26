import {post} from './notifications.js'
const $=id=>document.getElementById(id)
const hidden=new Set(),changes=new Map(),pins=new Map()
export const refOf=m=>[m.sender,m.recipient,m.nonce].join(':')
export function visibleMessages(rows){
  const result=[]
  for(const m of rows){
    const ref=refOf(m),body=changes.get(ref)
    if(hidden.has(ref)||body==='')continue
    result.push(body?{...m,body,edited:true}:m)
  }
  return result
}
let after=0,busy,refresh,me,report,write,active
export let ready=false
export function sync(){
  if(busy)return busy
  busy=(async()=>{
    let more,changed=!ready
    do{
      const data=await post('/changes',{after})
      more=data.more
      for(const {seq,kind,ref,value} of data.rows){
        if(kind==='hide')hidden.add(ref)
        if(kind==='change')changes.set(ref,value)
        if(kind==='pin')pins.set(ref,value)
        after=seq
        changed=true
      }
    }while(more)
    ready=true
    if(changed)refresh()
  })().finally(()=>busy=null)
  return busy
}
export function initActions(user,reload,warn,persist){
  me=user;refresh=reload;report=warn;write=persist
  sync().catch(()=>report(Error('Не удалось загрузить историю. Повторяем подключение…')))
  setInterval(()=>{if(!document.hidden)sync().catch(()=>{})},12000)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync().catch(()=>{})})
  window.addEventListener('online',()=>sync().catch(()=>{}))
}
async function run(m,action,text){
  if(active)return
  const sheet=$('actions'),error=sheet.querySelector('small')
  active=true
  try{
    await post('/action',{from:m.sender,to:m.recipient,nonce:m.nonce,action,text})
    if(sheet.open)sheet.close()
    if(busy)await busy.catch(()=>{})
    await sync()
    if(action==='edit'||action==='delete'){
      try{await write(m,action==='edit'?text:null)}
      catch{report(Error('Изменение видно в «Рядом». В Firebase остался исходный текст.'))}
    }
  }catch{
    if(sheet.open)error.textContent='Не удалось выполнить действие. Повтори попытку.'
    else report(Error('Не удалось обновить переписку'))
  }finally{active=false}
}
function open(m){
  if(!m.id||active||$('actions').open)return
  const mine=m.sender===me.id,peer=mine?m.recipient:m.sender
  const pinned=pins.get(peer)===refOf(m)
  $('quote').textContent=m.body
  $('choices').hidden=false
  $('actions').querySelector('small').textContent=''
  $('editForm').hidden=$('deleteOptions').hidden=true
  $('editMessage').hidden=$('eraseMessage').hidden=!mine
  $('editMessage').onclick=()=>{
    $('choices').hidden=true
    $('editForm').hidden=false
    $('newBody').value=m.body
    $('newBody').focus()
  }
  $('editForm').onsubmit=e=>{
    e.preventDefault()
    const value=$('newBody').value.trim()
    if(value)run(m,'edit',value)
  }
  $('pinMessage').textContent=pinned?'Открепить':'Закрепить у обоих'
  $('pinMessage').onclick=()=>run(m,pinned?'unpin':'pin')
  $('deleteMessage').onclick=()=>{
    $('choices').hidden=true
    $('deleteOptions').hidden=false
  }
  $('hideMessage').onclick=()=>run(m,'hide')
  $('eraseMessage').onclick=()=>run(m,'delete')
  $('actions').showModal()
}
export function bindRow(row){
  const node=row.node
  let timer,x,y
  const clear=()=>{clearTimeout(timer);timer=null}
  node.addEventListener('pointerdown',e=>{
    clear()
    if(!e.isPrimary||e.button!==0||e.target.closest('button'))return
    x=e.clientX;y=e.clientY
    timer=setTimeout(()=>{if(node.isConnected)open(row.message)},500)
  })
  node.addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>10)clear()})
  for(const name of ['pointerup','pointercancel','pointerleave','lostpointercapture'])node.addEventListener(name,clear)
  node.oncontextmenu=e=>{e.preventDefault();clear();open(row.message)}
  node.tabIndex=0
  node.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(row.message)}}
}
export function pinnedBar(peer,rows){
  const row=rows.find(r=>refOf(r.message)===pins.get(peer))
  $('pinned').hidden=!row
  if(!row)return
  $('jumpPin').textContent='📌 '+row.message.body
  $('jumpPin').onclick=()=>{
    row.node.scrollIntoView({block:'center',behavior:'smooth'})
    row.node.focus({preventScroll:true})
  }
  $('unpin').onclick=()=>run(row.message,'unpin')
}
