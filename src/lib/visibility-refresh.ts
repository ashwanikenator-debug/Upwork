import {createAdminClient} from '@/lib/supabase/admin'
import {loadProfile} from '@/lib/upwork/profiles'
import {callTool} from '@/lib/upwork/mcp-client'
import {parseProfileContent} from '@/lib/profile-content-audit'
import {parseRankingPage,rankProfiles,type SearchResult} from '@/lib/keyword-rankings'

export type VisibilityJob={id:string;profileId:string;ownerId:string;keywordId:string|null;runId:string|null;query:string|null;profiles:{id:string;profileUrl?:string|null}[]}
export type VisibilityBatch={id:string;profile_id:string;requested_by:string|null;cycle:string|null;created_at:string}
export type VisibilityQueueJob={id:string;batch_id:string;keyword_id:string|null;status:string;started_at:string|null;finished_at:string|null;error:string|null}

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
 const rows:SearchResult[]=[],seen=new Set<string>()
 let complete=false,message:string|null=null
 try{
  const profile=await loadProfile(job.profileId,job.ownerId),signal=AbortSignal.timeout(45_000)
  if(!job.keywordId){
   const payload=await callTool(profile,'get_profile','get',{}, {priority:'background',signal})
   const content=parseProfileContent(payload)
   const {error}=await db.from('bidding_profile_content').upsert({profile_id:job.profileId,...content,fetched_at:new Date().toISOString(),last_attempt_at:new Date().toISOString()},{onConflict:'profile_id'})
   if(error)throw Error('Content could not be saved')
   complete=true
  }else{
   let offset=0
   for(let page=0;page<4;page++){
    if(page)await new Promise(resolve=>setTimeout(resolve,5000))
    signal.throwIfAborted()
    const parsed=parseRankingPage(await callTool(profile,'find_freelancers','search',{query:job.query!,limit:25,offset,talent_type:'freelancer'},{priority:'background',signal}))
    for(const item of parsed.items){const key=item.profile_key+':'+item.boosted;if(seen.has(key))throw Error('Repeated search pagination');seen.add(key)}
    rows.push(...parsed.items)
    if(!parsed.hasMore||rows.length>=100){complete=true;break}
    if(!parsed.items.length||parsed.nextOffset!==offset+parsed.items.length)throw Error('Incomplete pagination')
    offset=parsed.nextOffset
   }
  }
 }catch{message='Upwork did not return a complete update. Previous saved data is retained.'}
 const status=complete?'complete':rows.length?'partial':'failed'
 if(!complete)message??='Search coverage is incomplete. Previous complete results are retained.'
 if(job.runId){
  const {error}=await db.rpc('finish_bidding_ranking',{p_run:job.runId,p_status:status,p_checked:rows.length,p_organic:rows.filter(r=>!r.boosted).length,p_error:message,p_jobs:null,p_results:rankProfiles(job.profiles,rows,complete).map(r=>({...r,run_id:job.runId!}))})
  if(error)throw Error('Ranking update could not be saved')
 }
 const {error}=await db.from('bidding_visibility_jobs').update({status,finished_at:new Date().toISOString(),error:message}).eq('id',job.id).eq('status','running')
 if(error)throw Error('Visibility update status unavailable')
}
