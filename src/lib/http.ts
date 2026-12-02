import { ApiError } from './security';
import { ZodError } from 'zod';
export function json(data: unknown,status=200,headers?: HeadersInit) { return Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}}); }
export function error(e: unknown) {
 if(e instanceof Error&&e.message==='DATABASE_NOT_CONFIGURED')return json({error:'DATABASE_NOT_CONFIGURED'},503);
 if(e instanceof Error){for(const code of ['STORE_QUOTA_EXCEEDED','QUOTA_EXCEEDED','READER_UNAVAILABLE','ACCOUNT_NOT_FOUND','PAYMENT_NOT_PENDING'])if(e.message.includes(code))return json({error:code},code.includes('QUOTA')?429:409);}
 if(e instanceof ApiError) return json({error:e.code},e.status);
 if(e instanceof ZodError) return json({error:'VALIDATION_ERROR',fields:e.issues.map(i=>({path:i.path.join('.'),message:i.message}))},400);
 if(e instanceof SyntaxError) return json({error:'INVALID_JSON'},400);
 console.error('Request failed:',e instanceof Error ? e.name : 'UnknownError');
 return json({error:'INTERNAL_ERROR'},500);
}
export async function body(req: Request) {
 if(!req.headers.get('content-type')?.includes('application/json')) throw new ApiError('JSON_REQUIRED',415);
 const reader=req.body?.getReader(); if(!reader) throw new ApiError('INVALID_JSON');
 let size=0; const chunks:Uint8Array[]=[];
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32768){await reader.cancel();throw new ApiError('BODY_TOO_LARGE',413);}chunks.push(value);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
