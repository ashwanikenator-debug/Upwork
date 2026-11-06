import {competitorSnapshotExpiry} from '@/lib/bidding-automations'
import {queueTopFive} from '@/lib/profile-benchmark-store'
import {createAdminClient} from '@/lib/supabase/admin'
import {loadProfile} from '@/lib/upwork/profiles'
import {callTool} from '@/lib/upwork/mcp-client'
import {parsePublicContent,type BenchmarkItem} from '@/lib/profile-benchmarks'
import {parseProfileContent} from '@/lib/profile-content-audit'
import {parseRankingPage,rankProfiles,RANKING_RESULT_LIMIT,type SearchResult} from '@/lib/keyword-rankings'
import {localRankingPause,rankingFailureMessage} from '@/lib/ranking-failures'

export type VisibilityJob={id:string;profileId:string;ownerId:string;keywordId:string|null;runId:string|null;query:string|null;benchmarkKey?:string|null;benchmarkRunId?:string|null;profiles:{id:string;profileUrl?:string|null}[]}
export type VisibilityBatch={id:string;profile_id:string;requested_by:string|null;cycle:string|null;created_at:string;priority_at?:string|null;force_refresh?:boolean}
export type VisibilityQueueJob={id:string;batch_id:string;keyword_id:string|null;benchmark_key?:string|null;benchmark_run_id?:string|null;status:string;started_at:string|null;finished_at:string|null;error:string|null;retry_at?:string|null;automation_key?:import('./bidding-automations').AutomationKey|null;automation_run_id?:string|null}

export function nextWeeklyRefresh(now=new Date()){
 const local=new Date(now.getTime()+330*60_000),day=local.getUTCDay()
 local.setUTCHours(6,0,0,0)
 local.setUTCDate(local.getUTCDate()+(8-day)%7)
 let next=new Date(local.getTime()-330*60_000)
 if(next<=now)next=new Date(next.getTime()+7*86400_000)
 return next.toISOString()
}

/** One durable job per sync tick; database lease prevents overlap across processes. */
export async function runVisibilityRefresh(){
 const db=createAdminClient(),claim=await db.rpc('claim_visibility_job',{})
 if(claim.error)throw Error('Visibility queue unavailable')
 const job=claim.data
 if(!job)return
 if(job.benchmarkKey&&job.benchmarkRunId){
  const benchmark=await db.from('bidding_benchmarks').select('*').eq('run_id',job.benchmarkRunId).single()
  if(benchmark.error)throw Error('Comparison unavailable')
  let updated:BenchmarkItem
  try{
   const cached=await db.from('bidding_public_snapshots').select('*').eq('profile_key',job.benchmarkKey).maybeSingle()
   const policy=await db.from('bidding_automations').select('enabled,cadence').eq('key','competitor_content').single()
   if(policy.error||!policy.data)throw Error('Comparison settings unavailable')
   let content=cached.data?.content,fetchedAt=cached.data?.fetched_at
   const expiresAt=fetchedAt?competitorSnapshotExpiry(fetchedAt,policy.data.cadence):null
   if(!content||!expiresAt||Date.parse(expiresAt)<=Date.now()){
    const acting=await loadProfile(job.profileId,job.ownerId)
    content=parsePublicContent(await callTool(acting,'find_freelancers','get_profile',{profile_key:job.benchmarkKey},{priority:'background',signal:AbortSignal.timeout(45_000)}))
    fetchedAt=new Date().toISOString()
    const stored=await db.from('bidding_public_snapshots').upsert({profile_key:job.benchmarkKey,content,fetched_at:fetchedAt,last_attempt_at:fetchedAt,error:null},{onConflict:'profile_key'})
    if(stored.error)throw Error('Snapshot save failed')
   }
   updated={key:job.benchmarkKey,position:0,status:'complete',content,fetchedAt:fetchedAt??null}
  }catch{updated={key:job.benchmarkKey,position:0,status:'failed',content:null,fetchedAt:null,error:'Public content unavailable. Retry through Fetch latest after pending checks finish.'}}
  const items=benchmark.data.items.map(item=>item.key===job.benchmarkKey?{...updated,position:item.position}:item)
  const saved=await db.from('bidding_benchmarks').update({items,status:items.some(i=>i.status==='pending')?'pending':items.every(i=>i.status==='complete')?'complete':'partial'}).eq('run_id',job.benchmarkRunId)
  if(saved.error)throw Error('Comparison save failed')
  await db.from('bidding_visibility_jobs').update({status:updated.status,finished_at:new Date().toISOString(),error:updated.error??null}).eq('id',job.id)
  return
 }
 const rows:SearchResult[]=[]
 let complete=false,message:string|null=null
 try{
  const profile=await loadProfile(job.profileId,job.ownerId),signal=AbortSignal.timeout(45_000)
  if(!job.keywordId){
   const payload=await callTool(profile,'get_profile','get',{}, {priority:'background',signal})
   const content=parseProfileContent(payload)
   const identity=await db.from('upwork_profiles').select('public_profile_url').eq('id',job.profileId).maybeSingle()
   const url=identity.data?.public_profile_url
   const key=typeof url==='string'?url.match(/\/freelancers\/(~[a-zA-Z0-9]+)/)?.[1]:null
   let audit:ReturnType<typeof parsePublicContent>|undefined
   if(key)try{audit={...parsePublicContent(await callTool(profile,'find_freelancers','get_profile',{profile_key:key},{priority:'background',signal})),capturedAt:new Date().toISOString()}}catch{/* Own content still saves; missing public sections stay explicitly unavailable. */}
   const {error}=await db.from('bidding_profile_content').upsert({profile_id:job.profileId,...content,...(audit?{audit_sections:audit,employment_text:audit.sections.employment}:{}),fetched_at:new Date().toISOString(),last_attempt_at:new Date().toISOString()},{onConflict:'profile_id'})
   if(error)throw Error('Content could not be saved')
   complete=true
  }else{
   let offset=0
   const pageSize=25
   for(let page=0;page<RANKING_RESULT_LIMIT/pageSize;page++){
    if(page)await new Promise(resolve=>setTimeout(resolve,5000))
    signal.throwIfAborted()
    const parsed=parseRankingPage(await callTool(profile,'find_freelancers','search',{query:job.query!,limit:pageSize,offset,talent_type:'freelancer'},{priority:'background',signal}))
    // The report measures returned slots, so repeat appearances still occupy a slot.
    rows.push(...parsed.items)
    if(!parsed.hasMore||rows.length>=RANKING_RESULT_LIMIT){complete=true;break}
    if(!parsed.items.length||parsed.nextOffset!==offset+parsed.items.length)throw Error('Incomplete pagination')
    offset=parsed.nextOffset
   }
  }
 }catch(error){
  const pause=localRankingPause(error)
  if(job.runId&&job.keywordId&&!rows.length&&pause){
   const deferred=await db.rpc('defer_bidding_ranking',{p_run:job.runId,p_job:job.id,p_reason:pause})
   if(deferred.error)throw Error('Could not save automatic ranking retry')
   return
  }
  message=rankingFailureMessage(error)
 }
 const status=complete?'complete':rows.length?'partial':'failed'
 if(!complete)message??='Search coverage is incomplete. Previous complete results are retained.'
 if(job.runId){
  const {error}=await db.rpc('finish_bidding_ranking',{p_run:job.runId,p_status:status,p_checked:rows.length,p_organic:rows.filter(r=>!r.boosted).length,p_error:message,p_jobs:null,p_results:complete?rankProfiles(job.profiles,rows,true).map(r=>({...r,run_id:job.runId!})):[]})
  if(error)throw Error('Ranking update could not be saved')
  if(complete){
   const batch=await db.from('bidding_visibility_jobs').select('batch_id').eq('id',job.id).single()
   if(batch.error)throw Error('Comparison queue unavailable')
   await queueTopFive(job.runId,job.profileId,job.keywordId!,rows,batch.data.batch_id)
  }
 }
 const {error}=await db.from('bidding_visibility_jobs').update({status,finished_at:new Date().toISOString(),error:message}).eq('id',job.id).eq('status','running')
 if(error)throw Error('Visibility update status unavailable')
}
