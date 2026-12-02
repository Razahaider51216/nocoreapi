import { after,before,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,createHmac } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { PrismaD1 } from '@prisma/adapter-d1';
import { testDatabase } from './d1-fixture';
import { d1,atomic } from '../src/lib/db';
import { db } from '../src/lib/db';
import { createPayment,cancelPayment,sandboxEvent,expirePayments,satang } from '../src/lib/payments';
import { seal,unseal,hash,passwordHash,fingerprint } from '../src/lib/security';
import { signWebhook,verifyWebhook,publicAddress,validateWebhook,processWebhook } from '../src/lib/webhooks';
import { getReaderAdapter,assertReadOnlyOperation,validateProvider } from '../src/lib/line/adapter';
import { POST as authPost } from '../src/app/api/auth/[action]/route';
import { POST as consolePost,GET as consoleGet } from '../src/app/api/console/[...path]/route';
import { POST as v1Post,GET as v1Get } from '../src/app/v1/[action]/route';
import { GET as lineGet } from '../src/app/v1/line/status/route';
import { GET as checkoutGet } from '../src/app/api/checkout/[token]/route';
const marker='test-'+randomUUID();const tenantIds:string[]=[];const origin=process.env.APP_URL??'http://localhost:3000';
type Fixture=Awaited<ReturnType<typeof fixture>>;
async function fixture(suffix:string,account='0000000000'){
 const user=await db.user.create({data:{email:marker+suffix+'@example.invalid',name:'Integration fixture',password:passwordHash('fixture-password-2026'),verified:true}});tenantIds.push(user.tenantId);
 await db.subscription.create({data:{tenantId:user.tenantId,planId:'business'}});
 const store=await db.store.create({data:{tenantId:user.tenantId,name:marker+suffix}});
 const bank=await db.bankAccount.create({data:{tenantId:user.tenantId,storeId:store.id,bank:'KBANK',label:'Synthetic fixture',holder:'SYNTHETIC TEST ONLY',encryptedNumber:seal(user.tenantId,account),encryptedPromptPay:seal(user.tenantId,'0000000000'),maskedNumber:'•••• 0000',fingerprint:fingerprint('KBANK',account)}});
 const secret=randomUUID();const key=await db.apiKey.create({data:{tenantId:user.tenantId,storeId:store.id,name:'test-key',secretHash:hash(secret)}});
 const raw=randomUUID(),csrf=randomUUID();await db.session.create({data:{id:hash(raw),tenantId:user.tenantId,userId:user.id,csrf,userAgent:'node integration tests',expiresAt:new Date(Date.now()+3600000)}});
 return {user,store,bank,key,secret,raw,csrf};
}
let a:Fixture,b:Fixture;let platform:Awaited<ReturnType<typeof testDatabase>>;
function req(path:string,payload?:unknown,f?:Fixture,api=false){const headers:Record<string,string>={'Content-Type':'application/json',Origin:origin};if(f){if(api){headers['X-Client-Id']=f.key.id;headers['X-Client-Secret']=f.secret;}else{headers.Cookie='ncore_session='+f.raw;headers['X-CSRF-Token']=f.csrf;}}return new Request(origin+path,{method:payload===undefined?'GET':'POST',headers,body:payload===undefined?undefined:JSON.stringify(payload)});}
function bill(f:Fixture,amount='100.00',idem=randomUUID()){return createPayment(f.user.tenantId,f.store.id,{amount,account_id:f.bank.id,reference:marker+'-'+randomUUID()},idem);}
before(async()=>{assert.ok(process.env.MASTER_KEY,'Run tests using npm test after setup.');platform=await testDatabase();a=await fixture('a');b=await fixture('b');});
after(async()=>{
 // Delete only fixtures owned by this invocation. Never reset the database.
 for(const tenantId of tenantIds){await db.auditLog.deleteMany({where:{tenantId}});await db.loginHistory.deleteMany({where:{tenantId}});await db.supportTicket.deleteMany({where:{tenantId}});await db.notification.deleteMany({where:{tenantId}});await db.user.deleteMany({where:{tenantId}});}
 if(platform){await db.$disconnect();await platform.mf.dispose();}
});
test('money parsing rejects floats beyond two decimals, negatives, NaN and overflow',()=>{assert.equal(satang('123.45'),12345);assert.equal(satang('1'),100);for(const n of ['0','1.001','-1','NaN','Infinity','1e3','99999999','1.2.3'])assert.throws(()=>satang(n));});
test('AES-GCM binds ciphertext to tenant and rejects tampering',()=>{const value=seal(a.user.tenantId,'synthetic-secret');assert.equal(unseal(a.user.tenantId,value),'synthetic-secret');assert.throws(()=>unseal(b.user.tenantId,value));const parts=value.split('.');parts[1]=Buffer.from('changed').toString('base64url');assert.throws(()=>unseal(a.user.tenantId,parts.join('.')));});
test('payment creation idempotency preserves QR and rejects changed request',async()=>{const idem=randomUUID(),input={amount:'101.00',account_id:a.bank.id,reference:marker+'idem'};const p=await createPayment(a.user.tenantId,a.store.id,input,idem);const again=await createPayment(a.user.tenantId,a.store.id,input,idem);assert.equal(again.id,p.id);assert.equal(again.qrPayload,p.qrPayload);assert.ok(p.totalSatang>10100&&p.totalSatang<=10150);await assert.rejects(createPayment(a.user.tenantId,a.store.id,{...input,amount:'102.00'},idem),/IDEMPOTENCY_CONFLICT/);});
test('concurrent payments across tenants sharing one physical account never collide',async()=>{const rows=await Promise.all(Array.from({length:12},(_,i)=>bill(i%2?a:b,'200.00')));assert.equal(new Set(rows.map(p=>p.totalSatang)).size,12);});
test('all 50 amount slots reserved, cancellation keeps lease, 51st rejects',async()=>{for(let i=0;i<50;i++)await bill(a,'300.00');await assert.rejects(bill(b,'300.00'),/AMOUNT_SLOT_UNAVAILABLE/);const p=await db.payment.findFirstOrThrow({where:{tenantId:a.user.tenantId,baseSatang:30000}});await cancelPayment(a.user.tenantId,a.store.id,p.id);await assert.rejects(bill(b,'300.00'),/AMOUNT_SLOT_UNAVAILABLE/);});
test('sandbox matching is atomic; event replay cannot credit twice',async()=>{const p=await bill(a,'400.00');const event={eventId:marker+'event',accountId:a.bank.id,amountSatang:p.totalSatang,occurredAt:new Date()};const events=await Promise.all([sandboxEvent(a.user.tenantId,a.store.id,event),sandboxEvent(a.user.tenantId,a.store.id,event)]);assert.equal(events[0].id,events[1].id);assert.equal(await db.transaction.count({where:{paymentId:p.id}}),1);assert.equal((await db.payment.findUniqueOrThrow({where:{id:p.id}})).status,'PAID');const extra=await sandboxEvent(a.user.tenantId,a.store.id,{...event,eventId:marker+'second-event'});assert.equal(extra.result,'MANUAL_REVIEW');});
test('late, wrong amount, and wrong tenant never approve a bill',async()=>{const p=await bill(a,'500.00');const e={eventId:randomUUID(),accountId:a.bank.id,amountSatang:p.totalSatang+100,occurredAt:new Date()};assert.equal((await sandboxEvent(a.user.tenantId,a.store.id,e)).result,'MANUAL_REVIEW');await assert.rejects(sandboxEvent(b.user.tenantId,a.store.id,e),/SANDBOX_ONLY/);await db.payment.update({where:{id:p.id},data:{expiresAt:new Date(Date.now()-1000)}});assert.equal((await sandboxEvent(a.user.tenantId,a.store.id,{...e,eventId:randomUUID(),amountSatang:p.totalSatang})).result,'MANUAL_REVIEW');await expirePayments();assert.equal((await db.payment.findUniqueOrThrow({where:{id:p.id}})).status,'EXPIRED');});
test('missing auth, cross-tenant status, scopes and revoked keys fail',async()=>{
 const p=await bill(a,'600.00');assert.equal((await v1Get(req('/v1/me'),{params:Promise.resolve({action:'me'})})).status,401);
 assert.equal((await v1Get(req('/v1/payment-status?payment_id='+p.id,undefined,b,true),{params:Promise.resolve({action:'payment-status'})})).status,404);
 await db.apiKey.update({where:{id:b.key.id},data:{scopes:['payments:read']}});
 const body={amount:'1.00',account_id:b.bank.id,reference:randomUUID(),currency:'THB'};
 assert.equal((await v1Post(req('/v1/payment-create',body,b,true),{params:Promise.resolve({action:'payment-create'})})).status,403);
 await db.apiKey.update({where:{id:b.key.id},data:{revoked:true}});assert.equal((await v1Get(req('/v1/me',undefined,b,true),{params:Promise.resolve({action:'me'})})).status,401);
});
test('CSRF, email verification and admin role checks are enforced',async()=>{
 const r=req('/api/console/stores',{name:'blocked'},a);r.headers.delete('X-CSRF-Token');assert.equal((await consolePost(r,{params:Promise.resolve({path:['stores']})})).status,403);
 assert.equal((await consoleGet(req('/api/console/admin',undefined,a),{params:Promise.resolve({path:['admin']})})).status,403);
 await db.user.update({where:{id:a.user.id},data:{verified:false}});assert.equal((await consolePost(req('/api/console/stores',{name:'blocked'},a),{params:Promise.resolve({path:['stores']})})).status,403);await db.user.update({where:{id:a.user.id},data:{verified:true}});
});
test('login produces secure session properties; bad password fails',async()=>{
 const response=await authPost(req('/api/auth/login',{email:a.user.email,password:'fixture-password-2026'}),{params:Promise.resolve({action:'login'})});assert.equal(response.status,200);const cookie=response.headers.get('set-cookie')??'';assert.ok(cookie.includes('HttpOnly'));assert.ok(cookie.includes('SameSite=Lax'));assert.equal((await authPost(req('/api/auth/login',{email:a.user.email,password:'bad-password-2026'}),{params:Promise.resolve({action:'login'})})).status,401);
});
test('TOTP rejects replay even across separate login attempts',async()=>{const t=new OTPAuth.TOTP({issuer:'NCore API',label:a.user.email,secret:new OTPAuth.Secret({size:20})});await db.user.update({where:{id:a.user.id},data:{totpSecret:seal(a.user.tenantId,t.secret.base32),totpEnabled:true,totpLastStep:0}});const x={email:a.user.email,password:'fixture-password-2026',otp:t.generate()};assert.equal((await authPost(req('/api/auth/login',x),{params:Promise.resolve({action:'login'})})).status,200);assert.equal((await authPost(req('/api/auth/login',x),{params:Promise.resolve({action:'login'})})).status,401);await db.user.update({where:{id:a.user.id},data:{totpEnabled:false,totpSecret:null}});});
test('database rejects tenant/account mismatches even without API',async()=>{await assert.rejects(db.bankAccount.create({data:{tenantId:b.user.tenantId,storeId:a.store.id,bank:'KBANK',label:'bad',holder:'bad',encryptedNumber:'bad',encryptedPromptPay:'bad',maskedNumber:'bad',fingerprint:'bad'}}));});
test('production creation and synthetic production event remain disabled',async()=>{await db.store.update({where:{id:b.store.id},data:{environment:'PRODUCTION'}});await assert.rejects(bill(b,'700.00'),/READER_UNAVAILABLE/);await assert.rejects(sandboxEvent(b.user.tenantId,b.store.id,{eventId:randomUUID(),accountId:b.bank.id,amountSatang:10000,occurredAt:new Date()}),/SANDBOX_ONLY/);await db.store.update({where:{id:b.store.id},data:{environment:'SANDBOX'}});});
test('reader adapter fails closed and disallows send/read marking operations',()=>{assert.throws(getReaderAdapter,/authorized/);for(const op of ['sendMessage','deleteMessage','markRead','getAllChats','addFriend','updateProfile'])assert.throws(()=>assertReadOnlyOperation(op),/DENIED/);assert.throws(()=>validateProvider({provider:'test',version:'1',authorizationReference:'',bankScopedTransport:false,verifiedOfficialSenderIds:new Set(),testedRealTransactionReference:''}));});
test('webhook signature matches independent HMAC bytes and rejects stale/tampered input',()=>{const secret='synthetic-unit-secret',timestamp=String(Math.floor(Date.now()/1000)),id='delivery-1',payload='{"event":"payment.paid","environment":"SANDBOX"}';const expected=createHmac('sha256',secret).update(timestamp+'.'+id+'.'+payload).digest('hex');assert.equal(signWebhook(secret,timestamp,id,payload),expected);assert.ok(verifyWebhook(secret,timestamp,id,payload,expected));assert.ok(!verifyWebhook(secret,timestamp,id,payload+' ',expected));assert.ok(!verifyWebhook(secret,'1',id,payload,expected));});
test('SSRF guard rejects loopback, private, link-local, mapped IPv6 and redirects by policy',async()=>{for(const ip of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.1.1','169.254.169.254','::1','fc00::1','::ffff:127.0.0.1'])assert.equal(publicAddress(ip),false,ip);assert.equal(publicAddress('8.8.8.8'),true);for(const url of ['http://example.com','https://127.0.0.1/test','https://[::1]/test','https://user:pass@example.com','https://example.com:8443'])await assert.rejects(validateWebhook(url));});
test('webhook outbox persists, retries with backoff, then dead-letters; no external send',async()=>{
 await db.store.update({where:{id:a.store.id},data:{webhookUrl:'https://127.0.0.1/not-sent',webhookSecret:seal(a.user.tenantId,'synthetic-secret')}});
 const p=await bill(a,'800.00');const d=await db.webhookDelivery.findFirstOrThrow({where:{tenantId:a.user.tenantId,status:'PENDING'}});
 const {PrismaClient}=await import('@prisma/client');const second=new PrismaClient({adapter:new PrismaD1(d1())});assert.ok(await second.webhookDelivery.findUnique({where:{id:d.id}}));await second.$disconnect();
 for(let i=0;i<8;i++){await db.webhookDelivery.update({where:{id:d.id},data:{nextAt:new Date(0)}});await processWebhook(async()=>500);}
 const dead=await db.webhookDelivery.findUniqueOrThrow({where:{id:d.id}});assert.equal(dead.status,'DEAD');assert.equal(dead.attempts,8);assert.ok(dead.nextAt>new Date());
 await db.webhookDelivery.update({where:{id:d.id},data:{status:'PENDING',attempts:0,nextAt:new Date(0)}});await processWebhook(async()=>204);assert.equal((await db.webhookDelivery.findUniqueOrThrow({where:{id:d.id}})).status,'DELIVERED');
 assert.equal(p.status,'PENDING');
});
test('quota prevents the next payment, including concurrent contenders',async()=>{const f=await fixture('quota','0000000001');await db.subscription.update({where:{tenantId:f.user.tenantId},data:{planId:'free'}});for(let i=0;i<49;i++)await bill(f,String(1000+i));const results=await Promise.allSettled([bill(f,'1100'),bill(f,'1101')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(await db.payment.count({where:{tenantId:f.user.tenantId}}),50);});
test('hosted checkout uses unguessable capability, hides credentials and reports QR expiration',async()=>{const p=await bill(a,'900.00');const response=await checkoutGet(req('/api/checkout/'+p.checkoutToken),{params:Promise.resolve({token:p.checkoutToken})});const text=await response.text();assert.equal(response.status,200);assert.ok(!text.includes('encrypted'));assert.ok(!text.includes(a.secret));assert.ok(!text.includes('qrPayload'));await db.payment.update({where:{id:p.id},data:{expiresAt:new Date(0)}});const expired=await checkoutGet(req('/api/checkout/'+p.checkoutToken+'?format=qr'),{params:Promise.resolve({token:p.checkoutToken})});assert.equal(expired.status,409);});
test('documented nested LINE status endpoint authenticates and returns real unavailable state',async()=>{const r=await lineGet(req('/v1/line/status',undefined,a,true));assert.equal(r.status,200);const x=await r.json();assert.equal(x.status,'UNAVAILABLE');assert.equal(x.productionEnabled,false);});
test('D1 batch rolls back an earlier write when a later guard fails',async()=>{const id=randomUUID();await assert.rejects(atomic([{sql:'INSERT INTO Notification(id,tenantId,message) VALUES(?,?,?)',params:[id,a.user.tenantId,'rollback fixture']},{sql:'INSERT INTO Subscription(tenantId,planId) VALUES(?,?)',params:[randomUUID(),'missing-plan']} ]));assert.equal(await db.notification.count({where:{id}}),0);});
