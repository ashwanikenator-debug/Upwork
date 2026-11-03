'use server'
import {after} from 'next/server'
import {runVisibilityRefresh} from '@/lib/visibility-refresh'
import {revalidatePath} from 'next/cache'
import {z} from 'zod'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {loadProfile} from '@/lib/upwork/profiles'
import {callTool} from '@/lib/upwork/mcp-client'
import {parseDemandPage,countDemand,type DemandJob} from '@/lib/keyword-rankings'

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

export async function manageProfileKeyword(input:{profileId:string;referenceId?:string;action:'add'|'edit'|'delete';id?:string;query?:string;priority?:'primary'|'secondary'}){
 await requireUser({allowBidding:true})
 const parsed=z.object({priority:z.enum(['primary','secondary']).optional(),profileId:z.uuid(),referenceId:z.uuid().optional(),action:z.enum(['add','edit','delete']),id:z.uuid().optional(),query:z.string().max(200).optional()}).safeParse(input)
 if(!parsed.success)return{error:'Check the profile and keyword and try again.'}
 const {profileId,referenceId,action,id,query,priority}=parsed.data,db=await createClient()
 const {data,error}=await db.rpc('manage_profile_keyword_and_queue',{p_profile:profileId,p_action:action,p_keyword:id??null,p_query:query??null,p_priority:priority??null,p_reference:referenceId??null})
 if(error)return{error:error.code==='23505'?'This keyword is already tracked for this profile.':error.code==='22023'?error.message:'Could not save profile keywords. Refresh and try again.'}
 revalidatePath('/bidding/rankings');revalidatePath(`/bidding/rankings/${profileId}`)
 if(data?.state==='queued')after(async()=>{try{await runVisibilityRefresh()}catch{/* Durable queue retries on the next sync tick. */}})
 return{ok:true,id:data?.id,state:data?.state}
}

export async function checkKeyword(input:{keywordId:string;referenceId:string;kind:'ranking'|'demand'}){
 const actor=await requireUser({allowBidding:true})
 const parsed=z.object({keywordId:z.uuid(),referenceId:z.uuid(),kind:z.enum(['ranking','demand'])}).safeParse(input)
 if(!parsed.success)return{error:'Choose a keyword and search account.'}
 const {keywordId,referenceId,kind}=parsed.data,db=await createClient()
 if(kind==='ranking'){
  const request=await db.rpc('request_keyword_ranking',{p_keyword:keywordId,p_reference:referenceId})
  if(request.error||!request.data)return{error:'Could not request this ranking check. Your manager or owner can check connected profiles.'}
  revalidatePath('/bidding/rankings');revalidatePath(`/bidding/rankings/${referenceId}`)
  if(request.data.state==='saved')return{ok:true,note:'Using saved rankings from the last 7 days. No new Upwork search was made. Use Fetch latest content & rankings if you need a fresh check.'}
  after(async()=>{try{await runVisibilityRefresh()}catch{/* Durable job stays available for the next sync tick. */}})
  return{ok:true,note:'Ranking check queued with priority. It runs automatically when request and check budgets allow; repeated clicks reuse the same request.'}
 }
 if(actor.role!=='owner')return{error:'Only a portal owner can run a job-demand check.'}
 const [keyword,options]=await Promise.all([db.from('bidding_ranking_keywords').select('*').eq('id',keywordId).single(),db.rpc('bidding_tracker_options',{})])
 if(keyword.error||options.error||!options.data?.profiles.some(p=>p.id===referenceId&&p.connected))return{error:'Could not load the keyword or connected search account. Refresh and try again.'}
 if(keyword.data.query.split(/\s+/).length>3)return{error:'Job-demand title searches support up to three words. Add a shorter keyword.'}
 const claimed=await db.rpc('start_bidding_ranking',{p_keyword:keywordId,p_reference:referenceId,p_kind:kind})
 if(claimed.error||!claimed.data)return{error:claimed.error?.code==='55000'?claimed.error.message:'Could not start this check. Refresh and try again.'}
 const runId=claimed.data,admin=createAdminClient()
 const run=await admin.from('bidding_ranking_runs').select('*').eq('id',runId).single()
 if(run.error||!run.data)return{error:'Could not load saved check status. Refresh before trying again.'}
 const jobs:DemandJob[]=[],seen=new Set<string>()
 let complete=false,message:string|null=null,checked=0
 try{
  const user=await loadProfile(referenceId,actor.id),signal=AbortSignal.timeout(45_000)
  let cursor:string|undefined
  const cursors=new Set<string>()
  for(let page=0;page<4;page++){
   if(page)await new Promise(resolve=>setTimeout(resolve,5000))
   signal.throwIfAborted()
   const raw=await callTool(user,'find_jobs','search',{title:keyword.data.query,sort:'recency',limit:10,...(cursor?{cursor}:{})},{priority:'background',signal})
   const result=parseDemandPage(raw)
   for(const job of result.jobs){if(seen.has(job.id))throw Error('Job pagination repeated');seen.add(job.id)}
   jobs.push(...result.jobs);checked=jobs.length
   if(!result.hasMore){complete=true;break}
   if(!result.jobs.length||!result.cursor||cursors.has(result.cursor))throw Error('Job pagination incomplete')
   cursor=result.cursor;cursors.add(cursor)
  }
  if(!complete)message='Sample only: checked up to 40 newest matching jobs. Older jobs in this period may be missing.'
 }catch{message='Upwork did not return a complete, verifiable search. Previous complete results are preserved. You can retry later.'}
 const status=complete?'complete':checked?'partial':'failed'
 const {error}=await admin.rpc('finish_bidding_ranking',{p_run:runId,p_status:status,p_checked:checked,p_organic:0,p_error:message,p_jobs:countDemand(jobs,run.data.window_start!,run.data.window_end!),p_results:[]})
 revalidatePath('/bidding/rankings')
 if(error)return{error:'The check could not be saved. Refresh to check its status before retrying.'}
 return status==='failed'?{error:message!}:{ok:true,note:complete?'Check saved.':message!}
}
