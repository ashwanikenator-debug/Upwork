import {createAdminClient} from '@/lib/supabase/admin'
import {topOrganicFive} from '@/lib/profile-benchmarks'
import type {SearchResult} from '@/lib/keyword-rankings'
export async function queueTopFive(runId:string,profileId:string,keywordId:string,rows:SearchResult[],batchId?:string){
 const items=topOrganicFive(rows)
 if(!items.length)return
 const db=createAdminClient()
 const policy=await db.from('bidding_automations').select('enabled').eq('key','competitor_content').single()
 if(policy.error||!policy.data)throw Error('Comparison settings unavailable')
 if(!policy.data.enabled)return
 if(!batchId){
  const batch=await db.from('bidding_visibility_batches').insert({profile_id:profileId,cycle:`comparison:${runId}`,priority_at:new Date().toISOString()}).select('id').single()
  if(batch.error)throw Error('Comparison queue unavailable')
  batchId=batch.data.id
 }
 const saved=await db.from('bidding_benchmarks').upsert({run_id:runId,profile_id:profileId,keyword_id:keywordId,items,status:'pending'},{onConflict:'run_id',ignoreDuplicates:true})
 if(saved.error)throw Error('Could not save comparison candidates')
 const queued=await db.from('bidding_visibility_jobs').upsert(items.map(item=>({batch_id:batchId!,benchmark_key:item.key,benchmark_run_id:runId,status:'queued',automation_key:'competitor_content'})),{onConflict:'benchmark_run_id,benchmark_key',ignoreDuplicates:true})
 if(queued.error)throw Error('Could not queue public snapshots')
}
