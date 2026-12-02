import { PrismaClient } from '@prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';
import { AsyncLocalStorage } from 'node:async_hooks';
import { getCloudflareContext } from '@opennextjs/cloudflare';
export type DatabaseBinding=Extract<ConstructorParameters<typeof PrismaD1>[0],{prepare:unknown}>;
type Scope={env?:Record<string,unknown>;origin?:string;client?:PrismaClient};
const scopeKey=Symbol.for('ncore.request.database');
const globals=globalThis as unknown as Record<symbol,AsyncLocalStorage<Scope>>;
export const databaseScope=globals[scopeKey]??(globals[scopeKey]=new AsyncLocalStorage<Scope>());
let localBinding:DatabaseBinding|undefined,localClient:PrismaClient|undefined;
export function setLocalDatabase(binding:DatabaseBinding){localBinding=binding;localClient=undefined;}
export function runtimeEnv(name:string){const value=databaseScope.getStore()?.env?.[name];return typeof value==='string'?value:process.env[name];}
export function requestOrigin(){return databaseScope.getStore()?.origin;}
export function d1():DatabaseBinding{
 const scoped=databaseScope.getStore()?.env?.DB;if(scoped)return scoped as DatabaseBinding;
 if(localBinding)return localBinding;
 try{const binding=(getCloudflareContext().env as unknown as Record<string,unknown>).DB;if(binding)return binding as DatabaseBinding;}catch{}
 throw Error('DATABASE_NOT_CONFIGURED');
}
function current(){const scope=databaseScope.getStore();if(scope)return scope.client??(scope.client=new PrismaClient({adapter:new PrismaD1(d1())}));return localClient??(localClient=new PrismaClient({adapter:new PrismaD1(d1())}));}
export const db=new Proxy({} as PrismaClient,{get(_target,key){const client=current();const value=Reflect.get(client,key);return typeof value==='function'?value.bind(client):value;}});
export const sqlDate=(date:Date)=>date.toISOString().replace('Z','+00:00');
export async function atomic(statements:Array<{sql:string;params?:unknown[]}>){return d1().batch(statements.map(s=>d1().prepare(s.sql).bind(...(s.params??[]))));}
export function stringList(value:unknown):string[]{return Array.isArray(value)?value.filter(x=>typeof x==='string'):[];}
