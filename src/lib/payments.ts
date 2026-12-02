import generatePayload from 'promptpay-qr';
import { randomUUID } from 'node:crypto';
import { db,d1,sqlDate } from './db';
import { fail,hash,token,unseal } from './security';
export const BANKS=[{code:'KBANK',name:'KBank',color:'#138F2D'},{code:'SCB',name:'SCB',color:'#4e2a84'},{code:'KTB',name:'Krungthai',color:'#00a5e3'},{code:'GSB',name:'GSB',color:'#eb198d'},{code:'LINEBK',name:'LINE BK',color:'#00b900'},{code:'BAY',name:'Krungsri',color:'#c9a600'},{code:'KKP',name:'KKP',color:'#63578b'},{code:'BAAC',name:'BAAC',color:'#258343'}];
export const READER={status:'UNAVAILABLE',productionEnabled:false,reason:'No authorized bank-scoped LINE secondary-device provider has been supplied and validated.'};
export function satang(amount:unknown):number{const s=String(amount);if(!/^\d{1,7}(\.\d{1,2})?$/.test(s))fail('INVALID_AMOUNT');const [a,b='']=s.split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));if(!Number.isSafeInteger(n)||n<100||n>100000000)fail('INVALID_AMOUNT');return n;}
export const money=(n:number)=>(n/100).toFixed(2);
function databaseFailure(e:unknown):never{const text=e instanceof Error?e.message:String(e);for(const code of ['QUOTA_EXCEEDED','STORE_QUOTA_EXCEEDED','READER_UNAVAILABLE','ACCOUNT_NOT_FOUND','PAYMENT_NOT_PENDING','AMOUNT_SLOT_UNAVAILABLE'])if(text.includes(code))fail(code,code.includes('QUOTA')?429:409);throw e;}
export async function createPayment(tenantId:string,storeId:string,input:{amount:unknown;account_id:string;reference:string},idem:string){
 if(!idem||idem.length>128)fail('IDEMPOTENCY_KEY_REQUIRED');const base=satang(input.amount);const requestHash=hash(JSON.stringify({base,account:input.account_id,reference:input.reference}));
 async function replay(){const p=await db.payment.findUnique({where:{storeId_idempotencyKey:{storeId,idempotencyKey:idem}}});if(p){if(p.tenantId!==tenantId)fail('NOT_FOUND',404);if(p.requestHash!==requestHash)fail('IDEMPOTENCY_CONFLICT',409);}return p;}
 const previous=await replay();if(previous)return previous;
 const store=await db.store.findFirst({where:{id:storeId,tenantId,active:true}});if(!store)fail('STORE_NOT_FOUND',404);if(store.environment!=='SANDBOX')fail('READER_UNAVAILABLE',503);
 const account=await db.bankAccount.findFirst({where:{id:input.account_id,tenantId,storeId,active:true}});if(!account)fail('ACCOUNT_NOT_FOUND',404);if(base<account.minSatang||base+50>account.maxSatang)fail('INVALID_AMOUNT');
 const id=randomUUID(),now=new Date(),expires=new Date(now.getTime()+300000),checkout=token();
 // Single SQLite statement: slot selection, quota/tenant guards, reservation,
 // and created-event outbox triggers commit atomically, even across isolates.
 try{
  await d1().prepare(`WITH RECURSIVE slots(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM slots WHERE n<50)
   INSERT INTO Payment(id,tenantId,storeId,accountId,fingerprint,reference,baseSatang,totalSatang,currency,environment,status,checkoutToken,qrPayload,idempotencyKey,requestHash,expiresAt,createdAt)
   SELECT ?,?,?,?,?,?,?,?+n,'THB','SANDBOX','PENDING',?,'',?,?,?,?
   FROM slots WHERE NOT EXISTS(SELECT 1 FROM AmountLease WHERE fingerprint=? AND totalSatang=?+n AND availableAt>?) ORDER BY random() LIMIT 1`)
   .bind(id,tenantId,storeId,account.id,account.fingerprint,input.reference,base,base,checkout,idem,requestHash,sqlDate(expires),sqlDate(now),account.fingerprint,base,sqlDate(now)).run();
 }catch(e){const existing=await replay();if(existing)return existing;if(await db.payment.findUnique({where:{storeId_reference:{storeId,reference:input.reference}}}))fail('DUPLICATE_PAYMENT',409);databaseFailure(e);}
 let p=await db.payment.findUnique({where:{id}});if(!p)fail('AMOUNT_SLOT_UNAVAILABLE',409);
 // QR is recoverable presentation data; a crash never fabricates a paid status.
 p=await db.payment.update({where:{id},data:{qrPayload:generatePayload(unseal(tenantId,account.encryptedPromptPay),{amount:p.totalSatang/100})}});return p;
}
export async function ensureQr(id:string){const p=await db.payment.findUnique({where:{id}});if(!p||p.qrPayload)return p;const a=await db.bankAccount.findFirst({where:{id:p.accountId,tenantId:p.tenantId,storeId:p.storeId}});if(!a)fail('ACCOUNT_NOT_FOUND',404);return db.payment.update({where:{id:p.id},data:{qrPayload:generatePayload(unseal(p.tenantId,a.encryptedPromptPay),{amount:p.totalSatang/100})}});}
export async function cancelPayment(tenantId:string,storeId:string,id:string){
 const p=await db.payment.findFirst({where:{id,tenantId,storeId}});if(!p)fail('PAYMENT_NOT_FOUND',404);if(p.status!=='PENDING')fail('PAYMENT_NOT_PENDING',409);if(p.expiresAt<=new Date())fail('PAYMENT_EXPIRED',409);
 const n=await db.payment.updateMany({where:{id,tenantId,storeId,status:'PENDING',expiresAt:{gt:new Date()}},data:{status:'CANCELLED'}});if(!n.count)fail('PAYMENT_NOT_PENDING',409);return db.payment.findUniqueOrThrow({where:{id}});
}
export async function sandboxEvent(tenantId:string,storeId:string,input:{eventId:string;accountId:string;amountSatang:number;occurredAt:Date}){
 const store=await db.store.findFirst({where:{id:storeId,tenantId,environment:'SANDBOX',active:true}});if(!store)fail('SANDBOX_ONLY',403);
 const a=await db.bankAccount.findFirst({where:{id:input.accountId,tenantId,storeId,active:true}});if(!a)fail('ACCOUNT_NOT_FOUND',404);if(input.occurredAt>new Date(Date.now()+30000))fail('INVALID_EVENT_TIME');
 const old=await db.bankEvent.findUnique({where:{storeId_eventId:{storeId,eventId:input.eventId}}});if(old)return old;
 const id=randomUUID(),now=sqlDate(new Date()),occurred=sqlDate(input.occurredAt);
 try{
  await d1().prepare(`WITH matches AS (SELECT id FROM Payment WHERE tenantId=? AND storeId=? AND accountId=? AND fingerprint=? AND totalSatang=? AND environment='SANDBOX' AND status='PENDING' AND createdAt<=? AND expiresAt>=? AND expiresAt>?)
   INSERT INTO BankEvent(id,tenantId,storeId,eventId,environment,source,amountSatang,fingerprint,occurredAt,result,paymentId,createdAt)
   SELECT ?,?,?,?,'SANDBOX','SYNTHETIC_SANDBOX',?,?,?,CASE WHEN (SELECT COUNT(*) FROM matches)=1 THEN 'MATCHED' ELSE 'MANUAL_REVIEW' END,CASE WHEN (SELECT COUNT(*) FROM matches)=1 THEN (SELECT id FROM matches) ELSE NULL END,?`)
   .bind(tenantId,storeId,a.id,a.fingerprint,input.amountSatang,occurred,occurred,now,id,tenantId,storeId,input.eventId,input.amountSatang,a.fingerprint,occurred,now).run();
 }catch(e){const replay=await db.bankEvent.findUnique({where:{storeId_eventId:{storeId,eventId:input.eventId}}});if(replay)return replay;databaseFailure(e);}
 return db.bankEvent.findUniqueOrThrow({where:{id}});
}
export async function expirePayments(){await db.payment.updateMany({where:{status:'PENDING',expiresAt:{lte:new Date()}},data:{status:'EXPIRED'}});}
export function publicPayment(p:{id:string;reference:string;baseSatang:number;totalSatang:number;status:string;environment:string;expiresAt:Date;checkoutToken:string},baseUrl:string){return {payment_id:p.id,reference:p.reference,amount:money(p.baseSatang),total_amount:money(p.totalSatang),currency:'THB',status:p.status==='PENDING'&&p.expiresAt<=new Date()?'EXPIRED':p.status,environment:p.environment,expires_at:p.expiresAt,checkout_url:`${baseUrl}/checkout/${p.checkoutToken}`,qr_url:`${baseUrl}/api/checkout/${p.checkoutToken}?format=qr`};}
