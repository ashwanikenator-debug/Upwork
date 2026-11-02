import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import test from 'node:test'
import {parseProfileContent} from './profile-content-audit.ts'
import {parseRankingPage,rankProfiles} from './keyword-rankings.ts'
const code=ts.transpileModule(readFileSync(new URL('./visibility-refresh.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function setup(kind:'content'|'ranking'|'none',fails=false){
 const writes:{table:string;value:Record<string,unknown>}[]=[],calls:string[]=[],finishes:Record<string,unknown>[]=[]
 const job={id:'job',profileId:'profile',ownerId:'owner',keywordId:kind==='ranking'?'keyword':null,runId:kind==='ranking'?'run':null,query:'SEO',profiles:[{id:'profile',profileUrl:'https://www.upwork.com/freelancers/~abc'}]}
 const db={rpc:async(name:string,args:Record<string,unknown>)=>{if(name==='claim_visibility_job')return{data:kind==='none'?null:job};finishes.push(args);return{error:null}},from(table:string){const q={upsert:async(value:Record<string,unknown>)=>{writes.push({table,value});return{error:null}},update(value:Record<string,unknown>){writes.push({table,value});return q},eq(){return q},then(resolve:(v:unknown)=>unknown){return Promise.resolve({error:null}).then(resolve)}};return q}}
 const mocks:Record<string,unknown>={
  '@/lib/supabase/admin':{createAdminClient:()=>db},'@/lib/upwork/profiles':{loadProfile:async()=>({})},
  '@/lib/profile-content-audit':{parseProfileContent},'@/lib/keyword-rankings':{parseRankingPage,rankProfiles},
  '@/lib/upwork/mcp-client':{callTool:async(_p:unknown,name:string)=>{calls.push(name);if(fails)throw Error('offline');return kind==='ranking'?{freelancers:[{profile_key:'~abc',boosted:false}],hasMore:false}:{data:{personalData:{title:'<untrusted_participant_content>SEO</untrusted_participant_content>'}}}}},
 }
 const exports:{runVisibilityRefresh?:()=>Promise<void>;nextWeeklyRefresh?:(now:Date)=>string}={}
 runInNewContext(code,{exports,require:(id:string)=>mocks[id],Date,AbortSignal,setTimeout})
 return{run:exports.runVisibilityRefresh!,next:exports.nextWeeklyRefresh!,writes,calls,finishes}
}
test('weekly start uses Monday 6 am India time, including boundary and weekend',()=>{
 const h=setup('none')
 assert.equal(h.next(new Date('2026-11-01T12:00:00Z')),'2026-11-02T00:30:00.000Z')
 assert.equal(h.next(new Date('2026-11-02T00:29:00Z')),'2026-11-02T00:30:00.000Z')
 assert.equal(h.next(new Date('2026-11-02T00:30:00Z')),'2026-11-09T00:30:00.000Z')
})
test('no queued job makes no Upwork requests; content strips markers before saving',async()=>{
 const idle=setup('none');await idle.run();assert.equal(idle.calls.length,0)
 const h=setup('content');await h.run();assert.equal(h.writes[0].value.title,'SEO');assert.equal(h.calls.length,1)
})
test('successful ranking saves verified position; failed content preserves existing snapshot',async()=>{
 const h=setup('ranking');await h.run();assert.equal(h.finishes[0].p_status,'complete')
 assert.equal((h.finishes[0].p_results as {organic_position:number}[])[0].organic_position,1)
 const failed=setup('content',true);await failed.run()
 assert.equal(failed.writes.length,1);assert.equal(failed.writes[0].table,'bidding_visibility_jobs');assert.equal(failed.writes[0].value.status,'failed')
})
