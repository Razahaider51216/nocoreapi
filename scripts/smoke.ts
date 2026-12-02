import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { db } from '../src/lib/db';
import { unseal } from '../src/lib/security';
import { localDatabase } from './d1-local';
const platform=await localDatabase();
const base=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw Error('Smoke test only runs against loopback.');
if(process.env.SMTP_URL)throw Error('Smoke test uses local email only; clear SMTP_URL in an isolated test environment.');
const email='http-smoke-'+randomUUID()+'@example.invalid';const password=randomBytes(24).toString('hex');let cookie='',csrf='',tenantId='';const mailIds:string[]=[];
async function call(path:string,b?:unknown,extra:Record<string,string>={}){
 const r=await fetch(base+path,{method:b===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),...extra},body:b===undefined?undefined:JSON.stringify(b)});
 const value=r.headers.get('set-cookie');if(value)cookie=value.split(';')[0];const type=r.headers.get('content-type');return {status:r.status,data:type?.includes('application/json')?await r.json():await r.text()};
}
try{
 for(const path of ['/','/auth','/docs','/status','/legal/terms','/legal/privacy','/api/health','/api/openapi'])assert.equal((await call(path)).status,200,path);
 const register=await call('/api/auth/register',{email,name:'HTTP Smoke Fixture',password});assert.equal(register.status,201);csrf=register.data.csrf;
 const u=await db.user.findUniqueOrThrow({where:{email}});tenantId=u.tenantId;
 const mails=await db.mail.findMany({where:{sent:false},orderBy:{createdAt:'desc'},take:10});const m=mails.find(x=>JSON.parse(unseal('mail',x.encryptedPayload)).to===email);assert.ok(m);mailIds.push(m.id);
 const mail=JSON.parse(unseal('mail',m.encryptedPayload));const token=mail.text.match(/token=([a-f0-9]{64})/)?.[1];assert.ok(token);
 assert.equal((await call('/api/auth/verify',{token})).status,200);assert.equal((await call('/api/auth/verify',{token})).status,400);
 const store=await call('/api/console/stores',{name:'HTTP fixture sandbox',website:'',description:'synthetic integration test',contactEmail:''});assert.equal(store.status,201);
 const account=await call('/api/console/accounts',{storeId:store.data.id,bank:'KBANK',label:'Synthetic only',holder:'SYNTHETIC TEST ONLY',number:'0000000000',promptpay:'0000000000'});assert.equal(account.status,201);
 const key=await call('/api/console/keys',{storeId:store.data.id,name:'smoke-key'});assert.equal(key.status,201);
 const headers={'X-Client-Id':key.data.client_id,'X-Client-Secret':key.data.client_secret,'Idempotency-Key':randomUUID()};const input={amount:'100.00',currency:'THB',reference:randomUUID(),account_id:account.data.id};
 const p=await call('/v1/payment-create',input,headers);assert.equal(p.status,201);const replay=await call('/v1/payment-create',input,headers);assert.equal(replay.data.payment_id,p.data.payment_id);
 const checkoutPath=new URL(p.data.checkout_url).pathname.replace('/checkout/','/api/checkout/');assert.equal((await call(checkoutPath+'?format=qr')).status,200);
 assert.equal((await call('/v1/line/status',undefined,headers)).data.status,'UNAVAILABLE');assert.equal((await call('/api/line/connect',{storeId:store.data.id})).status,503);
 const e=await call('/api/console/sandbox/events',{storeId:store.data.id,accountId:account.data.id,eventId:randomUUID(),amount:p.data.total_amount});assert.equal(e.status,200);assert.equal(e.data.result,'MATCHED');
 assert.equal((await call('/v1/payment-status?payment_id='+p.data.payment_id,undefined,headers)).data.status,'PAID');
 assert.equal((await call('/api/console/bootstrap')).status,200);
 const change=await call('/api/auth/password',{current:password,password:password+'x'});assert.equal(change.status,200);
 assert.equal((await call('/api/auth/logout',{})).status,200);assert.equal((await call('/api/console/bootstrap')).status,401);
 console.log('HTTP smoke passed: pages, signup/verification replay, session/CSRF, store/account/key, idempotent QR checkout, synthetic matching, reader 503, password change and logout.');
}finally{
 if(tenantId){await db.auditLog.deleteMany({where:{tenantId}});await db.loginHistory.deleteMany({where:{tenantId}});await db.user.deleteMany({where:{tenantId}});}
 await db.mail.deleteMany({where:{id:{in:mailIds}}});await db.$disconnect();await platform.dispose();
}
