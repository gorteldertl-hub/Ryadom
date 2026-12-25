import {syncPresence} from './presence.js'
import {request} from './api.js'
const $=s=>document.querySelector(s)
let current, warn, me, statusLoaded=false
const peers=new Map()
function person(parent,name,status){
  const row=document.createElement('div'),detail=document.createElement('small')
  row.textContent=name
  detail.textContent=status
  row.append(detail)
  parent.append(row)
}
async function presence(game){
  const started=Date.now()
  const data=await request('/presence',{game})
  syncPresence(data,renderFriends,started)
  if(statusLoaded&&game===undefined)return
  const field=$('#gameForm input')
  if((!statusLoaded && !field.value) || game!==undefined) field.value=data.game
  statusLoaded=true
  $('#saved').textContent=data.game?'Играю в '+data.game:'Статус виден собеседникам. Укажи игру вручную.'
}
let lastFriends
function renderFriends(online){
  const key=JSON.stringify(online.map(u=>[u.id,u.game]))
  if(key===lastFriends)return
  lastFriends=key
  $('#friends').replaceChildren()
  if(!online.length) $('#friends').textContent='Здесь появятся собеседники из твоих чатов, когда зайдут в «Рядом».'
  for(const u of online) person($('#friends'),u.login,u.game||'В сети')
}
export function startGames(user,report,refresh){
  warn=report
  me=user
  const visit=games=>{
    $('#shell').classList.toggle('playing',games)
    $('#games').hidden=!games
    $('#messagesTab').setAttribute('aria-pressed',String(!games))
    $('#gamesTab').setAttribute('aria-pressed',String(games))
    if(games) presence().catch(warn)
    else refresh()
  }
  $('#messagesTab').onclick=()=>visit(false)
  $('#gamesTab').onclick=()=>visit(true)
  $('#gameForm').onsubmit=e=>{e.preventDefault();presence($('#gameForm input').value).catch(warn)}
  $('#clearGame').onclick=()=>presence('').catch(warn)
  let pending=0
  const heartbeat=()=>{
    if(document.hidden||pending>=2)return
    pending++
    presence().catch(e=>{if(e.status===401)warn(e)}).finally(()=>pending--)
  }
  heartbeat()
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      request('/presence',{final:true}).catch(()=>{})
    }else heartbeat()
  })
  setInterval(heartbeat,350)
  $('#create').onclick=()=>join('')
  $('#join').onsubmit=e=>{e.preventDefault();join($('#join input').value.trim().toLowerCase())}
  $('#hangup').onclick=()=>leave().catch(warn)
  $('#mic').onclick=()=>microphone().catch(warn)
  $('#share').onclick=()=>share().catch(warn)
  $('#sound').onclick=()=>{
    $('#sound').hidden=true
    for(const a of document.querySelectorAll('#videos audio')) a.play().catch(()=>$('#sound').hidden=false)
  }
  $('#copy').onclick=async()=>{
    const text='Рядом · Код комнаты '+current.room+'\n'+location.origin
    try{
      if(window.webkit?.messageHandlers?.invite) window.webkit.messageHandlers.invite.postMessage(current.room)
      else if(navigator.share) await navigator.share({text})
      else {await navigator.clipboard.writeText(text);$('#hint').textContent='Приглашение скопировано'}
    }catch(e){if(e.name!=='AbortError')warn(new Error('Скопируй код вручную'))}
  }
  addEventListener('pagehide',()=>{
    if(current) leave(true).catch(()=>{})
  })
}
function closePeer(id){
  const p=peers.get(id)
  if(!p)return
  p.pc.close()
  p.audio.remove()
  p.video.remove()
  peers.delete(id)
}
export async function leave(beacon=false){
  const c=current
  current=null
  if(!c)return
  clearTimeout(c.timer)
  for(const id of peers.keys())closePeer(id)
  c.mic?.stop()
  c.screen?.stop()
  $('#videos').replaceChildren()
  $('#room').hidden=true
  $('#lobby').hidden=false
  $('#gamesTab').textContent='Игры'
  $('#gamesTab').classList.remove('live')
  await request('/leave',{client:c.client})
}
let busy=false
async function join(room){
  if(busy||current)return
  if(!window.RTCPeerConnection)return warn(new Error('Для звонков нужен браузер с WebRTC'))
  busy=true
  try{
    const c=await request('/join',{room})
    current=c
    c.after=0
    c.start=Date.now()
    $('#members').replaceChildren()
    $('#code').textContent=c.room
    $('#room').hidden=false
    $('#lobby').hidden=true
    $('#gamesTab').classList.add('live')
    $('#gamesTab').textContent='Игры · В эфире'
    $('#mic').textContent='Включить микрофон'
    $('#share').textContent='Показать экран'
    $('#sound').hidden=true
    $('#share').disabled=!navigator.mediaDevices?.getDisplayMedia
    $('#hint').textContent=$('#share').disabled?'Здесь доступен просмотр. Чтобы показать экран, зайди с компьютера.':'Показывай только нужное окно. Выход из комнаты остановит трансляцию.'
    sync(c)
  }catch(e){warn(e)}finally{busy=false}
}
function connect(c,m){
  const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]})
  const audio=document.createElement('audio'),video=document.createElement('video')
  video.playsInline=true
  video.autoplay=true
  video.controls=true
  video.muted=true
  video.hidden=true
  video.title=m.login
  audio.autoplay=true
  $('#videos').append(audio,video)
  const p={pc,audio,video,pending:[],sending:Promise.resolve()}
  peers.set(m.client,p)
  const send=payload=>{
    p.sending=p.sending.then(async()=>{
      if(current===c&&pc.signalingState!=='closed') await request('/signal',{client:c.client,to:m.client,payload})
    }).catch(e=>{if(current===c)warn(e)})
    return p.sending
  }
  p.send=send
  pc.onicecandidate=e=>{if(e.candidate)send({ice:e.candidate.toJSON()})}
  pc.ontrack=e=>{
    const target=e.track.kind==='audio'?audio:video
    target.srcObject=new MediaStream([e.track])
    target.play().catch(()=>{if(target===audio)$('#sound').hidden=false})
  }
  p.call=c
  if(me.id<m.uid){
    p.audioTx=pc.addTransceiver(c.mic||'audio',{direction:'sendrecv'}).sender
    p.videoTx=pc.addTransceiver(c.screen||'video',{direction:'sendrecv'}).sender
    pc.setLocalDescription().then(()=>send({sdp:pc.localDescription.toJSON()})).catch(e=>{if(current===c)warn(e)})
  }
  return p
}
async function receive(p,msg){
  const {pc}=p
  if(msg.sdp){
    await pc.setRemoteDescription(msg.sdp)
    if(msg.sdp.type==='offer'){
      for(const tx of pc.getTransceivers()){
        const audio=tx.receiver.track.kind==='audio'
        tx.direction='sendrecv'
        p[audio?'audioTx':'videoTx']=tx.sender
        await tx.sender.replaceTrack((audio?p.call.mic:p.call.screen)||null)
      }
      await pc.setLocalDescription()
      p.send({sdp:pc.localDescription.toJSON()})
    }
    for(const ice of p.pending)await pc.addIceCandidate(ice)
    p.pending=[]
  }else if(msg.ice){
    if(pc.remoteDescription)await pc.addIceCandidate(msg.ice)
    else p.pending.push(msg.ice)
  }
}
async function sync(c){
  if(c!==current)return
  try{
    const {members,signals}=await request('/sync',{client:c.client,after:c.after,muted:!c.mic?.enabled,sharing:!!c.screen})
    if(current!==c)return
    for(const id of peers.keys())if(!members.some(m=>m.client===id))closePeer(id)
    $('#members').replaceChildren()
    $('#count').textContent=members.length+' / 4'
    for(const m of members){
      const own=m.uid===me.id
      let info=[m.game,m.muted?'Микрофон выключен':'Микрофон включён',m.sharing?'Демонстрация':null]
      if(!own){
        const p=peers.get(m.client)||connect(c,m)
        p.video.hidden=!m.sharing
        const state=p.pc.connectionState
        if(state!=='connected')info.push(state==='failed'?'Нет соединения. Перезайди в комнату':'Подключение…')
      }
      person($('#members'),m.login+(own?' · ты':''),info.filter(Boolean).join(' · '))
    }
    for(const s of signals){
      if(current!==c)return
      const p=peers.get(s.fromClient)
      if(!p&&!members.some(m=>m.client===s.fromClient)&&!c.deferred){c.deferred=true;break}
      c.deferred=false
      c.after=s.id
      if(p)await receive(p,JSON.parse(s.payload))
    }
    c.ok=Date.now()
  }catch(e){
    if(c!==current)return
    if([410,401].includes(e.status)||Date.now()-(c.ok||c.start)>30000)await leave().catch(()=>{})
    warn(e)
  }finally{if(current===c)c.timer=setTimeout(()=>sync(c),1500)}
}
async function microphone(){
  const c=current
  if(!c||c.asking)return
  if(!c.mic){
    c.asking=true
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})
      const track=stream.getAudioTracks()[0]
      if(current!==c){track.stop();return}
      c.mic=track
      track.onended=()=>{if(current===c){c.mic=null;$('#mic').textContent='Включить микрофон'}}
      await Promise.all([...peers.values()].map(p=>p.audioTx?.replaceTrack(track)))
    }catch{throw new Error('Проверь доступ к микрофону в настройках устройства')}
    finally{c.asking=false}
  }else c.mic.enabled=!c.mic.enabled
  $('#mic').textContent=c.mic.enabled?'Выключить микрофон':'Включить микрофон'
}
async function share(){
  const c=current
  if(!c||c.picking)return
  const stop=()=>{
    c.screen?.stop()
    c.screen=null
    if(c!==current)return
    $('#selfView')?.remove()
    $('#share').textContent='Показать экран'
    for(const p of peers.values())p.videoTx?.replaceTrack(null).catch(warn)
  }
  if(c.screen)return stop()
  c.picking=true
  try{
    const stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:24,max:30}},audio:false})
    const track=stream.getVideoTracks()[0]
    if(current!==c){track.stop();return}
    c.screen=track
    track.onended=stop
    const preview=document.createElement('video')
    preview.id='selfView'
    preview.muted=preview.autoplay=preview.playsInline=true
    preview.srcObject=stream
    $('#videos').prepend(preview)
    $('#share').textContent='Остановить показ'
    await Promise.all([...peers.values()].map(p=>p.videoTx?.replaceTrack(track)))
  }catch(e){stop();if(e.name!=='NotAllowedError')throw e}
  finally{c.picking=false}
}
