import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, loadProfileReport } from '@/lib/profile-report-data'
export async function canReadBilling() {
  const db = await createClient()
  const {data,error} = await db.rpc('can_read_billing')
  return !error && data === true
}
/** Server-internal. Caller must enforce canReadBilling before using the admin client. */
export async function loadBilling(week: string) {
  const db=createAdminClient(), report=await loadProfileReport()
  const [days,history,recommendations,access,details,totalJobs,attempts] = await Promise.all([
    allRows((a,b) => db.from('up_profile_weekly_hours_days').select('*').eq('week_start',week).order('profile_id').order('work_date').range(a,b)),
    allRows((a,b) => db.from('contract_limit_observations').select('*').order('id',{ascending:false}).range(a,b)),
    allRows((a,b) => db.from('project_hour_recommendations').select('*').eq('week_start',week).order('id',{ascending:false}).range(a,b)),
    allRows((a,b) => db.from('billing_report_access').select('*').order('user_id').range(a,b)),
    allRows((a,b) => db.from('up_billing_details').select('*').gt('fetched_at',new Date(Date.now()-86400000).toISOString()).order('contract_id').range(a,b)),
    allRows((a,b) => db.from('up_billing_total_jobs').select('*').gt('requested_at',new Date(Date.now()-86400000).toISOString()).order('contract_id').range(a,b)),
    allRows((a,b) => db.from('billing_sync_attempts').select('*').gte('work_date',week).lte('work_date',new Date(Date.parse(week+'T00:00:00Z')+6*86400000).toISOString().slice(0,10)).order('profile_id').order('work_date').range(a,b)),
  ])
  return {...report,days,history,recommendations,access,details,totalJobs,attempts}
}
