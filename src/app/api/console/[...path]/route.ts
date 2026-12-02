import { z } from 'zod';
import { db,atomic,stringList } from '@/lib/db';
import { randomUUID } from 'node:crypto';
import { verified,session } from '@/lib/auth';
import { body,error,json } from '@/lib/http';
import { audit,fail,fingerprint,hash,token,seal,appUrl,rate } from '@/lib/security';
import { BANKS,READER,createPayment,cancelPayment,sandboxEvent,publicPayment,satang } from '@/lib/payments';
import { validateWebhook } from '@/lib/webhooks';
const paymentInput=z.object({storeId:z.string().uuid(),account_id:z.string().uuid(),reference:z.string().trim().min(1).max(100),amount:z.union([z.string(),z.number()]),currency:z.literal('THB').default('THB')});
const storeInput=z.object({name:z.string().trim().min(2).max(80),website:z.union([z.url(),z.literal('')]).default(''),description:z.string().max(400).default(''),contactEmail:z.union([z.email(),z.literal('')]).default(''),primaryColor:z.string().regex(/^#[a-f0-9]{6}$/i).default('#6366F1')});
export async function GET(req:Request,{params}:{params:Promise<{path:string[]}>}){try{
 const {user,s}=await session(req);const tenantId=user.tenantId;const path=(await params).path.join('/');
 if(path==='bootstrap'){
  const [stores,accounts,payments,keys,deliveries,sub,plans,sessions,history,logs,tickets,events,notifications]=await Promise.all([
   db.store.findMany({where:{tenantId},orderBy:{createdAt:'desc'},select:{id:true,name:true,website:true,description:true,contactEmail:true,environment:true,active:true,webhookUrl:true,primaryColor:true}}),
   db.bankAccount.findMany({where:{tenantId},select:{id:true,storeId:true,bank:true,label:true,holder:true,maskedNumber:true,active:true,minSatang:true,maxSatang:true}}),
   db.payment.findMany({where:{tenantId},orderBy:{createdAt:'desc'},take:200}),
   db.apiKey.findMany({where:{tenantId},select:{id:true,storeId:true,name:true,scopes:true,allowedIps:true,revoked:true,lastUsedAt:true,createdAt:true}}),
   db.webhookDelivery.findMany({where:{tenantId},orderBy:{createdAt:'desc'},take:50}),
   db.subscription.findUnique({where:{tenantId}}),db.plan.findMany({orderBy:{priceSatang:'asc'}}),
   db.session.findMany({where:{userId:user.id},select:{id:true,userAgent:true,createdAt:true,expiresAt:true}}),
   db.loginHistory.findMany({where:{tenantId},orderBy:{createdAt:'desc'},take:20}),
   db.auditLog.findMany({where:{tenantId},orderBy:{createdAt:'desc'},take:40}),
   db.supportTicket.findMany({where:{tenantId},orderBy:{createdAt:'desc'},take:30}),
   db.bankEvent.findMany({where:{tenantId},orderBy:{createdAt:'desc'},take:50}),
   db.notification.findMany({where:{tenantId},orderBy:{createdAt:'desc'},take:20})]);
  const month=new Date();month.setUTCDate(1);month.setUTCHours(0,0,0,0);
  const usage=await db.payment.count({where:{tenantId,createdAt:{gte:month}}});
  const summary=await db.payment.groupBy({by:['status'],where:{tenantId},_count:true,_sum:{totalSatang:true}});
  return json({stores,accounts,payments:payments.map(p=>({...publicPayment(p,appUrl()),storeId:p.storeId,accountId:p.accountId,createdAt:p.createdAt,paidAt:p.paidAt,totalSatang:p.totalSatang})),keys,deliveries,sub,plans,sessions,history,logs,tickets,events,notifications,usage,summary,reader:READER,banks:BANKS,csrf:s.csrf,currentSession:s.id});
 }
 if(path==='admin'){
  if(!['SUPER_ADMIN','ADMIN','SUPPORT'].includes(user.role))fail('FORBIDDEN',403);
  const [users,stores,deliveries,events,tickets,logs,settings]=await Promise.all([
   db.user.findMany({select:{id:true,tenantId:true,email:true,name:true,role:true,verified:true,suspended:true,createdAt:true},take:100,orderBy:{createdAt:'desc'}}),
   db.store.findMany({select:{id:true,tenantId:true,name:true,environment:true,active:true},take:100}),
   db.webhookDelivery.findMany({take:100,orderBy:{createdAt:'desc'}}),db.bankEvent.findMany({take:100,orderBy:{createdAt:'desc'}}),db.supportTicket.findMany({take:100,orderBy:{createdAt:'desc'}}),db.auditLog.findMany({take:100,orderBy:{createdAt:'desc'}}),db.setting.findMany()]);
  return json({users,stores,deliveries,events,tickets,logs,settings,reader:READER});
 }
 fail('NOT_FOUND',404);
}catch(e){return error(e);}}
export async function POST(req:Request,{params}:{params:Promise<{path:string[]}>}){try{
 const {user}=await verified(req,true);const tenantId=user.tenantId;const path=(await params).path.join('/');const b=await body(req);await rate('console:'+user.id,120);
 if(path==='stores'){
  const x=storeInput.parse(b);
  const store=await db.store.create({data:{...x,tenantId}});
  await audit(tenantId,user.id,'store.create',store.id);return json({id:store.id},201);
 }
 if(path==='stores/update'){
  const x=storeInput.partial().extend({id:z.string().uuid(),active:z.boolean().optional()}).strict().parse(b);const {id,...data}=x;
  const result=await db.store.updateMany({where:{id,tenantId},data});if(!result.count)fail('STORE_NOT_FOUND',404);await audit(tenantId,user.id,'store.update',id);return json({success:true});
 }
 if(path==='accounts'){
  const x=z.object({storeId:z.string().uuid(),bank:z.enum(['KBANK','SCB','KTB','GSB','LINEBK','BAY','KKP','BAAC']),label:z.string().min(1).max(80),holder:z.string().min(2).max(150),number:z.string().regex(/^\d{10,15}$/),promptpay:z.string().regex(/^(0\d{9}|\d{13})$/),minSatang:z.number().int().min(100).default(100),maxSatang:z.number().int().max(100000000).default(10000000)}).parse(b);
  if(x.minSatang>x.maxSatang)fail('INVALID_LIMITS');if(!await db.store.findFirst({where:{id:x.storeId,tenantId}}))fail('STORE_NOT_FOUND',404);
  const a=await db.bankAccount.create({data:{tenantId,storeId:x.storeId,bank:x.bank,label:x.label,holder:x.holder,encryptedNumber:seal(tenantId,x.number),encryptedPromptPay:seal(tenantId,x.promptpay),maskedNumber:'•••• '+x.number.slice(-4),fingerprint:fingerprint(x.bank,x.number),minSatang:x.minSatang,maxSatang:x.maxSatang}});
  await audit(tenantId,user.id,'account.create',a.id);return json({id:a.id},201);
 }
 if(path==='accounts/update'){const x=z.object({id:z.string().uuid(),active:z.boolean(),label:z.string().min(1).max(80).optional()}).parse(b);const {id,...data}=x;const n=await db.bankAccount.updateMany({where:{id,tenantId},data});if(!n.count)fail('ACCOUNT_NOT_FOUND',404);await audit(tenantId,user.id,'account.update',id);return json({success:true});}
 if(path==='keys'){
  const x=z.object({storeId:z.string().uuid(),name:z.string().min(1).max(80),scopes:z.array(z.enum(['payments:read','payments:write'])).min(1).default(['payments:read','payments:write']),allowedIps:z.array(z.union([z.ipv4(),z.ipv6()])).max(30).default([])}).parse(b);
  if(!await db.store.findFirst({where:{id:x.storeId,tenantId,active:true}}))fail('STORE_NOT_FOUND',404);
  const secret=token();const key=await db.apiKey.create({data:{tenantId,...x,secretHash:hash(secret)}});await audit(tenantId,user.id,'key.create',key.id);return json({client_id:key.id,client_secret:secret},201);
 }
 if(path==='keys/revoke'||path==='keys/rotate'){
  const id=z.string().uuid().parse(b.id);const key=await db.apiKey.findFirst({where:{id,tenantId,revoked:false}});if(!key)fail('KEY_NOT_FOUND',404);
  if(path==='keys/revoke'){await db.apiKey.update({where:{id},data:{revoked:true}});await audit(tenantId,user.id,'key.revoke',id);return json({success:true});}
  const secret=token(),newId=randomUUID();const rotated=await atomic([{sql:'UPDATE ApiKey SET revoked=1 WHERE id=? AND tenantId=? AND revoked=0',params:[id,tenantId]},{sql:'INSERT INTO ApiKey(id,tenantId,storeId,name,secretHash,scopes,allowedIps) SELECT ?,?,?,?,?,?,? WHERE changes()=1',params:[newId,tenantId,key.storeId,key.name,hash(secret),JSON.stringify(stringList(key.scopes)),JSON.stringify(stringList(key.allowedIps))]}]);if(rotated[1].meta.changes!==1)fail('KEY_NOT_FOUND',404);await audit(tenantId,user.id,'key.rotate',id);return json({client_id:newId,client_secret:secret});
 }
 if(path==='payments'){const x=paymentInput.parse(b);const p=await createPayment(tenantId,x.storeId,x,req.headers.get('idempotency-key')??'');return json(publicPayment(p,appUrl()),201);}
 if(path==='payments/cancel'){const x=z.object({id:z.string().uuid(),storeId:z.string().uuid()}).parse(b);return json(publicPayment(await cancelPayment(tenantId,x.storeId,x.id),appUrl()));}
 if(path==='sandbox/events'){
  const x=z.object({storeId:z.string().uuid(),accountId:z.string().uuid(),eventId:z.string().min(1).max(128),amount:z.union([z.string(),z.number()]),occurredAt:z.iso.datetime().optional()}).parse(b);
  const event=await sandboxEvent(tenantId,x.storeId,{...x,amountSatang:satang(x.amount),occurredAt:x.occurredAt?new Date(x.occurredAt):new Date()});await audit(tenantId,user.id,'sandbox.synthetic_event',event.id);return json(event);
 }
 if(path==='webhook'){
  const x=z.object({storeId:z.string().uuid(),url:z.string().max(2048)}).parse(b);if(!await db.store.findFirst({where:{id:x.storeId,tenantId}}))fail('STORE_NOT_FOUND',404);
  await validateWebhook(x.url);const secret=token();await db.store.update({where:{id:x.storeId},data:{webhookUrl:x.url,webhookSecret:seal(tenantId,secret)}});await audit(tenantId,user.id,'webhook.configure',x.storeId);return json({webhook_secret:secret});
 }
 if(path==='webhook/test'){
  const id=z.string().uuid().parse(b.storeId);if(!await db.store.findFirst({where:{id,tenantId,webhookUrl:{not:null}}}))fail('WEBHOOK_NOT_CONFIGURED');
  await db.webhookDelivery.create({data:{tenantId,storeId:id,event:'webhook.test',payload:JSON.stringify({event:'webhook.test',environment:'SANDBOX',synthetic:true})}});return json({success:true});
 }
 if(path==='webhook/resend'){
  const id=z.string().uuid().parse(b.id);const n=await db.webhookDelivery.updateMany({where:{id,tenantId,status:{in:['DEAD','DELIVERED']}},data:{status:'PENDING',attempts:0,nextAt:new Date()}});if(!n.count)fail('DELIVERY_NOT_RETRYABLE');await audit(tenantId,user.id,'webhook.resend',id);return json({success:true});
 }
 if(path==='support'){const x=z.object({subject:z.string().min(3).max(120),message:z.string().min(10).max(4000)}).parse(b);await db.supportTicket.create({data:{tenantId,...x}});return json({success:true},201);}
 if(path==='subscription/request'){const id=z.string().parse(b.planId);const p=await db.plan.findUnique({where:{id}});if(!p)fail('PLAN_NOT_FOUND',404);await db.supportTicket.create({data:{tenantId,subject:'เปลี่ยนแพ็กเกจ: '+p.name,message:'คำขอเปลี่ยนแพ็กเกจ ต้องให้ผู้ดูแลตรวจสอบการเรียกเก็บเงินก่อนเปิดใช้ ไม่มีการหักเงินอัตโนมัติ'}});return json({message:'ส่งคำขอให้ผู้ดูแลแล้ว ยังไม่มีการเรียกเก็บเงินหรือเปลี่ยนแพ็กเกจ'});}
 if(path.startsWith('admin/')){
  if(!['SUPER_ADMIN','ADMIN'].includes(user.role))fail('FORBIDDEN',403);
  if(path==='admin/user'){
   if(user.role!=='SUPER_ADMIN')fail('FORBIDDEN',403);const x=z.object({id:z.string().uuid(),suspended:z.boolean()}).parse(b);if(x.id===user.id)fail('CANNOT_SUSPEND_SELF');
   await atomic([{sql:'UPDATE User SET suspended=? WHERE id=?',params:[x.suspended?1:0,x.id]},{sql:'DELETE FROM Session WHERE userId=?',params:[x.id]}]);await audit(tenantId,user.id,'admin.user.suspend',x.id,String(x.suspended));return json({success:true});
  }
  if(path==='admin/plan'){
   const x=z.object({id:z.string(),priceSatang:z.number().int().min(0).max(10000000),quota:z.number().int().min(1).max(10000000),stores:z.number().int().min(1).max(1000)}).parse(b);await db.plan.update({where:{id:x.id},data:x});await audit(tenantId,user.id,'admin.plan.update',x.id);return json({success:true});
  }
  if(path==='admin/subscription'){
   if(user.role!=='SUPER_ADMIN')fail('FORBIDDEN',403);const x=z.object({tenantId:z.string().uuid(),planId:z.string(),expiresAt:z.iso.datetime(),reason:z.string().min(10).max(500)}).parse(b);
   if(!await db.plan.findUnique({where:{id:x.planId}}))fail('PLAN_NOT_FOUND',404);await db.subscription.update({where:{tenantId:x.tenantId},data:{planId:x.planId,expiresAt:new Date(x.expiresAt)}});await audit(tenantId,user.id,'admin.subscription.update',x.tenantId,x.reason);return json({success:true});
  }
  if(path==='admin/ticket'){const x=z.object({id:z.string().uuid(),status:z.enum(['OPEN','IN_PROGRESS','CLOSED'])}).parse(b);await db.supportTicket.update({where:{id:x.id},data:{status:x.status}});await audit(tenantId,user.id,'admin.ticket.update',x.id);return json({success:true});}
 }
 fail('NOT_FOUND',404);
}catch(e){return error(e);}}
