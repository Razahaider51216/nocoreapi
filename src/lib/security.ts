import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual, createCipheriv, createDecipheriv, hkdfSync } from 'node:crypto';
import { db,runtimeEnv,requestOrigin } from './db';
export const token = () => randomBytes(32).toString('hex');
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export function equal(a: string, b: string) { const x=Buffer.from(a), y=Buffer.from(b); return x.length===y.length && timingSafeEqual(x,y); }
export function passwordHash(s: string) { const salt=randomBytes(16).toString('hex'); return salt+':'+scryptSync(s,salt,64).toString('hex'); }
export function passwordCheck(s: string, encoded: string) { const [salt,key]=encoded.split(':'); return !!salt && !!key && equal(scryptSync(s,salt,64).toString('hex'),key); }
function key(tenant: string) { const root=runtimeEnv('MASTER_KEY'); if(!root || !/^[a-f0-9]{64}$/i.test(root)) throw Error('MASTER_KEY must be 32 random bytes (hex)'); return Buffer.from(hkdfSync('sha256',Buffer.from(root,'hex'),Buffer.from(tenant),Buffer.from('ncore/v1'),32)); }
export function seal(tenant: string, value: string) { const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',key(tenant),iv); c.setAAD(Buffer.from(tenant)); return [iv,c.update(value,'utf8'),c.final(),c.getAuthTag()].map(x=>x.toString('base64url')).join('.'); }
export function unseal(tenant: string, value: string) { const [iv,data,end,tag]=value.split('.').map(x=>Buffer.from(x,'base64url')); const c=createDecipheriv('aes-256-gcm',key(tenant),iv); c.setAAD(Buffer.from(tenant)); c.setAuthTag(tag); return Buffer.concat([c.update(data),c.update(end),c.final()]).toString('utf8'); }
export const fingerprint = (bank: string, account: string) => createHmac('sha256',key('account-index')).update(bank+':'+account).digest('hex');
export class ApiError extends Error { constructor(public code: string, public status=400) { super(code); } }
export function fail(code: string,status=400): never { throw new ApiError(code,status); }
export async function rate(id: string, limit=60, windowSeconds=60) {
  const bucket=Math.floor(Date.now()/(windowSeconds*1000));
  const row=await db.rateBucket.upsert({where:{id:hash(id)+':'+bucket},create:{id:hash(id)+':'+bucket,count:1,expiresAt:new Date((bucket+1)*windowSeconds*1000)},update:{count:{increment:1}}});
  if(row.count>limit) fail('RATE_LIMIT_EXCEEDED',429);
}
export function appUrl() { const u=runtimeEnv('APP_URL')??requestOrigin()??'http://localhost:3000'; const local=runtimeEnv('LOCAL_DEV')==='1'&&['localhost','127.0.0.1'].includes(new URL(u).hostname);if(process.env.NODE_ENV==='production'&&!u.startsWith('https://')&&!local)throw Error('Production requires HTTPS APP_URL');return u; }
export async function audit(tenantId: string,actor: string,action: string,target: string,detail='') { await db.auditLog.create({data:{tenantId,actor,action,target,detail}}); }
