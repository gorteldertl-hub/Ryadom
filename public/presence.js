const time=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'})
const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric'})
const plurals=new Intl.PluralRules('ru')
function ago(n,one,few,many){
  const word=({one,few,many})[plurals.select(n)]||many
  return 'Был в сети '+n+' '+word+' назад'
}
export function activity(user){
  if(user?.online)return 'В сети'
  if(!user?.lastSeen)return ''
  const now=new Date(user.serverTime),last=new Date(user.lastSeen)
  const mins=Math.max(0,Math.floor((now-last)/60000))
  if(mins===0)return 'Был в сети только что'
  if(mins<60)return ago(mins,'минуту','минуты','минут')
  if(last.toDateString()===now.toDateString())return ago(Math.floor(mins/60),'час','часа','часов')
  const yesterday=new Date(now)
  yesterday.setDate(now.getDate()-1)
  const day=last.toDateString()===yesterday.toDateString()?'вчера':date.format(last)
  return 'Был в сети '+day+' в '+time.format(last)
}
const latest=new Map()
const ttl=1000
let expiry,deadline=Infinity,renderGames=()=>{},friends=[],snapshot=0
function remember(user,received=Date.now()){
  if(!user?.id||!user.lastSeen)return
  const prior=latest.get(user.id)
  if(prior&&prior.serverTime>=user.serverTime)return
  const until=received+Math.max(0,ttl-(user.serverTime-user.lastSeen))
  const end=prior?.lastSeen===user.lastSeen?Math.min(prior.until,until):until
  latest.set(user.id,{lastSeen:user.lastSeen,serverTime:user.serverTime,until:end,received})
  if(end>Date.now()&&end<deadline)schedule(end)
}
function schedule(end){
  clearTimeout(expiry)
  deadline=end
  if(Number.isFinite(end))expiry=setTimeout(update,Math.max(0,end-Date.now()))
}
function paint(node,now){
  const u=latest.get(node.dataset.presence)
  const online=!!u&&u.until>now
  const text=u?activity({...u,online,serverTime:u.serverTime+now-u.received}):''
  node.hidden=!text
  node.classList.toggle('online',online)
  if(node.textContent!==text)node.textContent=text
}
function update(){
  const now=Date.now()
  document.querySelectorAll('[data-presence]').forEach(node=>paint(node,now))
  renderGames(friends.filter(u=>latest.get(u.id)?.until>now))
  let next=Infinity
  for(const u of latest.values())if(u.until>now)next=Math.min(next,u.until)
  schedule(next)
}
export function showPresence(node,user){
  node.dataset.presence=user?.id||''
  remember(user)
  paint(node,Date.now())
}
export function syncPresence(data,render,started){
  if(data.serverTime<snapshot)return
  snapshot=data.serverTime
  const received=Math.round((started+Date.now())/2)
  renderGames=render
  friends=data.online
  const current=[...friends,...(data.statuses||[])]
  const ids=new Set(current.map(u=>u.id))
  for(const id of latest.keys())if(!ids.has(id))latest.delete(id)
  for(const u of current)remember({...u,online:true,serverTime:snapshot},received)
  update()
}
