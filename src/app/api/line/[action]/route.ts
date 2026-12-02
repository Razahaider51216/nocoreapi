import { verified } from '@/lib/auth';
import { error,json,body } from '@/lib/http';
import { READER } from '@/lib/payments';
import { audit,fail } from '@/lib/security';
import { db } from '@/lib/db';
import { z } from 'zod';
export async function POST(req:Request,{params}:{params:Promise<{action:string}>}){try{
 const {user}=await verified(req,true);const {action}=await params;const b=await body(req);const storeId=z.string().uuid().parse(b.storeId);
 if(!await db.store.findFirst({where:{id:storeId,tenantId:user.tenantId}}))fail('STORE_NOT_FOUND',404);
 if(!['connect','refresh','disconnect','cancel','reconnect'].includes(action))fail('NOT_FOUND',404);
 await audit(user.tenantId,user.id,'line.'+action+'.unavailable',storeId);
 return json({...READER,error:'READER_UNAVAILABLE'},503);
}catch(e){return error(e);}}
