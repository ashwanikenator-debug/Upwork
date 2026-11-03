import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import {z} from 'zod'

const source=ts.transpileModule(readFileSync(new URL('../app/bidding/automations/actions.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function harness(role='owner',conflict=false){
 const calls:{name:string;args:unknown}[]=[],paths:string[]=[]
 const mocks:Record<string,unknown>={'zod':{z},'@/lib/auth':{requireUser:async()=>({role})},'next/cache':{revalidatePath:(path:string)=>paths.push(path)},'@/lib/supabase/server':{createClient:async()=>({rpc:async(name:string,args:unknown)=>{calls.push({name,args});return{error:conflict?{code:'40001'}:null}}})}}
 const exports:{saveBiddingAutomation?:(input:unknown)=>Promise<{ok?:boolean;error?:string}>}={}
 runInNewContext(source,{exports,require:(name:string)=>{if(!(name in mocks))throw Error(`Unexpected dependency ${name}`);return mocks[name]}})
 return{save:exports.saveBiddingAutomation!,calls,paths}
}
const input={key:'rankings',enabled:false,cadence:'3_days',time:'07:15',revision:2}
test('only an owner can save controls; invalid input does not reach the database',async()=>{
 const denied=harness('bidding_only');assert.ok((await denied.save(input)).error);assert.equal(denied.calls.length,0)
 const owner=harness();assert.ok((await owner.save({...input,time:'99:00'})).error);assert.equal(owner.calls.length,0)
})
test('saving changes only the schedule RPC and saved page caches, without fetching Upwork',async()=>{
 const h=harness();assert.equal((await h.save(input)).ok,true)
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].name,'save_bidding_automation')
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].args)),{p_key:'rankings',p_enabled:false,p_cadence:'3_days',p_time:'07:15',p_expected_revision:2})
 assert.deepEqual(h.paths,['/bidding/automations','/bidding/rankings'])
 const conflict=harness('owner',true);assert.match((await conflict.save(input)).error??'',/another window/);assert.equal(conflict.paths.length,0)
})
