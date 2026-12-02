import { existsSync,renameSync,mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
mkdirSync('.local',{recursive:true});
const held=[];
try{
 // OpenNext serializes dotenv input into its bundle. Keep all local secrets
 // outside the build; actual deployment secrets belong to Worker bindings.
 for(const name of ['.env','.env.local','.env.production','.env.production.local','.dev.vars']){
  if(!existsSync(name))continue;const destination=resolve('.local',name+'.build-hold');if(existsSync(destination))throw Error('Unresolved previous build hold: '+name);renameSync(name,destination);held.push({name,destination});
 }
 const env={...process.env};for(const name of ['MASTER_KEY','SMTP_URL','DATABASE_URL','POSTGRES_PASSWORD'])delete env[name];
 const result=spawnSync(process.execPath,['node_modules/@opennextjs/cloudflare/dist/cli/index.js','build'],{stdio:'inherit',windowsHide:true,env});
 process.exitCode=result.status??1;
}finally{for(const item of held.reverse())renameSync(item.destination,item.name);}
