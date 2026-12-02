import { spawnSync } from 'node:child_process';
import { resolve,sep } from 'node:path';
import { mkdirSync,readFileSync } from 'node:fs';
// Git's ignored-file-aware listing prevents .env, local email, DB, logs and
// node_modules from entering the source archive. No staging/commit is needed.
const result=spawnSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8'});
if(result.status!==0)throw Error('Could not enumerate source files');
const files=result.stdout.split('\0').filter(Boolean);
for(const path of files){if(path==='.env'||path.startsWith('.local/')||path.startsWith('node_modules/')||path.startsWith('deploy/tls/'))throw Error('Sensitive source path refused');}
mkdirSync('artifacts',{recursive:true});
// Python zipfile is used to avoid PowerShell quoting and path-list limits.
const script=`import json,sys,zipfile,pathlib\nfiles=json.load(sys.stdin)\nwith zipfile.ZipFile('artifacts/ncoreapi-source.zip','w',zipfile.ZIP_DEFLATED) as z:\n for name in files: z.write(name, 'nocoreapi/'+name)\nprint('Created source ZIP without local runtime data or secrets.')\n`;
const zip=spawnSync('python',['-c',script],{input:JSON.stringify(files),encoding:'utf8'});
if(zip.status!==0)throw Error(zip.stderr);console.log(zip.stdout.trim());
