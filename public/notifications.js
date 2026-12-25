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
async function post(route,body){
  const res=await fetch(relay+route,{method:'POST',redirect:'error',credentials:'omit',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+await token()},
    body:JSON.stringify(body),keepalive:true,signal:AbortSignal.timeout(9000)})
  if(!res.ok)throw Error('Сервис уведомлений недоступен')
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
async function bind(){
  if(!reg.pushManager)return
  if(!applicationServerKey)await prepareKey()
  const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey})
  await post('/subscribe',sub.toJSON())
  remote=true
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
      if(await reg.pushManager?.getSubscription())await detach()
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
      if(applicationServerKey&&reg.pushManager)await bind().catch(()=>{})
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
  try{await reg.showNotification('Рядом',{body:'Проверка уведомлений на этом устройстве',icon:'/icon-192.png',tag:'test'})}
  catch{label.textContent='Уведомление не отправлено. Проверь разрешения.'}
}
export function incoming(sender,nonce){
  if(!enabled||remote||Notification.permission!=='granted')return
  reg.showNotification('Рядом',{body:'Новое сообщение',icon:'/icon-192.png',tag:nonce,
    data:{sender,recipient:account}}).catch(()=>{})
}
