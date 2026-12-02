import nodemailer from 'nodemailer';
import { db,d1,sqlDate,runtimeEnv } from './db';
import { unseal } from './security';
import { expirePayments } from './payments';
import { processWebhook } from './webhooks';
export async function processMail(){
 const now=sqlDate(new Date()),stale=sqlDate(new Date(Date.now()-120000));
 const claim=await d1().prepare(`UPDATE Mail SET lockedAt=? WHERE id=(SELECT id FROM Mail WHERE sent=0 AND attempts<8 AND nextAt<=? AND (lockedAt IS NULL OR lockedAt<?) ORDER BY createdAt LIMIT 1) RETURNING id`).bind(now,now,stale).all<{id:string}>();
 if(!claim.results.length)return false;const m=await db.mail.findUniqueOrThrow({where:{id:claim.results[0].id}});
 try{
  const mail=JSON.parse(unseal('mail',m.encryptedPayload));const smtp=runtimeEnv('SMTP_URL');
  if(smtp){const transport=nodemailer.createTransport(smtp);try{await transport.sendMail({...mail,from:runtimeEnv('MAIL_FROM')});}finally{transport.close();}}
  else if(process.env.NODE_ENV!=='production'){const fs=await import('node:fs/promises');await fs.mkdir('.local/mail',{recursive:true});await fs.writeFile(`.local/mail/${m.id}.json`,JSON.stringify(mail,null,2),{mode:0o600});}
  else throw Error('SMTP_REQUIRED');
  await db.mail.update({where:{id:m.id},data:{sent:true,encryptedPayload:'',lockedAt:null}});
 }catch{await db.mail.update({where:{id:m.id},data:{attempts:{increment:1},nextAt:new Date(Date.now()+60000*2**m.attempts),lockedAt:null}});}
 return true;
}
export async function maintenance(){
 await expirePayments();for(let i=0;i<10;i++)if(!await processWebhook())break;for(let i=0;i<5;i++)if(!await processMail())break;
 await db.rateBucket.deleteMany({where:{expiresAt:{lt:new Date(Date.now()-3600000)}}});await db.session.deleteMany({where:{expiresAt:{lt:new Date()}}});await db.authToken.deleteMany({where:{expiresAt:{lt:new Date()}}});
}
