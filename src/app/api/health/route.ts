import { db } from '@/lib/db';
import { runtimeEnv } from '@/lib/db';
export const dynamic='force-dynamic';
export async function GET(){try{await db.$queryRaw`SELECT 1`;return Response.json({status:'ok',database:'connected',database_engine:'Cloudflare D1',email:runtimeEnv('SMTP_URL')?'configured':'not_configured',line_reader:'UNAVAILABLE',production_payments:false},{headers:{'Cache-Control':'no-store'}});}catch{return Response.json({status:'degraded',database:'unavailable',production_payments:false},{status:503});}}
