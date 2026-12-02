import { existsSync } from 'node:fs';
import { resolve,delimiter } from 'node:path';
import { spawn } from 'node:child_process';
if(existsSync('.env'))process.loadEnvFile('.env');
if(process.platform==='win32'&&existsSync('.local/vclibs/msvcp140.dll'))process.env.PATH=resolve('.local/vclibs')+delimiter+process.env.PATH;
const child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1',...process.argv.slice(2)],{stdio:'inherit',windowsHide:true,env:process.env});
child.on('exit',code=>process.exitCode=code??1);
