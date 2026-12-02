import { z } from 'zod';
import * as OTPAuth from 'otpauth';
import { db,atomic,sqlDate } from '@/lib/db';
import { randomUUID } from 'node:crypto';
import { body,error,json } from '@/lib/http';
import { origin,session,verified,newSession,cookieHeader,publicUser,sendAuthMail,checkTotp } from '@/lib/auth';
import { fail,passwordHash,passwordCheck,rate,hash,seal,audit } from '@/lib/security';
const credentials=z.object({email:z.email().max(254).transform(s=>s.toLowerCase()),password:z.string().min(12).max(128),name:z.string().trim().min(2).max(80).optional(),otp:z.string().optional()});
export async function POST(req: Request,{params}: {params:Promise<{action:string}>}) {
 try {
  origin(req); const {action}=await params; const b=await body(req);
  if(['register','login','forgot'].includes(action)) {
   // Nginx replaces this header; direct deployment conservatively shares a bucket.
   await rate('auth:'+ (process.env.TRUST_PROXY==='1'?req.headers.get('x-real-ip')??'shared':'shared'),30,300);
  }
  if(action==='register') {
   const x=credentials.extend({name:z.string().trim().min(2).max(80)}).parse(b);
   await rate('signup:'+x.email,3,3600);
   if(await db.user.findUnique({where:{email:x.email}})) fail('EMAIL_UNAVAILABLE',409);
   const id=randomUUID(),tenantId=randomUUID();
   await atomic([{sql:'INSERT INTO User(id,tenantId,email,name,password) VALUES(?,?,?,?,?)',params:[id,tenantId,x.email,x.name,passwordHash(x.password)]},{sql:'INSERT INTO Subscription(tenantId) VALUES(?)',params:[tenantId]}]);
   const user=await db.user.findUniqueOrThrow({where:{id}});
   await sendAuthMail(user,'verify'); const s=await newSession(user,req);
   return json({user:publicUser(user),csrf:s.csrf},201,{'Set-Cookie':cookieHeader(s.raw)});
  }
  if(action==='login') {
   const x=credentials.parse(b); await rate('login:'+x.email,10,300);
   const u=await db.user.findUnique({where:{email:x.email}});
   // Fixed-cost check also applies when email is unknown.
   const valid=passwordCheck(x.password,u?.password??'00000000000000000000000000000000:'+ '0'.repeat(128));
   if(u) await db.loginHistory.create({data:{tenantId:u.tenantId,userAgent:(req.headers.get('user-agent')??'').slice(0,200),success:valid&&!u.suspended&&!u.totpEnabled}});
   if(!u || !valid || u.suspended) fail('INVALID_CREDENTIALS',401);
   if(u.totpEnabled) {if(!x.otp) return json({error:'OTP_REQUIRED'},401);await checkTotp(u,x.otp);await db.loginHistory.create({data:{tenantId:u.tenantId,userAgent:(req.headers.get('user-agent')??'').slice(0,200),success:true}});}
   const s=await newSession(u,req);return json({user:publicUser(u),csrf:s.csrf},200,{'Set-Cookie':cookieHeader(s.raw)});
  }
  if(action==='forgot') {
   const email=z.email().transform(s=>s.toLowerCase()).parse(b.email);await rate('reset:'+email,3,3600);
   const u=await db.user.findUnique({where:{email}});if(u) await sendAuthMail(u,'reset');return json({message:'หากมีอีเมลนี้ในระบบ จะได้รับลิงก์ตั้งรหัสผ่านใหม่'});
  }
  if(action==='verify'||action==='reset') {
   const x=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),password:z.string().min(12).max(128).optional()}).parse(b);
   if(action==='reset'&&!x.password) fail('PASSWORD_REQUIRED');
   const t=await db.authToken.findUnique({where:{id:hash(x.token)}});if(!t||t.kind!==(action==='verify'?'verify':'reset')||t.expiresAt<new Date())fail('INVALID_OR_EXPIRED_TOKEN');
   const now=sqlDate(new Date());const condition='EXISTS(SELECT 1 FROM AuthToken WHERE id=? AND userId=? AND kind=? AND expiresAt>?)';const args=[t.id,t.userId,t.kind,now];
   const statements=[{sql:`UPDATE User SET ${action==='verify'?'verified=1':'password=?'} WHERE id=? AND ${condition}`,params:action==='verify'?[t.userId,...args]:[passwordHash(x.password!),t.userId,...args]}];
   if(action==='reset')statements.push({sql:`DELETE FROM Session WHERE userId=? AND ${condition}`,params:[t.userId,...args]});
   statements.push({sql:'DELETE FROM AuthToken WHERE id=? AND userId=? AND kind=? AND expiresAt>?',params:args});
   const result=await atomic(statements);if(result[0].meta.changes!==1)fail('INVALID_OR_EXPIRED_TOKEN');return json({success:true});
  }
  const {user,s}=await session(req,true);
  if(action==='logout') {await db.session.delete({where:{id:s.id}});return json({success:true},200,{'Set-Cookie':cookieHeader('',0)});}
  if(action==='resend') {await rate('verify:'+user.id,3,3600);await sendAuthMail(user,'verify');return json({success:true});}
  if(action==='password') {
   const x=z.object({current:z.string().max(128),password:z.string().min(12).max(128),otp:z.string().optional()}).parse(b);
   if(!passwordCheck(x.current,user.password))fail('INVALID_CREDENTIALS',401);
   if(user.totpEnabled)await checkTotp(user,x.otp??'');
   await atomic([{sql:'UPDATE User SET password=? WHERE id=?',params:[passwordHash(x.password),user.id]},{sql:'DELETE FROM Session WHERE userId=? AND id<>?',params:[user.id,s.id]}]);return json({success:true});
  }
  if(action==='totp-setup') {
   await verified(req,true);if(user.totpEnabled)fail('TOTP_ALREADY_ENABLED');
   if(!passwordCheck(z.string().parse(b.password),user.password))fail('INVALID_CREDENTIALS',401);
   const t=new OTPAuth.TOTP({issuer:'NCore API',label:user.email,secret:new OTPAuth.Secret({size:20})});
   await db.user.update({where:{id:user.id},data:{totpSecret:seal(user.tenantId,t.secret.base32),totpLastStep:0}});
   return json({secret:t.secret.base32,uri:t.toString()});
  }
  if(action==='totp-enable'||action==='totp-disable') {
   await rate('totp:'+user.id,8,300);await checkTotp(user,z.string().parse(b.otp));
   await db.user.update({where:{id:user.id},data:{totpEnabled:action==='totp-enable',...(action==='totp-disable'?{totpSecret:null}:{})}});
   await audit(user.tenantId,user.id,action,user.id);return json({success:true});
  }
  if(action==='revoke-session') {await db.session.deleteMany({where:{id:z.string().parse(b.id),userId:user.id}});return json({success:true});}
  fail('NOT_FOUND',404);
 }catch(e){return error(e);}
}
export async function GET(req: Request) {try{const {user,s}=await session(req);return json({user:publicUser(user),csrf:s.csrf});}catch(e){return error(e);}}
