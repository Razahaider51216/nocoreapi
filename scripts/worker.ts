import { localDatabase } from './d1-local';
import { maintenance } from '../src/lib/jobs';
import { db } from '../src/lib/db';
const platform=await localDatabase();let busy=false,stopping=false;
async function tick(){if(busy||stopping)return;busy=true;try{await maintenance();}catch(e){console.error('Maintenance failed:',e instanceof Error?e.name:'UnknownError');}finally{busy=false;}}
const timer=setInterval(tick,5000);await tick();console.log('Local D1 maintenance ready. LINE unavailable; sandbox only.');
async function stop(){stopping=true;clearInterval(timer);while(busy)await new Promise(r=>setTimeout(r,100));await db.$disconnect();await platform.dispose();process.exit(0);}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
