import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { createHmac } from 'node:crypto';
import ipaddr from 'ipaddr.js';
import { db,d1,sqlDate } from './db';
import { fail,unseal,equal } from './security';
export function publicAddress(address:string) {try {const a=ipaddr.process(address);return a.range()==='unicast';}catch{return false;}}
export async function validateWebhook(value:string){
 let u:URL;try{u=new URL(value);}catch{fail('INVALID_WEBHOOK_URL');}
 if(u.protocol!=='https:'||u.username||u.password||u.hash||u.port&&u.port!=='443')fail('WEBHOOK_REQUIRES_PUBLIC_HTTPS');
 const hostname=u.hostname.replace(/^\[|\]$/g,'');
 const addresses=await lookup(hostname,{all:true}).catch(()=>fail('WEBHOOK_DNS_FAILED'));
 if(!addresses.length||addresses.some(a=>!publicAddress(a.address)))fail('WEBHOOK_PRIVATE_ADDRESS');
 return {u,address:addresses[0]};
}
export const signWebhook=(secret:string,timestamp:string,id:string,payload:string)=>createHmac('sha256',secret).update(`${timestamp}.${id}.${payload}`).digest('hex');
export function verifyWebhook(secret:string,timestamp:string,id:string,payload:string,signature:string,now=Date.now()){
 if(!/^\d+$/.test(timestamp)||Math.abs(now/1000-Number(timestamp))>300)return false;
 return equal(signWebhook(secret,timestamp,id,payload),signature);
}
export async function deliver(url:string,secret:string,id:string,payload:string){
 const {u,address}=await validateWebhook(url); const timestamp=String(Math.floor(Date.now()/1000));
 return new Promise<number>((resolve,reject)=>{
  // Pin the validated address; TLS still verifies the original hostname. No redirects.
  const req=https.request(u,{method:'POST',timeout:8000,lookup:(_host,_options,cb)=>cb(null,address.address,address.family),headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload),'X-NCore-Timestamp':timestamp,'X-NCore-Delivery':id,'X-NCore-Signature':signWebhook(secret,timestamp,id,payload),'User-Agent':'NCore-Webhooks/1'}},res=>{res.resume();resolve(res.statusCode??0);});
  req.on('timeout',()=>req.destroy(Error('TIMEOUT')));req.on('error',reject);req.end(payload);
 });
}
export async function processWebhook(send:typeof deliver=deliver){
 const now=sqlDate(new Date()),stale=sqlDate(new Date(Date.now()-120000));
 const result=await d1().prepare(`UPDATE WebhookDelivery SET status='PROCESSING', lockedAt=? WHERE id=(SELECT id FROM WebhookDelivery WHERE ((status='PENDING' AND nextAt<=?) OR (status='PROCESSING' AND lockedAt<?)) ORDER BY nextAt LIMIT 1) RETURNING id`).bind(now,now,stale).all<{id:string}>();const rows=result.results;
 if(!rows.length)return false;
 const d=await db.webhookDelivery.findUniqueOrThrow({where:{id:rows[0].id}});
 const store=await db.store.findFirst({where:{id:d.storeId,tenantId:d.tenantId,active:true}});let statusCode=0,error:string|null=null;
 try{if(!store?.webhookUrl||!store.webhookSecret)throw Error('ENDPOINT_DISABLED');statusCode=await send(store.webhookUrl,unseal(d.tenantId,store.webhookSecret),d.id,d.payload);if(statusCode<200||statusCode>=300)error='NON_2XX';}catch{error='DELIVERY_FAILED';}
 const attempts=d.attempts+1;
 await db.webhookDelivery.update({where:{id:d.id},data:{attempts,responseStatus:statusCode||null,error,status:error?(attempts>=8?'DEAD':'PENDING'):'DELIVERED',nextAt:new Date(Date.now()+Math.min(3600000,10000*2**attempts)),lockedAt:null}});return true;
}
