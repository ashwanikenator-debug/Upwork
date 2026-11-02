'use server'
import {queueTopFive} from '@/lib/profile-benchmark-store'
import {revalidatePath} from 'next/cache'
import {z} from 'zod'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {loadProfile} from '@/lib/upwork/profiles'
import {callTool} from '@/lib/upwork/mcp-client'
import {parseRankingPage,rankProfiles,parseDemandPage,countDemand,type SearchResult,type DemandJob} from '@/lib/keyword-rankings'

export async function manageRankingKeyword(input:{action:'add'|'edit'|'delete';id?:string;query?:string}){
 const user=await requireUser({allowBidding:true})
 if(user.role!=='owner')return{error:'Only portal owners can manage this dashboard.'}
 const parsed=z.object({action:z.enum(['add','edit','delete']),id:z.uuid().optional(),query:z.string().max(200).optional()}).safeParse(input)
 if(!parsed.success)return{error:'Check the keyword and try again.'}
 const {action,id,query}=parsed.data
 if(action!=='add'&&!id)return{error:'Choose a keyword to change.'}
 const db=await createClient()
 const {data,error}=await db.rpc('manage_bidding_keyword',{p_action:action,p_keyword:id??null,p_query:query??null})
 if(error)return{error:error.code==='23505'?'This keyword is already tracked.':error.code==='22023'?error.message:'Could not save keyword changes. Refresh and try again.'}
 revalidatePath('/bidding/rankings');return{ok:true,id:data}
}

export async function manageProfileKeyword(input:{profileId:string;action:'add'|'edit'|'delete';id?:string;query?:string;priority?:'primary'|'secondary'}){
 await requireUser({allowBidding:true})
 const parsed=z.object({priority:z.enum(['primary','secondary']).optional(),profileId:z.uuid(),action:z.enum(['add','edit','delete']),id:z.uuid().optional(),query:z.string().max(200).optional()}).safeParse(input)
 if(!parsed.success)return{error:'Check the profile and keyword and try again.'}
 const {profileId,action,id,query,priority}=parsed.data,db=await createClient()
 const {data,error}=await db.rpc('manage_profile_keyword',{p_profile:profileId,p_action:action,p_keyword:id??null,p_query:query??null,p_priority:priority??null})
 if(error)return{error:error.code==='23505'?'This keyword is already tracked for this profile.':error.code==='22023'?error.message:'Could not save profile keywords. Refresh and try again.'}
 revalidatePath('/bidding/rankings');revalidatePath(`/bidding/rankings/${profileId}`)
 return{ok:true,id:data}
}

export async function checkKeyword(input:{keywordId:string;referenceId:string;kind:'ranking'|'demand'}){
 const actor=await requireUser({allowBidding:true})
 const parsed=z.object({keywordId:z.uuid(),referenceId:z.uuid(),kind:z.enum(['ranking','demand'])}).safeParse(input)
 if(!parsed.success)return{error:'Choose a keyword and search account.'}
 const {keywordId,referenceId,kind}=parsed.data,db=await createClient()
 if(actor.role!=='owner'){
  const permission=await db.rpc('can_manage_profile_keywords',{p_profile:referenceId})
  if(kind!=='ranking'||permission.error||!permission.data)return{error:'Only your profile’s bidding manager or a portal owner can run this check.'}
 }
 const [keyword,options]=await Promise.all([db.from('bidding_ranking_keywords').select('*').eq('id',keywordId).single(),db.rpc('bidding_tracker_options',{})])
 if(keyword.error||options.error||!options.data?.profiles.some(p=>p.id===referenceId&&p.connected))return{error:'Could not load the keyword or connected search account. Refresh and try again.'}
 if(kind==='demand'&&keyword.data.query.split(/\s+/).length>3)return{error:'Job-demand title searches support up to three words. Add a shorter keyword.'}
 const claimed=await db.rpc('start_bidding_ranking',{p_keyword:keywordId,p_reference:referenceId,p_kind:kind})
 if(claimed.error||!claimed.data)return{error:claimed.error?.code==='55000'?claimed.error.message:'Could not start this check. Refresh and try again.'}
 const runId=claimed.data,admin=createAdminClient()
 const run=await admin.from('bidding_ranking_runs').select('*').eq('id',runId).single()
 if(run.error||!run.data)return{error:'Could not load saved check status. Refresh before trying again.'}
 if(kind==='ranking'&&run.data.status!=='running'){
  revalidatePath('/bidding/rankings');revalidatePath(`/bidding/rankings/${referenceId}`)
  return{ok:true,note:'Using saved rankings from the last 7 days. No new Upwork search was made. Use Fetch latest content & rankings if you need a fresh check.'}
 }
 const rows:SearchResult[]=[],jobs:DemandJob[]=[],seen=new Set<string>()
 let complete=false,message:string|null=null,checked=0
 try{
  if(run.error)throw Error('Check context unavailable')
  const user=await loadProfile(referenceId,actor.id),signal=AbortSignal.timeout(45_000)
  let offset=0,cursor:string|undefined
  const cursors=new Set<string>()
  for(let page=0;page<4;page++){
   if(page)await new Promise(resolve=>setTimeout(resolve,5000))
   signal.throwIfAborted()
   if(kind==='ranking'){
    const raw=await callTool(user,'find_freelancers','search',{query:keyword.data.query,limit:25,offset,talent_type:'freelancer'},{priority:'background',signal})
    const result=parseRankingPage(raw)
    // A repeated organic (or paid) identity means pagination is unstable.
    // Do not compress pages and turn the resulting offsets into fake ranks.
    for(const item of result.items){const key=item.profile_key+':'+item.boosted;if(seen.has(key))throw Error('Search pagination repeated');seen.add(key)}
    rows.push(...result.items);checked=rows.length
    if(!result.hasMore||checked>=100){complete=true;break}
    if(!result.items.length||result.nextOffset!==offset+result.items.length)throw Error('Search pagination incomplete')
    offset=result.nextOffset
   }else{
    const raw=await callTool(user,'find_jobs','search',{title:keyword.data.query,sort:'recency',limit:10,...(cursor?{cursor}:{})},{priority:'background',signal})
    const result=parseDemandPage(raw)
    for(const job of result.jobs){if(seen.has(job.id))throw Error('Job pagination repeated');seen.add(job.id)}
    jobs.push(...result.jobs);checked=jobs.length
    // Scan to exhaustion rather than assume created-date ordering also orders
    // published dates. The bounded sample remains explicitly partial.
    if(!result.hasMore){complete=true;break}
    if(!result.jobs.length||!result.cursor||cursors.has(result.cursor))throw Error('Job pagination incomplete')
    cursor=result.cursor;cursors.add(cursor)
   }
  }
  if(!complete)message=kind==='demand'?'Sample only: checked up to 40 newest matching jobs. Older jobs in this period may be missing.':'Search coverage is incomplete.'
 }catch{
  message='Upwork did not return a complete, verifiable search. Previous complete results are preserved. You can retry later.'
 }
 const status=complete?'complete':checked?'partial':'failed'
 const results=kind==='ranking'?rankProfiles(options.data!.profiles,rows,complete).map(r=>({...r,run_id:runId})):[]
 const {error}=await admin.rpc('finish_bidding_ranking',{p_run:runId,p_status:status,p_checked:checked,p_organic:rows.filter(r=>!r.boosted).length,p_error:message,p_jobs:kind==='demand'&&run.data?countDemand(jobs,run.data.window_start!,run.data.window_end!):null,p_results:results})
 revalidatePath('/bidding/rankings')
 if(error)return{error:'The check could not be saved. Refresh to check its status before retrying.'}
 if(kind==='ranking'&&rows.length)try{await queueTopFive(runId,referenceId,keywordId,rows)}catch{return{ok:true,note:'Ranking saved, but comparison snapshots could not be queued. Use Fetch latest to retry.'}}
 return status==='failed'?{error:message!}:{ok:true,note:complete?'Check saved.':message!}
}
