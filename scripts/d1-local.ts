import { getPlatformProxy } from 'wrangler';
import { setLocalDatabase,type DatabaseBinding } from '../src/lib/db';
import { existsSync } from 'node:fs';
import { resolve,delimiter } from 'node:path';
export async function localDatabase(){if(process.platform==='win32'&&existsSync('.local/vclibs/msvcp140.dll'))process.env.PATH=resolve('.local/vclibs')+delimiter+process.env.PATH;const platform=await getPlatformProxy({configPath:'wrangler.jsonc'});setLocalDatabase(platform.env.DB as DatabaseBinding);return platform;}
