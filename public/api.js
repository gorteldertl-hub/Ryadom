import {visibleMessages,ready} from './actions.js'
import {notifyRecipient} from './notifications.js'
import {initializeApp,getAuth,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut,getDatabase,ref,get,set,update,push,onValue,onChildAdded,onDisconnect,serverTimestamp,query,orderByKey,startAt,endAt,limitToFirst} from './sdk.js'
import {firebaseConfig} from './firebase-config.js'
const app=initializeApp(firebaseConfig), auth=getAuth(app), db=getDatabase(app)
const path=s=>ref(db,s), stamp=serverTimestamp
const peers=new Map(), pending=new Set(), stops=[]
let me,room,game='',connected=false,offset=0,notify=()=>{},timer
function change(){clearTimeout(timer);timer=setTimeout(notify,25)}
async function identity(user){
  if(!user)throw Object.assign(new Error('Войдите'),{status:401})
  const id=user.uid,login=user.email.split('@')[0]
  if(!/^[a-z0-9_]{3,24}$/.test(login)||user.email!==login+'@login.ryadom.invalid') throw Error('Неверный логин')
  const profile=(await get(path('profiles/'+id))).val()
  if(!profile)await update(ref(db),{['names/'+login]:id,['profiles/'+id]:login})
  else if(profile!==login)throw Error('Профиль не совпадает с логином')
  game=localStorage.getItem('game:'+id)||''
  return me={id,login}
}
async function enter({login,password},create=false){
  login=login.trim().toLowerCase().replace(/^@/,'')
  if(!/^[a-z0-9_]{3,24}$/.test(login))throw Error('Логин от 3 до 24 символов. Латинские буквы, цифры и _')
  try{
    const fn=create?createUserWithEmailAndPassword:signInWithEmailAndPassword
    return await identity((await fn(auth,login+'@login.ryadom.invalid',password)).user)
  }catch(e){
    await signOut(auth)
    throw Error(({'auth/email-already-in-use':'Логин занят','auth/invalid-credential':'Проверь логин и пароль','auth/network-request-failed':'Нет связи с сервером','auth/too-many-requests':'Попробуй позже'})[e.code]||'Не удалось войти. Проверь доступ к Firebase.')
  }
}
// Only keep public presence listeners for the visible list and the open chat.
// Never request a stranger's full status (it also contains their game).
const visible=new Map()
function trackPresence(ids){
  const wanted=new Set(ids)
  for(const [id,item] of visible)if(!wanted.has(id)||peers.get(id)?.status){
    item.off.forEach(stop=>stop())
    visible.delete(id)
  }
  for(const id of wanted){
    if(visible.has(id)||peers.get(id)?.status)continue
    const item={id,off:[]}
    visible.set(id,item)
    for(const field of ['active','at']){
      item.off.push(onValue(path('status/'+id+'/'+field),s=>item[field]=s.val(),
        ()=>{item[field]=null}))
    }
  }
}
let onIncoming=()=>{},startedAt=0
function watch(id){
  if(peers.has(id))return peers.get(id)
  const p={id,version:0,rows:[],read:0,seen:0}
  peers.set(id,p)
  stops.push(onValue(path('profiles/'+id),s=>{p.login=s.val();change()}))
  for(const incoming of [true,false]){
    const [sender,recipient]=incoming?[id,me.id]:[me.id,id]
    const pair=sender+'/'+recipient
    stops.push(onValue(path('receipts/'+pair),s=>{
      p[incoming?'read':'seen']=s.val()||0
      p.version++;change()
    }))
    stops.push(onValue(path('messages/'+pair),s=>{
      const known=incoming?new Set(p.rows.filter(m=>m.sender===sender).map(m=>m.nonce)):null
      p.rows=p.rows.filter(m=>m.sender!==sender)
      s.forEach(v=>{
        const {body,sent}=v.val()
        p.rows.push({sender,recipient,nonce:v.key,body,sent,id:sent})
        if(incoming&&!known.has(v.key)&&sent>startedAt+offset&&sent>p.read)onIncoming(sender,v.key)
      })
      p.rows.sort((a,b)=>a.sent-b.sent)
      if(incoming&&s.exists()&&!p.watching){
        p.watching=true
        stops.push(onValue(path('status/'+id),v=>{p.status=v.val();change()}))
      }
      p.version++;change()
    }))
  }
  return p
}
function subscribe(fn,receive){
  startedAt=Date.now()
  onIncoming=receive
  notify=fn
  stops.push(onValue(path('.info/serverTimeOffset'),s=>offset=s.val()||0))
  stops.push(onChildAdded(path('contacts/'+me.id),s=>watch(s.key)))
  stops.push(onValue(path('.info/connected'),async s=>{
    connected=s.val()
    if(connected){
      await onDisconnect(path('status/'+me.id)).set({active:false,at:stamp(),game:''})
      await publish(!document.hidden)
    }
  }))
  return ()=>{trackPresence([]);stops.splice(0).forEach(stop=>stop())}
}
function publish(active){
  return set(path('status/'+me.id),{active,at:stamp(),game})
}
export const api={
  register:c=>enter(c,true),login:c=>enter(c),
  async me(){await auth.authStateReady();return identity(auth.currentUser)},
  async logout(){
    if(connected){await publish(false);await onDisconnect(path('status/'+me.id)).cancel()}
    await signOut(auth)
  },
  subscribe,trackPresence,
  token:(renew=false)=>auth.currentUser.getIdToken(renew),
  lookup:async login=>(await get(path('names/'+login))).val(),
  async persist(m,text){
    if(m.sender!==me.id)throw Error('Недостаточно прав')
    const key='messages/'+me.id+'/'+m.recipient+'/'+m.nonce
    return set(path(text===null?key:key+'/body'),text)
  },
  profile:async id=>(await get(path('profiles/'+id))).val(),
  async contacts(term){
    if(term){
      term=term.toLowerCase().replace(/^@/,'')
      if(!/^[a-z0-9_]{1,24}$/.test(term))return []
      const result=await get(query(path('names'),orderByKey(),startAt(term),endAt(term+'\uf8ff'),limitToFirst(30)))
      const found=[]
      result.forEach(s=>{if(s.val()!==me.id)found.push({id:s.val(),login:s.key})})
      return found
    }
    if(!ready)return []
    return [...peers.values()].map(p=>({...p,rows:visibleMessages(p.rows)})).filter(p=>p.login&&p.rows.length).map(p=>({
      id:p.id,login:p.login,body:p.rows.at(-1).body,time:p.rows.at(-1).sent,
      unread:p.rows.filter(m=>m.sender===p.id&&m.sent>p.read).length
    })).sort((a,b)=>b.time-a.time)
  },
  async messages(id,d){
    const p=watch(id)
    if(!ready||d.version===p.version)return {rows:[],seen:p.seen}
    d.version=p.version
    return {snapshot:true,seen:p.seen,rows:visibleMessages(p.rows).filter(m=>m.sender!==me.id||!pending.has(m.nonce)).map(m=>({...m,seen:m.sent<=(m.sender===id?p.read:p.seen)}))}
  },
  async send(id,body,nonce){
    const p=watch(id),key='messages/'+me.id+'/'+id+'/'+nonce
    pending.add(nonce)
    try{
      await update(ref(db),{[key]:{body,sent:stamp()},['contacts/'+id+'/'+me.id]:true,['contacts/'+me.id+'/'+id]:true})
    }catch(e){
      if(!(await get(path(key))).exists())throw Error('Не удалось отправить')
    }finally{pending.delete(nonce);p.version++;change()}
    notifyRecipient(id,nonce)
    const m=p.rows.find(m=>m.sender===me.id&&m.nonce===nonce)
    if(m)return {...m}
    const saved=(await get(path(key))).val()
    return {...saved,id:saved.sent,sender:me.id,recipient:id,nonce}
  },
  read:(id,through)=>set(path('receipts/'+id+'/'+me.id),through)
}
async function join(code){
  const client=crypto.randomUUID()
  const name=code||crypto.randomUUID().replaceAll('-','').slice(0,12)
  if(!/^[a-f0-9]{12}$/.test(name))throw Error('Проверь код комнаты')
  const base='rooms/'+name, members=(await get(path(base))).val()||{}
  if(code&&!Object.keys(members).length)throw Error('Комната закрыта')
  if(Object.values(members).some(m=>m?.uid===me.id))throw Error('Ты уже в комнате')
  const src=['0','1','2','3'].find(i=>!members[i])
  if(!src)throw Error('Комната заполнена')
  const slot=path(base+'/'+src),box=path('signals/'+name+'/'+me.id+'/'+client)
  const own={uid:me.id,login:me.login,client,game,muted:true,sharing:false}
  await set(slot,own)
  try{
    await Promise.all([onDisconnect(slot).remove(),onDisconnect(box).remove()])
  }catch(e){await set(slot,null);throw e}
  members[src]=own
  const r=room={client,name,slot,box,src,members,queue:[],seq:0}
  r.off=onValue(path(base),s=>r.members=s.val()||{})
  r.stop=onChildAdded(box,s=>{
    r.queue.push({...s.val(),id:++r.seq})
    set(s.ref,null).catch(()=>{})
  })
  return {room:name,client}
}
export async function request(route,args={}){
  if(route==='/presence'){
    if(args.game!==undefined){game=args.game.trim();localStorage.setItem('game:'+me.id,game)}
    if(connected&&(args.game!==undefined||args.final||document.hidden===false&&wasHidden))await publish(!args.final&&!document.hidden)
    wasHidden=!!args.final||document.hidden
    const serverTime=Date.now()+offset
    const online=[...peers.values()].filter(p=>p.login&&p.status).map(p=>({
      id:p.id,login:p.login,game:p.status.game,lastSeen:p.status.active&&connected?serverTime:p.status.at
    }))
    const statuses=[...visible.values()]
      .filter(p=>!peers.get(p.id)?.status&&typeof p.active==='boolean'&&Number.isFinite(p.at))
      .map(p=>({id:p.id,lastSeen:p.active&&connected?serverTime:p.at}))
    return {serverTime,online,statuses,game}
  }
  if(route==='/join')return join(args.room)
  const r=room
  if(!r||args.client!==r.client)return
  if(route==='/leave'){
    room=null;r.off();r.stop()
    await Promise.all([onDisconnect(r.slot).cancel(),onDisconnect(r.box).cancel()])
    if(r.members[r.src]?.client===r.client)await set(r.slot,null)
    await set(r.box,null)
    return
  }
  const own=r.members[r.src]
  if(own?.client!==r.client)throw Object.assign(Error('Соединение с комнатой потеряно'),{status:410})
  if(route==='/sync'){
    const {muted,sharing}=args
    if(own.game!==game||own.muted!==muted||own.sharing!==sharing)await update(r.slot,{muted,sharing,game})
    r.queue=r.queue.filter(s=>s.id>args.after)
    return {members:Object.values(r.members).filter(Boolean),signals:[...r.queue]}
  }
  if(route==='/signal'){
    const dst=Object.keys(r.members).find(k=>r.members[k]?.client===args.to)
    if(!dst)return
    await push(path('signals/'+r.name+'/'+r.members[dst].uid+'/'+args.to),{src:r.src,dst,fromClient:r.client,payload:JSON.stringify(args.payload)})
  }
}
let wasHidden=false
