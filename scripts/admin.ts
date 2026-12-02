import { db } from '../src/lib/db';
import { localDatabase } from './d1-local';
const platform=await localDatabase();
const email=process.argv[2]?.toLowerCase();if(!email)throw Error('Usage: npm run admin -- owner@example.com (existing verified user)');
const user=await db.user.findUnique({where:{email}});if(!user?.verified)throw Error('Register and verify this user first.');
await db.user.update({where:{id:user.id},data:{role:'SUPER_ADMIN'}});await db.auditLog.create({data:{tenantId:user.tenantId,actor:'local-operator',action:'admin.bootstrap',target:user.id}});console.log('Existing verified LOCAL user promoted to SUPER_ADMIN.');await db.$disconnect();await platform.dispose();
