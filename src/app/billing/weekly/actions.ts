'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireUser } from '@/lib/auth'
import { canReadBilling } from '@/lib/billing-data'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadProfileReport } from '@/lib/profile-report-data'
import { validReportWeek, billingWeek } from '@/lib/weekly-report'
import { loadProfile } from '@/lib/upwork/profiles'
import { mcpTransport } from '@/lib/upwork/transport-mcp'
import { roundedHours } from '@/lib/upwork/timesheets'

export async function requestBillingWeek(form: FormData) {
  await requireUser()
  if (!await canReadBilling()) throw new Error('Billing access required')
  const week=String(form.get('week') ?? '')
  if (!validReportWeek(week)) throw new Error('Select a Monday on or before this week')
  const {error}=await createAdminClient().from('report_week_requests').upsert({week_start:week,requested_at:new Date().toISOString()})
  if (error) throw new Error('Could not queue the selected week')
  revalidatePath('/billing/weekly')
  redirect(`/billing/weekly?${new URLSearchParams({week,notice:'queued'})}`)
}
/** Queue metadata only; data is fetched by the budget-limited worker, not per page load. */
export async function queueBillingWeek(week:string) {
  await requireUser()
  if(!await canReadBilling()) return {error:'Billing access required'}
  if(!validReportWeek(week)) return {error:'Select a valid reporting week'}
  const db=createAdminClient()
  const {data,error}=await db.from('report_week_requests').select('requested_at').eq('week_start',week).maybeSingle()
  if(error) return {error:'Could not read sync queue'}
  if(data && Date.parse(data.requested_at)>Date.now()-3600000) return {ok:true}
  const {error:saveError}=await db.from('report_week_requests').upsert({week_start:week,requested_at:new Date().toISOString()})
  return saveError?{error:'Could not queue sync; please retry'}:{ok:true}
}
export async function changeBillingAccess(form: FormData) {
  const user=await requireUser()
  if (!['owner','manager'].includes(user.role)) throw new Error('Only owners and managers manage billing access')
  const id=z.uuid().parse(form.get('user')), enabled=z.enum(['true','false']).parse(form.get('enabled'))==='true'
  const {error}=await (await createClient()).rpc('set_billing_report_access',{p_user:id,p_enabled:enabled})
  if (error) throw new Error('Could not save access. Choose an active member of your reporting team.')
  revalidatePath('/billing/weekly'); revalidatePath('/','layout')
}
export async function recommendHours(input: unknown) {
  const user=await requireUser()
  if (user.role!=='team_lead') return {error:'Only the responsible team lead can recommend hours.'}
  const v=z.object({contract:z.string().min(1).max(200),hours:z.number().finite().min(0).max(168),reason:z.string().trim().min(1).max(2000)}).safeParse(input)
  if (!v.success) return {error:'Enter 0–168 recommended hours and a reason.'}
  const {error}=await (await createClient()).rpc('recommend_project_hours',{p_contract:v.data.contract,p_week:billingWeek(),p_hours:v.data.hours,p_reason:v.data.reason})
  if (error) return {error:'Could not save. You must be the current responsible TL for a synced active hourly contract.'}
  revalidatePath('/billing/weekly'); revalidatePath('/workload'); revalidatePath('/activity')
  return {ok:true}
}
export async function refreshBillingDetail(form: FormData) {
  const user=await requireUser()
  if (!await canReadBilling()) throw new Error('Billing access required')
  const contract=z.string().min(1).max(200).parse(form.get('contract'))
  const week=String(form.get('week') ?? billingWeek())
  if (!validReportWeek(week)) throw new Error('Invalid week')
  const report=await loadProfileReport(), project=report.projects.find(p=>p.contract_id===contract)
  if (!project || project.profileIds.length!==1) throw new Error('Contract needs one confirmed connected profile')
  const db=createAdminClient(), now=new Date()
  const {data:job}=await db.from('up_billing_total_jobs').select('status').eq('contract_id',contract).gt('requested_at',new Date(now.getTime()-86400000).toISOString()).maybeSingle()
  if (job?.status==='pending') redirect(`/billing/weekly?${new URLSearchParams({week,client:contract,notice:'lifetime-queued'})}#detail`)
  const {data:cached}=await db.from('up_billing_details').select('fetched_at').eq('contract_id',contract).maybeSingle()
  if (job?.status!=='error' && cached && Date.parse(cached.fetched_at)>now.getTime()-300000) redirect(`/billing/weekly?${new URLSearchParams({week,client:contract})}#detail`)
  let notice='detail-refreshed'
  try {
    const acting={...await loadProfile(project.profileIds[0]),actorId:user.id}
    const row: {contract_id:string;fetched_at:string;total_hours:number|null;hours_complete:boolean;milestones:Awaited<ReturnType<typeof mcpTransport.listMilestones>>|null} = {contract_id:contract,fetched_at:now.toISOString(),total_hours:null,hours_complete:false,milestones:null}
    if (/HOURLY/i.test(project.contract_type ?? '') && project.started_at) {
      const from=new Date(project.started_at).toISOString().slice(0,10), to=now.toISOString().slice(0,10)
      const page=await mcpTransport.listTimeReports(acting,{fromDate:from,toDate:to,contractIds:[contract],priority:'interactive'})
      row.hours_complete=!page.hasNextPage && page.items.length===page.totalCount && page.items.every(i=>i.contractId===contract && i.dateWorkedOn>=from && i.dateWorkedOn<=to)
      if (row.hours_complete) row.total_hours=roundedHours(page.items.reduce((sum,i)=>sum+i.totalHoursWorked,0))
      else {
        const {error:queueError}=await db.from('up_billing_total_jobs').upsert({contract_id:contract,profile_id:project.profileIds[0],pending:[{from,to}],total:0,status:'pending',requested_at:now.toISOString(),updated_at:now.toISOString()})
        if (queueError) throw new Error('Could not queue lifetime backfill')
        notice='lifetime-queued'
      }
    } else if (/FIXED|MILESTONE/i.test(project.contract_type ?? '')) row.milestones=await mcpTransport.listMilestones(acting,contract)
    const {error}=await db.from('up_billing_details').upsert(row)
    if (error) throw new Error('Could not store details')
  } catch {notice='detail-unavailable'}
  revalidatePath('/billing/weekly')
  redirect(`/billing/weekly?${new URLSearchParams({week,client:contract,notice})}#detail`)
}
