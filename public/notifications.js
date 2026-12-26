// Fixed deployment origin. Never accept a relay address from the page URL.
const relay='https://ryadom-push.gorteldertl.workers.dev'
let applicationServerKey
const $=s=>document.querySelector(s)
const toggle=$('#notifyToggle'),test=$('#notifyTest'),label=$('#notifyState')
const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
const needsInstall=ios&&!(navigator.standalone||matchMedia('(display-mode: standalone)').matches)
const supported='Notification' in window&&'serviceWorker' in navigator&&window.isSecureContext
let account,reg,token,remote=false,enabled=false
const pref=()=> 'notifications:'+account
function render(){
  toggle.hidden=false
  toggle.disabled=!reg
  test.hidden=!enabled
  toggle.textContent=enabled?'Выключить':'Включить уведомления'
  if(needsInstall||!supported){
    toggle.hidden=true
    label.textContent=needsInstall?'Открой сайт в Safari, нажми «Поделиться» → «На экран Домой». Запусти «Рядом» с иконки и вернись в настройки.':'В этом браузере уведомления недоступны.'
  }else if(Notification.permission==='denied'){
    label.textContent='Уведомления заблокированы. Разреши их в настройках браузера или устройства и обнови страницу.'
    toggle.hidden=true
  }else if(enabled){
    label.textContent=remote?'Уведомления включены на этом устройстве, в том числе при закрытой вкладке.':'Уведомления включены, пока сайт открыт и браузер поддерживает соединение. Фоновая доставка не подключена.'
  }else label.textContent='Получай уведомления о новых сообщениях на этом устройстве. Текст переписки останется скрытым.'
}
export async function post(route,body,renew=false){
  const res=await fetch(relay+route,{method:'POST',redirect:'error',credentials:'omit',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+await token(renew)},
    body:JSON.stringify(body),keepalive:['/send','/unsubscribe'].includes(route),signal:AbortSignal.timeout(9000)})
  if(route==='/action'&&res.status===401&&!renew)return post(route,body,true)
  if(!res.ok){
    const details=await res.json().catch(()=>({}))
    throw Object.assign(Error('Ошибка сервера '+res.status),{status:res.status,reason:details?.code})
  }
  return res.json()
}
export function notifyRecipient(to,nonce){
  if(relay&&account)post('/send',{to,nonce}).catch(()=>{})
}
async function prepareKey(){
  const response=await fetch(relay+'/key',{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(7000)})
  if(!response.ok)throw Error()
  const {key}=await response.json()
  if(!/^[a-zA-Z0-9_-]{87}$/.test(key))throw Error()
  applicationServerKey=Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0))
}
async function bind(fromClick=false){
  if(!reg.pushManager)throw Error('Браузер не поддерживает Push API')
  if(!applicationServerKey)await prepareKey()
  const sub=(!fromClick&&await reg.pushManager.getSubscription())||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey})
  await post('/subscribe',sub.toJSON())
  remote=true
  return sub
}
async function detach(){
  remote=false
  const sub=await reg?.pushManager?.getSubscription()
  if(sub){
    const remove=relay?post('/unsubscribe',{endpoint:sub.endpoint}).catch(()=>{}):null
    await sub.unsubscribe()
    await remove
  }
  for(const n of await reg?.getNotifications()||[])n.close()
}
export async function stopNotifications(){
  enabled=false
  localStorage.removeItem(pref())
  await detach().catch(()=>{})
}
export async function initNotifications(id,getToken,open){
  account=id;token=getToken
  render()
  if(needsInstall||!supported)return
  const route=data=>{if(data?.recipient===id&&data.sender)open(data.sender)}
  navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='openChat')route(e.data.data)})
  const params=new URLSearchParams(location.hash.slice(1))
  if(params.has('chat')){
    history.replaceState(null,'',location.pathname)
    route({sender:params.get('chat'),recipient:params.get('account')})
  }
  try{
    await navigator.serviceWorker.register('/sw.js')
    const swReady=navigator.serviceWorker.ready
    reg=await swReady
    enabled=Notification.permission==='granted'&&localStorage.getItem(pref())==='yes'
    if(enabled)await bind().catch(()=>{})
    else {
      if(Notification.permission==='denied'&&await reg.pushManager?.getSubscription())await detach()
      if(reg.pushManager)prepareKey().catch(()=>{})
    }
    render()
  }catch{label.textContent='Не удалось подключить уведомления. Обнови страницу.'}
}
toggle.onclick=async()=>{
  toggle.disabled=true
  try{
    if(enabled)await stopNotifications()
    else {
      // Subscribe directly from the user gesture on iOS.
      if(applicationServerKey&&reg.pushManager)await bind(true).catch(()=>{})
      if(!remote&&Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted'){
        render()
        return
      }
      enabled=true
      localStorage.setItem(pref(),'yes')
      if(!remote)await bind().catch(()=>{})
    }
    render()
  }catch{render();label.textContent='Проверь разрешение на уведомления в браузере.'}
}
test.onclick=async()=>{
  test.disabled=toggle.disabled=true
  label.textContent='Отправляем пробное уведомление через сервер…'
  try{
    const sub=await bind()
    const {status}=await post('/test',{endpoint:sub.endpoint})
    if(status===410||status===404){
      remote=false
      await sub.unsubscribe()
      label.textContent='Подписка устарела. Нажми «Проверить» ещё раз, чтобы подключить её заново.'
    }else if(status===429){
      label.textContent='Слишком частые проверки. Подожди немного и повтори.'
    }else if(status>=200&&status<300){
      const provider=ios?'Apple':'Служба доставки'
      label.textContent=provider+' приняла пробное уведомление. Если баннера нет, проверь разрешения и режим «Фокусирование».'
    }else{
      label.textContent='Служба доставки отклонила проверку. Код '+(status||'неизвестен')+'.'
    }
  }catch(e){
    label.textContent=e.name==='NotAllowedError'?'Проверь разрешение на уведомления для «Рядом».':
      e.message.startsWith('Сервер уведомлений')?e.message:'Нет связи с сервисом уведомлений. Проверь подключение и повтори.'
  }finally{test.disabled=toggle.disabled=false}
}
export function incoming(sender,nonce){
  if(!enabled||remote||Notification.permission!=='granted')return
  reg.showNotification('Рядом',{body:'Новое сообщение',icon:'/icon-192.png',tag:nonce,
    data:{sender,recipient:account}}).catch(()=>{})
}
