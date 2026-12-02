import { z } from 'zod';
import { db,stringList } from '@/lib/db';
import { body,error,json } from '@/lib/http';
import { appUrl,equal,fail,hash,rate } from '@/lib/security';
import { BANKS,READER,cancelPayment,createPayment,publicPayment } from '@/lib/payments';
async function authenticate(req:Request,write=false){
 const id=req.headers.get('x-client-id')??'',secret=req.headers.get('x-client-secret')??'';
 if(!/^[a-f0-9-]{36}$/.test(id)||!secret||secret.length>200)fail('INVALID_API_KEY',401);
 const key=await db.apiKey.findUnique({where:{id}});
 if(!key||key.revoked||!equal(hash(secret),key.secretHash))fail('INVALID_API_KEY',401);
 const owner=await db.user.findUnique({where:{tenantId:key.tenantId}});if(!owner?.verified||owner.suspended)fail('INVALID_API_KEY',401);
 const store=await db.store.findFirst({where:{id:key.storeId,tenantId:key.tenantId,active:true}});if(!store)fail('INVALID_API_KEY',401);
 if(!stringList(key.scopes).includes(write?'payments:write':'payments:read'))fail('INSUFFICIENT_SCOPE',403);
 const ips=stringList(key.allowedIps);if(ips.length){const ip=req.headers.get('cf-connecting-ip')??(process.env.TRUST_PROXY==='1'?req.headers.get('x-real-ip'):null);if(!ip||!ips.includes(ip))fail('IP_NOT_ALLOWED',403);}
 await rate('api:'+key.id,60);await db.apiKey.update({where:{id},data:{lastUsedAt:new Date()}});return {key,store};
}
export async function GET(req:Request,{params}:{params:Promise<{action:string}>}){try{
 const {key,store}=await authenticate(req);const {action}=await params;const url=new URL(req.url);
 const scope={tenantId:key.tenantId,storeId:store.id};
 if(action==='me')return json({client_id:key.id,store_id:store.id,name:store.name,environment:store.environment,scopes:key.scopes});
 if(action==='balance')return json({custody:false,balance:null,currency:'THB',message:'NCore does not hold funds or retrieve bank balances.'});
 if(action==='banks')return json(BANKS);
 if(action==='line'||action==='line-status')return json(READER);
 if(action==='accounts')return json(await db.bankAccount.findMany({where:scope,select:{id:true,label:true,bank:true,holder:true,maskedNumber:true,active:true}}));
 if(action==='payment-status'){
  const id=url.searchParams.get('payment_id');if(!id)fail('PAYMENT_ID_REQUIRED');const p=await db.payment.findFirst({where:{...scope,id}});if(!p)fail('PAYMENT_NOT_FOUND',404);return json(publicPayment(p,appUrl()));
 }
 if(action==='payment-history'){
  const offset=z.coerce.number().int().min(0).max(100000).parse(url.searchParams.get('offset')??0);
  const rows=await db.payment.findMany({where:scope,orderBy:{createdAt:'desc'},take:50,skip:offset});return json({data:rows.map(p=>publicPayment(p,appUrl())),next_offset:rows.length===50?offset+50:null});
 }
 if(action==='transactions'){
  const rows=await db.transaction.findMany({where:{tenantId:key.tenantId,paymentId:{in:(await db.payment.findMany({where:scope,select:{id:true}})).map(p=>p.id)}},take:50,orderBy:{createdAt:'desc'}});return json(rows);
 }
 if(action==='usage'){
  const start=new Date();start.setUTCDate(1);start.setUTCHours(0,0,0,0);const sub=await db.subscription.findUnique({where:{tenantId:key.tenantId}});const plan=await db.plan.findUnique({where:{id:sub?.expiresAt&&sub.expiresAt<new Date()?'free':sub?.planId??'free'}});
  return json({payments:await db.payment.count({where:{tenantId:key.tenantId,createdAt:{gte:start}}}),quota:plan?.quota??0,period_start:start});
 }
 fail('NOT_FOUND',404);
}catch(e){return error(e);}}
export async function POST(req:Request,{params}:{params:Promise<{action:string}>}){try{
 const {key,store}=await authenticate(req,true);const {action}=await params;const b=await body(req);
 if(action==='payment-create'){
  const x=z.object({amount:z.union([z.string(),z.number()]),currency:z.literal('THB'),reference:z.string().min(1).max(100),account_id:z.string().uuid()}).parse(b);
  return json(publicPayment(await createPayment(key.tenantId,store.id,x,req.headers.get('idempotency-key')??''),appUrl()),201);
 }
 if(action==='payment-cancel')return json(publicPayment(await cancelPayment(key.tenantId,store.id,z.string().uuid().parse(b.payment_id)),appUrl()));
 fail('NOT_FOUND',404);
}catch(e){return error(e);}}
