import type { User } from '@prisma/client';
import * as OTPAuth from 'otpauth';
import { db,atomic,sqlDate } from './db';
import { randomUUID } from 'node:crypto';
import { appUrl, fail, hash, token, equal, unseal } from './security';
export const cookieName='ncore_session';
export function cookie(req: Request,name: string) { return (req.headers.get('cookie')??'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1); }
export function origin(req: Request) { if(req.headers.get('origin')!==new URL(appUrl()).origin) fail('INVALID_ORIGIN',403); }
export function cookieHeader(value: string,maxAge=604800) { return `${cookieName}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${process.env.NODE_ENV==='production'?'; Secure':''}`; }
export async function session(req: Request,mutate=false) {
 const raw=cookie(req,cookieName); if(!raw) fail('UNAUTHORIZED',401);
 const s=await db.session.findUnique({where:{id:hash(raw)}});
 if(!s || s.expiresAt<new Date()) fail('UNAUTHORIZED',401);
 const user=await db.user.findUnique({where:{id:s.userId}});
 if(!user || user.suspended || user.tenantId!==s.tenantId) fail('UNAUTHORIZED',401);
 if(mutate) { origin(req); if(!equal(req.headers.get('x-csrf-token')??'',s.csrf)) fail('INVALID_CSRF',403); }
 return {user,s};
}
export async function newSession(user: User,req: Request) {
 const raw=token(); const csrf=token();
 await db.session.create({data:{id:hash(raw),tenantId:user.tenantId,userId:user.id,csrf,userAgent:(req.headers.get('user-agent')??'').slice(0,200),expiresAt:new Date(Date.now()+7*86400000)}});
 return {raw,csrf};
}
export async function verified(req: Request,mutate=false) { const a=await session(req,mutate); if(!a.user.verified) fail('EMAIL_NOT_VERIFIED',403); return a; }
export function publicUser(user: User) {return {id:user.id,name:user.name,email:user.email,role:user.role,verified:user.verified,totpEnabled:user.totpEnabled};}
export async function sendAuthMail(user: User,kind: 'verify'|'reset') {
 const raw=token(); const id=hash(raw);
 const { seal }=await import('./security');
 const payload=seal('mail',JSON.stringify({to:user.email,subject:kind==='verify'?'ยืนยันอีเมล NCore API':'ตั้งรหัสผ่านใหม่ NCore API',text:`${appUrl()}/auth?kind=${kind}&token=${raw}\nลิงก์หมดอายุใน 30 นาที`}));
 await atomic([
  {sql:'DELETE FROM AuthToken WHERE userId=? AND kind=?',params:[user.id,kind]},
  {sql:'INSERT INTO AuthToken(id,userId,kind,expiresAt) VALUES(?,?,?,?)',params:[id,user.id,kind,sqlDate(new Date(Date.now()+30*60000))]},
  {sql:'INSERT INTO Mail(id,encryptedPayload) VALUES(?,?)',params:[randomUUID(),payload]}
 ]);
}
export async function checkTotp(user: User,code: string) {
 if(!user.totpSecret || !/^\d{6}$/.test(code)) fail('INVALID_OTP',401);
 const totp=new OTPAuth.TOTP({issuer:'NCore API',label:user.email,algorithm:'SHA1',digits:6,period:30,secret:unseal(user.tenantId,user.totpSecret)});
 const delta=totp.validate({token:code,window:1}); if(delta===null) fail('INVALID_OTP',401);
 const step=BigInt(Math.floor(Date.now()/30000)+delta);
 const changed=await db.user.updateMany({where:{id:user.id,totpLastStep:{lt:step}},data:{totpLastStep:step}});
 if(!changed.count) fail('OTP_ALREADY_USED',401);
}
