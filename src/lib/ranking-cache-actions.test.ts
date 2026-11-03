import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {z} from 'zod'
const code=ts.transpileModule(readFileSync(new URL('../app/bidding/rankings/actions.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const profile='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',keyword='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
for(const status of ['complete','partial'])test(`cached ${status} ranking action never loads OAuth or calls Upwork`,async()=>{
 let externalCalls=0
 const client={rpc:async(name:string)=>({data:name==='request_keyword_ranking'?{state:'saved',runId:'saved-run'}:null,error:null})}
 const admin={from:()=>({select(){return this},eq(){return this},single:async()=>({data:{status,finished_at:'2026-11-02T00:00:00Z'},error:null})})}
 const forbidden=async()=>{externalCalls++;throw Error('Unexpected external work')}
 const modules:Record<string,unknown>={'zod':{z},'next/cache':{revalidatePath:()=>{}},'next/server':{after:forbidden},'@/lib/visibility-refresh':{runVisibilityRefresh:forbidden},'@/lib/auth':{requireUser:async()=>({id:'owner',role:'owner'})},'@/lib/supabase/server':{createClient:async()=>client},'@/lib/supabase/admin':{createAdminClient:()=>admin},'@/lib/upwork/profiles':{loadProfile:forbidden},'@/lib/upwork/mcp-client':{callTool:forbidden},'@/lib/keyword-rankings':{}}
 const exports={} as {checkKeyword:(input:unknown)=>Promise<{ok?:boolean;note?:string}>}
 runInNewContext(code,{exports,require:(name:string)=>modules[name],AbortSignal,setTimeout})
 const result=await exports.checkKeyword({keywordId:keyword,referenceId:profile,kind:'ranking'})
 assert.equal(result.ok,true);assert.match(result.note!,/No new Upwork search/);assert.equal(externalCalls,0)
})

test('uncached ranking request uses durable queue and schedules worker after response',async()=>{
 let networkCalls=0,workerCalls=0
 const afterCallbacks:(()=>Promise<void>)[]=[]
 const client={rpc:async(name:string)=>{assert.equal(name,'request_keyword_ranking');return{data:{state:'queued',jobId:'one-job'},error:null}}}
 const modules:Record<string,unknown>={'zod':{z},'next/cache':{revalidatePath:()=>{}},'next/server':{after:(fn:()=>Promise<void>)=>afterCallbacks.push(fn)},'@/lib/visibility-refresh':{runVisibilityRefresh:async()=>{workerCalls++}},'@/lib/auth':{requireUser:async()=>({id:'owner',role:'owner'})},'@/lib/supabase/server':{createClient:async()=>client},'@/lib/supabase/admin':{createAdminClient:()=>{networkCalls++;throw Error('Unexpected direct work')}},'@/lib/upwork/profiles':{},'@/lib/upwork/mcp-client':{},'@/lib/keyword-rankings':{}}
 const exports={} as {checkKeyword:(input:unknown)=>Promise<{ok?:boolean;note?:string}>}
 runInNewContext(code,{exports,require:(name:string)=>modules[name],AbortSignal,setTimeout})
 const result=await exports.checkKeyword({keywordId:keyword,referenceId:profile,kind:'ranking'})
 assert.equal(result.ok,true);assert.match(result.note!,/queued with priority/)
 assert.equal(networkCalls,0);assert.equal(workerCalls,0);assert.equal(afterCallbacks.length,1)
 await afterCallbacks[0]();assert.equal(workerCalls,1)
})

for(const state of ['queued','saved','unchanged','waiting_connection'])test(`saving a keyword wires automatic ${state} status without a direct Upwork call`,async()=>{
 const callbacks:(()=>Promise<void>)[]=[]
 const client={rpc:async(name:string,args:Record<string,unknown>)=>{assert.equal(name,'manage_profile_keyword_and_queue');assert.equal(args.p_profile,profile);assert.equal(args.p_reference,profile);return{data:{id:keyword,state},error:null}}}
 const modules:Record<string,unknown>={'zod':{z},'next/cache':{revalidatePath:()=>{}},'next/server':{after:(fn:()=>Promise<void>)=>callbacks.push(fn)},'@/lib/visibility-refresh':{runVisibilityRefresh:async()=>{}},'@/lib/auth':{requireUser:async()=>({id:'owner',role:'owner'})},'@/lib/supabase/server':{createClient:async()=>client},'@/lib/supabase/admin':{},'@/lib/upwork/profiles':{},'@/lib/upwork/mcp-client':{},'@/lib/keyword-rankings':{}}
 const exports={} as {manageProfileKeyword:(input:unknown)=>Promise<{ok?:boolean;id?:string;state?:string}>}
 runInNewContext(code,{exports,require:(name:string)=>modules[name],AbortSignal,setTimeout})
 const result=await exports.manageProfileKeyword({profileId:profile,referenceId:profile,action:'add',query:'SEO Expert'})
 assert.equal(result.ok,true);assert.equal(result.id,keyword);assert.equal(result.state,state)
 assert.equal(callbacks.length,state==='queued'?1:0)
})
