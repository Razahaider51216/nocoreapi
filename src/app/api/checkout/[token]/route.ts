import QRCode from 'qrcode';
import { db } from '@/lib/db';
import { json,error } from '@/lib/http';
import { fail,rate } from '@/lib/security';
import { money,ensureQr } from '@/lib/payments';
export async function GET(req:Request,{params}:{params:Promise<{token:string}>}){try{
 const {token}=await params;if(!/^[a-f0-9]{64}$/.test(token))fail('NOT_FOUND',404);await rate('checkout:'+token,180);
 let p=await db.payment.findUnique({where:{checkoutToken:token}});if(!p)fail('NOT_FOUND',404);if(!p.qrPayload)p=(await ensureQr(p.id))!;
 const status=p.status==='PENDING'&&p.expiresAt<=new Date()?'EXPIRED':p.status;
 if(new URL(req.url).searchParams.get('format')==='qr'){
  if(status!=='PENDING')fail('PAYMENT_NOT_PENDING',409);
  const svg=await QRCode.toString(p.qrPayload,{type:'svg',margin:2,width:320});return new Response(svg,{headers:{'Content-Type':'image/svg+xml','Cache-Control':'no-store','Content-Disposition':'inline; filename="ncore-promptpay.svg"'}});
 }
 const [store,account]=await Promise.all([db.store.findUnique({where:{id:p.storeId}}),db.bankAccount.findUnique({where:{id:p.accountId}})]);
 return json({reference:p.reference,total_amount:money(p.totalSatang),status,environment:p.environment,expires_at:p.expiresAt,store:store?.name,primaryColor:store?.primaryColor,website:store?.website,holder:account?.holder,bank:account?.bank,maskedNumber:account?.maskedNumber});
}catch(e){return error(e);}}
