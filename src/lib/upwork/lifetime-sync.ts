import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadProfile } from './profiles'
import { mcpTransport } from './transport-mcp'
import { advanceLifetime } from './lifetime-hours'
/** At most one bounded API read per normal worker tick; partial sums are never published. */
export async function syncLifetimeHours() {
  const db=createAdminClient()
  const {data:job,error}=await db.from('up_billing_total_jobs').select('*').eq('status','pending')
    .gt('requested_at',new Date(Date.now()-86400000).toISOString()).order('updated_at').limit(1).maybeSingle()
  if (error) throw new Error('Could not read lifetime-hours queue')
  if (!job) return
  const range=job.pending[0]
  if (!range) return
  try {
    const acting=await loadProfile(job.profile_id)
    const page=await mcpTransport.listTimeReports(acting,{fromDate:range.from,toDate:range.to,contractIds:[job.contract_id],priority:'background'})
    if (page.items.some(i=>i.contractId!==job.contract_id)) throw new Error('Contract filter could not be verified')
    const next=advanceLifetime(job.pending,job.total,page), complete=!next.pending.length
    // Versioned compare-and-swap also protects an interactive restart while a read is in flight.
    const {data:saved,error:saveError}=await db.from('up_billing_total_jobs').update({pending:next.pending,total:next.total,status:complete?'complete':'pending',updated_at:new Date().toISOString()})
      .eq('contract_id',job.contract_id).eq('updated_at',job.updated_at).select('contract_id').maybeSingle()
    if (saveError) throw new Error('Could not save lifetime progress')
    if (complete && saved) {
      const {error:totalError}=await db.from('up_billing_details').upsert({contract_id:job.contract_id,total_hours:next.total,hours_complete:true,fetched_at:new Date().toISOString()})
      if (totalError) throw new Error('Could not publish lifetime total')
    }
  } catch (error) {
    await db.from('up_billing_total_jobs').update({status:'error',updated_at:new Date().toISOString()}).eq('contract_id',job.contract_id).eq('updated_at',job.updated_at)
    throw error
  }
}
