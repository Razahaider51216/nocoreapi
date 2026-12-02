import { existsSync,writeFileSync,mkdirSync,readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
mkdirSync('.local',{recursive:true});
if(!existsSync('.env'))writeFileSync('.env',`APP_URL=http://localhost:3317\nMASTER_KEY=${randomBytes(32).toString('hex')}\nSMTP_URL=\nMAIL_FROM=\n`,{mode:0o600});
if(!existsSync('.dev.vars')){const data=readFileSync('.env','utf8');const key=data.match(/^MASTER_KEY=(.+)$/m)?.[1];if(!key||!/^[a-f0-9]{64}$/i.test(key))throw Error('A valid local MASTER_KEY is required.');writeFileSync('.dev.vars',`MASTER_KEY=${key}\nLOCAL_DEV=1\nAPP_URL=http://localhost:3318\n`,{mode:0o600});}
console.log('Local secrets ready; existing files preserved. Production secrets are configured separately in Cloudflare.');
