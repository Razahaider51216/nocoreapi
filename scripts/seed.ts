import { db } from '../src/lib/db';
import { localDatabase } from './d1-local';
const platform=await localDatabase();
for (const [id,name,priceSatang,quota,stores] of [['free','Free',0,50,1],['starter','Starter',9900,500,1],['pro','Pro',29900,3000,5],['business','Business',79900,15000,25]] as const) {
 await db.plan.upsert({where:{id},create:{id,name,priceSatang,quota,stores},update:{}});
}
console.log('Default plans installed; existing prices preserved.'); await db.$disconnect();await platform.dispose();
