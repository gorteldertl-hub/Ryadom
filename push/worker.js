import {DurableObject} from 'cloudflare:workers'
import {buildPushPayload} from '@block65/webcrypto-web-push'
import {createRemoteJWKSet,jwtVerify} from 'jose'

const project='ryadom-6340a'
const db='https://ryadom-6340a-default-rtdb.europe-west1.firebasedatabase.app'
const home='https://ryadom-6340a.web.app'
const jwks=createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))
const uid=/^[a-zA-Z0-9_-]{1,128}$/
function validEndpoint(endpoint){
  if(typeof endpoint!=='string'||endpoint.length>2048)return false
  let u
  try{u=new URL(endpoint)}catch{return false}
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash)return false
  return (u.hostname==='fcm.googleapis.com'&&/^\/(fcm|wp)\//.test(u.pathname))||
    u.hostname==='updates.push.services.mozilla.com'||u.hostname==='web.push.apple.com'||
    u.hostname.endsWith('.notify.windows.com')
}
const encoded=data=>btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
export class PushRegistry extends DurableObject{
  constructor(ctx,env){
    super(ctx,env)
    this.sql=ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS devices(endpoint TEXT PRIMARY KEY, owner TEXT, data TEXT, updated INTEGER)')
    this.sql.exec('CREATE INDEX IF NOT EXISTS by_owner ON devices(owner,updated)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS recent(id TEXT PRIMARY KEY, sender TEXT, recipient TEXT, at INTEGER)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS avatars(owner TEXT PRIMARY KEY, image TEXT NOT NULL)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS cards(owner TEXT PRIMARY KEY,data TEXT)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS folders(owner TEXT PRIMARY KEY,data TEXT,version INTEGER)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS actions(seq INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT,kind TEXT,ref TEXT,value TEXT,UNIQUE(owner,kind,ref))')
    this.sql.exec('CREATE INDEX IF NOT EXISTS action_sync ON actions(owner,seq)')
    ctx.blockConcurrencyWhile(async()=>{
      this.keys=await ctx.storage.get('vapid')
      if(!this.keys){
        const kp=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
        this.keys={privateJWK:await crypto.subtle.exportKey('jwk',kp.privateKey),publicKey:encoded(await crypto.subtle.exportKey('raw',kp.publicKey))}
        await ctx.storage.put('vapid',this.keys)
      }
    })
  }
  async profiles(ids){
    return this.sql.exec('SELECT owner,data FROM cards WHERE owner IN ('+ids.map(()=>'?').join(',')+')',...ids).toArray().map(r=>({id:r.owner,...JSON.parse(r.data)}))
  }
  async saveCard(owner,card){
    this.sql.exec('INSERT OR REPLACE INTO cards VALUES(?,?)',owner,JSON.stringify(card))
  }
  async preferences(owner,folders,version){
    const row=this.sql.exec('SELECT data,version FROM folders WHERE owner=?',owner).toArray()[0]
    const current=row?.version||0
    if(!folders)return {folders:row?JSON.parse(row.data):[],version:current}
    if(version!==current)return {conflict:true}
    this.sql.exec('INSERT OR REPLACE INTO folders VALUES(?,?,?)',owner,JSON.stringify(folders),current+1)
    return {folders,version:current+1}
  }
  async changes(owner,after){
    const rows=this.sql.exec('SELECT seq,kind,ref,value FROM actions WHERE owner=? AND seq>? ORDER BY seq LIMIT 101',owner,after).toArray()
    return {more:rows.length>100,rows:rows.slice(0,100)}
  }
  async action(owner,from,to,nonce,action,body){
    const ref=from+':'+to+':'+nonce
    const put=(who,kind,key,value)=>this.sql.exec('INSERT OR REPLACE INTO actions(owner,kind,ref,value) VALUES(?,?,?,?)',who,kind,key,value)
    if(action==='hide'){put(owner,'hide',ref,'');return true}
    const existing=this.sql.exec("SELECT value FROM actions WHERE owner=? AND kind='change' AND ref=?",from,ref).toArray()[0]
    if(existing?.value===''&&action!=='unpin')return false
    for(const who of [from,to]){
      if(action==='pin'||action==='unpin')put(who,'pin',who===from?to:from,action==='pin'?ref:'')
      else put(who,'change',ref,action==='edit'?body:'')
    }
    return true
  }
  async saveAvatar(owner,image){
    if(image===null)this.sql.exec('DELETE FROM avatars WHERE owner=?',owner)
    else this.sql.exec('INSERT OR REPLACE INTO avatars(owner,image) VALUES(?,?)',owner,image)
  }
  async avatars(ids){
    const slots=ids.map(()=>'?').join(',')
    return this.sql.exec('SELECT owner,image FROM avatars WHERE owner IN ('+slots+')',...ids).toArray()
  }
  async key(){return this.keys.publicKey}
  async device(owner,endpoint,subscription){
    if(!subscription){
      this.sql.exec('DELETE FROM devices WHERE owner=? AND endpoint=?',owner,endpoint)
      return
    }
    this.sql.exec('INSERT OR REPLACE INTO devices VALUES(?,?,?,?)',endpoint,owner,JSON.stringify(subscription),Date.now())
    this.sql.exec('DELETE FROM devices WHERE endpoint IN (SELECT endpoint FROM devices WHERE owner=? ORDER BY updated DESC LIMIT -1 OFFSET 6)',owner)
  }
  async send(sender,recipient,nonce,testEndpoint=null){
    const now=Date.now(),id=sender+':'+recipient+':'+nonce
    this.sql.exec('DELETE FROM recent WHERE at<?',now-180000)
    if(testEndpoint&&this.sql.exec('SELECT 1 FROM recent WHERE sender=? AND recipient=? AND at>? LIMIT 1',sender,sender,now-5000).toArray().length)return 429
    if(this.sql.exec('SELECT 1 FROM recent WHERE id=?',id).toArray().length)return
    if(this.sql.exec('SELECT count(*) n FROM recent WHERE sender=? AND at>?',sender,now-60000).one().n>=30)return 429
    this.sql.exec('INSERT INTO recent VALUES(?,?,?,?)',id,sender,recipient,now)
    if(!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(now+240000)
    const devices=this.sql.exec('SELECT * FROM devices WHERE owner=?',recipient).toArray()
    const results=await Promise.allSettled(devices.filter(d=>!testEndpoint||d.endpoint===testEndpoint).map(async d=>{
      const subscription=JSON.parse(d.data)
      const data=testEndpoint?{test:true,nonce}:{sender,recipient,nonce}
      const request=await buildPushPayload({data,options:{ttl:testEndpoint?60:1800,urgency:'high'}},
        subscription,{subject:home,publicKey:this.keys.publicKey,privateKey:this.keys.privateJWK.d})
      const res=await fetch(d.endpoint,{...request,redirect:'error'})
      if([404,410].includes(res.status))this.sql.exec('DELETE FROM devices WHERE endpoint=? AND updated=?',d.endpoint,d.updated)
      await res.body?.cancel()
      return res.status
    }))
    if(testEndpoint)return results.length?(results[0].value||502):410
    for(const result of results)if(result.status==='rejected'||result.value>=300)
      console.warn('Push failed',result.value||502)
  }
  async alarm(){
    this.sql.exec('DELETE FROM recent WHERE at<?',Date.now()-180000)
    if(this.sql.exec('SELECT 1 FROM recent LIMIT 1').toArray().length)await this.ctx.storage.setAlarm(Date.now()+240000)
  }
}
export default {
  async fetch(req,env,ctx){
    const origin=req.headers.get('Origin')
    const route=new URL(req.url).pathname
    if(route==='/'&&req.method==='GET')return new Response('Ryadom push service v5')
    if(![home,'https://ryadom-6340a.firebaseapp.com'].includes(origin))return new Response(null,{status:403})
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS',Vary:'Origin','Cache-Control':'no-store'}
    const reply=(status,data={})=>Response.json(data,{headers,status})
    if(req.method==='OPTIONS')return new Response(null,{headers,status:204})
    const registry=env.PUSH.get(env.PUSH.idFromName('ryadom-v1'))
    if(route==='/key'&&req.method==='GET')return reply(200,{key:await registry.key(),version:2})
    if(req.method!=='POST'||Number(req.headers.get('Content-Length')||99999)>(['/avatar','/folders','/action'].includes(route)?65000:10000))return reply(400)
    let verified=false
    try{
      const token=req.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1]
      const {payload}=await jwtVerify(token,jwks,{issuer:'https://securetoken.google.com/'+project,audience:project,algorithms:['RS256'],requiredClaims:['sub','exp','iat']})
      const owner=payload.sub
      if(!uid.test(owner))return reply(403)
      verified=true
      const body=await req.json()
      const validId=x=>typeof x==='string'&&uid.test(x)
      const validName=(x,max)=>typeof x==='string'&&x.length<=max&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(x)
      if(route==='/profiles'){
        if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>50||!body.ids.every(validId))return reply(400)
        return reply(200,await registry.profiles(body.ids))
      }
      if(route==='/profile'){
        const {name,bio,colors,angle}=body
        if(!validName(name,64)||!validName(bio,150)||!Array.isArray(colors)||colors.length!==4||
          !colors.every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c))||!Number.isInteger(angle)||angle<0||angle>360)return reply(400)
        await registry.saveCard(owner,{name:name.trim(),bio:bio.trim(),colors,angle})
        return reply(200)
      }
      if(route==='/folders'){
        const {folders,version}=body
        if(folders!==undefined&&(!Array.isArray(folders)||folders.length>60||!folders.every(f=>
          validId(f.id)&&validName(f.name,50)&&f.name.trim()&&Array.isArray(f.chats)&&f.chats.every(validId))))return reply(400)
        return reply(200,await registry.preferences(owner,folders?.map(({id,name,chats})=>({id,name,chats})),version))
      }
      if(route==='/changes'){
        if(!Number.isSafeInteger(body.after)||body.after<0)return reply(400)
        return reply(200,await registry.changes(owner,body.after))
      }
      if(route==='/action'){
        const {from,to,nonce,action,text}=body
        if(!validId(from)||!validId(to)||from===to||![from,to].includes(owner)||
          typeof nonce!=='string'||!/^[a-f0-9-]{36}$/.test(nonce)||
          !['hide','delete','edit','pin','unpin'].includes(action))return reply(400)
        if((action==='delete'||action==='edit')&&owner!==from)return reply(403)
        if(action==='edit'&&(typeof text!=='string'||!text.trim()||text.length>4000))return reply(400)
        let sent
        try{
          const check=await fetch(db+'/messages/'+from+'/'+to+'/'+nonce+'/sent.json?auth='+encodeURIComponent(token),{
            redirect:'error',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(5500)
          })
          if(!check.ok)return reply(check.status===401||check.status===403?403:502,{code:'database'})
          sent=await check.json()
        }catch{return reply(502,{code:'read'})}
        if(typeof sent!=='number')return reply(404,{code:'missing'})
        if(!await registry.action(owner,from,to,nonce,action,text))return reply(409,{code:'deleted'})
        return reply(200)
      }
      if(route==='/avatar'){
        const {image}=body
        if(image!==null&&(typeof image!=='string'||image.length>64000||
          !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image)))return reply(400)
        await registry.saveAvatar(owner,image)
        return reply(200)
      }
      if(route==='/avatars'){
        const {ids}=body
        if(!Array.isArray(ids)||!ids.length||ids.length>8||!ids.every(id=>typeof id==='string'&&uid.test(id)))return reply(400)
        return reply(200,await registry.avatars(ids))
      }
      const {endpoint,keys,to,nonce}=body
      if(route==='/send'){
        if(typeof to!=='string'||!uid.test(to)||owner===to||typeof nonce!=='string'||!/^[a-f0-9-]{36}$/.test(nonce))return reply(400)
        // Verify a fresh committed message without reading its text.
        const check=await fetch(db+'/messages/'+owner+'/'+to+'/'+nonce+'/sent.json?auth='+encodeURIComponent(token),{redirect:'error',cache:'no-store'})
        const sent=check.ok&&await check.json()
        if(typeof sent!=='number'||Math.abs(Date.now()-sent)>120000)return reply(403)
        ctx.waitUntil(registry.send(owner,to,nonce))
        return reply(202)
      }
      if(!validEndpoint(endpoint))return reply(400)
      if(route==='/test'){
        const status=await registry.send(owner,owner,crypto.randomUUID(),endpoint)
        return reply(200,{status})
      }
      if(route==='/unsubscribe')await registry.device(owner,endpoint,null)
      else if(route==='/subscribe'&&typeof keys?.p256dh==='string'&&typeof keys.auth==='string'&&/^[\w-]{87}$/.test(keys.p256dh)&&/^[\w-]{22}$/.test(keys.auth))
        await registry.device(owner,endpoint,{endpoint,keys:{auth:keys.auth,p256dh:keys.p256dh}})
      else return reply(400)
      return reply(200)
    }catch{
      if(!verified)return reply(401,{code:'session'})
      return reply(503,{code:'service'})
    }
  }
}
