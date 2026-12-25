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
    ctx.blockConcurrencyWhile(async()=>{
      this.keys=await ctx.storage.get('vapid')
      if(!this.keys){
        const kp=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
        this.keys={privateJWK:await crypto.subtle.exportKey('jwk',kp.privateKey),publicKey:encoded(await crypto.subtle.exportKey('raw',kp.publicKey))}
        await ctx.storage.put('vapid',this.keys)
      }
    })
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
    if(route==='/'&&req.method==='GET')return new Response('Ryadom push service v3')
    if(![home,'https://ryadom-6340a.firebaseapp.com'].includes(origin))return new Response(null,{status:403})
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS',Vary:'Origin','Cache-Control':'no-store'}
    const reply=(status,data={})=>Response.json(data,{headers,status})
    if(req.method==='OPTIONS')return new Response(null,{headers,status:204})
    const registry=env.PUSH.get(env.PUSH.idFromName('ryadom-v1'))
    if(route==='/key'&&req.method==='GET')return reply(200,{key:await registry.key(),version:2})
    if(req.method!=='POST'||Number(req.headers.get('Content-Length')||99999)>(route==='/avatar'?65000:5000))return reply(400)
    try{
      const token=req.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1]
      const {payload}=await jwtVerify(token,jwks,{issuer:'https://securetoken.google.com/'+project,audience:project,algorithms:['RS256'],requiredClaims:['sub','exp','iat']})
      const owner=payload.sub
      if(!uid.test(owner))return reply(403)
      const body=await req.json()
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
    }catch{return reply(403)}
  }
}
