import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { readFile,readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve,delimiter } from 'node:path';
import { setLocalDatabase,type DatabaseBinding } from '../src/lib/db';
export async function testDatabase(){
 if(process.platform==='win32'&&existsSync('.local/vclibs/msvcp140.dll'))process.env.PATH=resolve('.local/vclibs')+delimiter+process.env.PATH;
 const mf=new Miniflare(convertV4MiniflareOptions({name:'ncore-tests',modules:true,script:'export default {fetch(){return new Response("test fixture")}}',compatibilityDate:'2026-12-02',d1Databases:{DB:'ncore-test-'+randomUUID()}}));
 try {const binding=await mf.getD1Database('DB');
 for(const name of (await readdir('d1/migrations')).filter(x=>x.endsWith('.sql')).sort()){
  const source=await readFile('d1/migrations/'+name,'utf8');let buffer='',trigger=false;
  for(const line of source.split(/\r?\n/)){if(!line.trim()||line.trim().startsWith('--'))continue;if(/^CREATE TRIGGER/i.test(line.trim()))trigger=true;buffer+=line+'\n';if((!trigger&&line.trim().endsWith(';'))||(trigger&&line.trim()==='END;')){await binding.prepare(buffer).run();buffer='';trigger=false;}}
  if(buffer.trim())throw Error('Unparsed migration tail: '+name);
 }
 setLocalDatabase(binding as unknown as DatabaseBinding);return {mf,binding};
 }catch(e){await mf.dispose();throw e;}
}
