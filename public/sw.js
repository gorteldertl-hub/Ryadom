self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('push',event=>{
  const data=event.data?.json()
  if(!data?.nonce)return
  event.waitUntil(self.registration.showNotification('Рядом',{
    body:data.test?'Пробное уведомление от «Рядом»':'Новое сообщение',icon:'/icon-192.png',tag:data.nonce,data:{sender:data.sender,recipient:data.recipient}
  }))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil((async()=>{
    const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    const dest=tabs.find(t=>t.focused)||tabs[0]
    const data=event.notification.data
    if(dest){
      await dest.focus()
      dest.postMessage({type:'openChat',data})
    }else{
      const hash=data?.sender?'#chat='+encodeURIComponent(data.sender)+'&account='+encodeURIComponent(data.recipient):''
      await self.clients.openWindow('/'+hash)
    }
  })())
})
