import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {pagedRead} from './paged-read.ts'

const code=ts.transpileModule(readFileSync(new URL('./inbox-data.ts',import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText

async function load(failingTable:string|null) {
  const exports:{loadInbox?: (...args:unknown[])=>Promise<{empty:boolean;loadError:boolean}>}={}
  const mocks:Record<string,unknown>={
    '@/lib/contract-status':{WORKING_CONTRACT_STATUSES:['ACTIVE','PAUSED']},
    '@/lib/inbox-filters':{WAIT_BANDS:[]},
    '@/lib/permissions':{can:()=>true},
    '@/lib/wait':{},
    '@/lib/inbox-order':{conversationsForView:()=>[]},
    '@/lib/paged-read':{pagedRead},
    '@/lib/supabase/server':{createClient:async()=>({from:(table:string)=>{
      const result={data:[],error:table===failingTable ? {message:'offline'}:null}
      const chain={select:()=>chain,in:()=>chain,eq:()=>chain,order:()=>chain,limit:()=>chain,range:()=>chain,
        then:(resolve:(value:unknown)=>unknown)=>Promise.resolve(result).then(resolve)}
      return chain
    }})},
  }
  runInNewContext(code,{exports,require:(name:string)=>mocks[name]})
  return exports.loadInbox!({id:'viewer'}, {profile:null,user:null,view:'all',query:null,contractStatus:null,wait:null,assignee:null})
}

test('failed profile request never reports no profiles connected',async()=>{
  const data=await load('v_profile_room_counts')
  assert.equal(data.loadError,true)
  assert.equal(data.empty,false)
})
test('failed rooms request reaches error boundary; genuine empty data stays distinct',async()=>{
  await assert.rejects(load('up_rooms'),/Inbox room request failed/)
  const data=await load(null)
  assert.equal(data.loadError,false)
  assert.equal(data.empty,true)
})
