// @ts-ignore OpenNext generates this module during cf:build.
import nextWorker from '../.open-next/worker.js';
import { databaseScope } from '../src/lib/db';
import { maintenance } from '../src/lib/jobs';
type Context={waitUntil:(p:Promise<unknown>)=>void};
export default {
 async fetch(request:Request,env:Record<string,unknown>,ctx:Context){
  const scope:{env:Record<string,unknown>;origin:string;client?:{ $disconnect:()=>Promise<void> }}={env,origin:new URL(request.url).origin};
  return databaseScope.run(scope as Parameters<typeof databaseScope.run>[0],async()=>{
   try{return await nextWorker.fetch(request,env,ctx);}finally{if(scope.client)ctx.waitUntil(scope.client.$disconnect());}
  });
 },
 async scheduled(_event:unknown,env:Record<string,unknown>,ctx:Context){
  const scope:{env:Record<string,unknown>;client?:{$disconnect:()=>Promise<void>}}={env};
  ctx.waitUntil(databaseScope.run(scope as Parameters<typeof databaseScope.run>[0],async()=>{try{await maintenance();}finally{await scope.client?.$disconnect();}}));
 }
};
