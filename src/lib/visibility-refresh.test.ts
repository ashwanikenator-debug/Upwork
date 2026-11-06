import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import test from 'node:test'
import {competitorSnapshotExpiry} from './bidding-automations.ts'
import {parseProfileContent} from './profile-content-audit.ts'
import {parseRankingPage,rankProfiles,RANKING_RESULT_LIMIT} from './keyword-rankings.ts'
class PolicyFailure extends Error{readonly reason:string;constructor(reason:string){super('local pause');this.reason=reason}}
const failureCode=ts.transpileModule(readFileSync(new URL('./ranking-failures.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText
const failures={}
runInNewContext(failureCode,{exports:failures,Error,require:()=>({UpworkPolicyError:PolicyFailure,UpworkApiError:class extends Error{}})})
const code=ts.transpileModule(readFileSync(new URL('./visibility-refresh.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function setup(kind:'content'|'ranking'|'none'|'benchmark',fails=false,cached=false,localPause=false,cacheAgeDays=0,cadence:'daily'|'weekly'='weekly',pages?:{freelancers:{profile_key:string;boosted:boolean}[];hasMore:boolean;next_offset?:number}[]){
 const writes:{table:string;value:Record<string,unknown>}[]=[],calls:string[]=[],finishes:Record<string,unknown>[]=[]
 const job={id:'job',benchmarkKey:kind==='benchmark'?'~abc':null,benchmarkRunId:kind==='benchmark'?'benchmark':null,profileId:'profile',ownerId:'owner',keywordId:kind==='ranking'?'keyword':null,runId:kind==='ranking'?'run':null,query:'SEO',profiles:[{id:'profile',profileUrl:'https://www.upwork.com/freelancers/~abc'}]}
 const db={rpc:async(name:string,args:Record<string,unknown>)=>{if(name==='claim_visibility_job')return{data:kind==='none'?null:job};finishes.push(args);return{error:null}},from(table:string){const q={select(){return q},single:async()=>({data:table==='bidding_automations'?{enabled:true,cadence}:table==='bidding_benchmarks'?{items:[{key:'~abc',position:1,status:'pending',content:null,fetchedAt:null}]}:{batch_id:'batch'},error:null}),maybeSingle:async()=>({data:table==='bidding_public_snapshots'&&cached?{content:{name:'Example',sections:{title:'SEO'}},fetched_at:new Date(Date.now()-cacheAgeDays*86400_000).toISOString()}:null,error:null}),upsert:async(value:Record<string,unknown>)=>{writes.push({table,value});return{error:null}},update(value:Record<string,unknown>){writes.push({table,value});return q},eq(){return q},then(resolve:(v:unknown)=>unknown){return Promise.resolve({error:null}).then(resolve)}};return q}}
 const mocks:Record<string,unknown>={
  '@/lib/bidding-automations':{competitorSnapshotExpiry},
  '@/lib/ranking-failures':failures,
  '@/lib/profile-benchmark-store':{queueTopFive:async()=>{}}, '@/lib/profile-benchmarks':{parsePublicContent:()=>({name:'Example',sections:{title:'SEO'}})},
  '@/lib/supabase/admin':{createAdminClient:()=>db},'@/lib/upwork/profiles':{loadProfile:async()=>({})},
  '@/lib/profile-content-audit':{parseProfileContent},'@/lib/keyword-rankings':{parseRankingPage,rankProfiles,RANKING_RESULT_LIMIT},
  '@/lib/upwork/mcp-client':{callTool:async(_p:unknown,name:string)=>{calls.push(name);if(localPause)throw new PolicyFailure('daily_budget_exhausted');if(fails)throw Error('offline');return kind==='ranking'?pages?.[calls.length-1]??{freelancers:[{profile_key:'~abc',boosted:false}],hasMore:false}:{data:{personalData:{title:'<untrusted_participant_content>SEO</untrusted_participant_content>'}}}}},
 }
 const exports:{runVisibilityRefresh?:()=>Promise<void>;nextWeeklyRefresh?:(now:Date)=>string}={}
 runInNewContext(code,{exports,require:(id:string)=>mocks[id],Date,AbortSignal,setTimeout:pages?(resolve:()=>void)=>resolve():setTimeout})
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

test('fresh public snapshot is reused without Upwork calls and preserves organic position',async()=>{
 const h=setup('benchmark',false,true);await h.run();assert.equal(h.calls.length,0)
 const comparison=h.writes.find(w=>w.table==='bidding_benchmarks')!
 assert.equal(comparison.value.status,'complete');assert.equal((comparison.value.items as {position:number}[])[0].position,1)
})
test('failed public fetch marks comparison incomplete rather than inventing content',async()=>{
 const h=setup('benchmark',true);await h.run()
 const comparison=h.writes.find(w=>w.table==='bidding_benchmarks')!
 assert.equal(comparison.value.status,'partial');assert.equal((comparison.value.items as {content:unknown}[])[0].content,null)
})

test('a pre-search local pause defers atomically instead of finishing as an API failure',async()=>{
 const h=setup('ranking',false,false,true);await h.run()
 assert.equal(h.finishes.length,1)
 assert.equal(h.finishes[0].p_reason,'daily_budget_exhausted')
 assert.equal(h.finishes[0].p_run,'run')
 assert.equal(h.finishes[0].p_job,'job')
 assert.equal(h.writes.length,0)
})

test('changing competitor reuse period controls whether the worker fetches old content',async()=>{
 const weekly=setup('benchmark',false,true,false,2,'weekly');await weekly.run();assert.equal(weekly.calls.length,0)
 const daily=setup('benchmark',false,true,false,2,'daily');await daily.run();assert.equal(daily.calls.length,1)
 assert.equal(daily.writes.find(w=>w.table==='bidding_benchmarks')?.value.status,'complete')
})

test('four advancing pages complete 100 slots with repeats and retain the first position',async()=>{
 const pages=Array.from({length:4},(_,page)=>({
  freelancers:Array.from({length:25},(_,i)=>({profile_key:i===7&&page>=1?'~abc':`~result${page*25+i}`,boosted:false})),
  hasMore:true,next_offset:(page+1)*25,
 }))
 const h=setup('ranking',false,false,false,0,'weekly',pages)
 await h.run()
 assert.equal(h.calls.length,4)
 assert.equal(h.finishes[0].p_status,'complete')
 assert.equal(h.finishes[0].p_checked,100)
 assert.equal((h.finishes[0].p_results as {organic_position:number}[])[0].organic_position,33)
})

test('an invalid next offset records progress without publishing a rank',async()=>{
 const h=setup('ranking',false,false,false,0,'weekly',[{freelancers:[{profile_key:'~abc',boosted:false}],hasMore:true,next_offset:0}])
 await h.run()
 assert.equal(h.calls.length,1)
 assert.equal(h.finishes[0].p_status,'partial')
 assert.equal(h.finishes[0].p_checked,1)
 assert.equal((h.finishes[0].p_results as unknown[]).length,0)
})
