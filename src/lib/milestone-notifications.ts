import 'server-only'
import nodemailer from 'nodemailer'
import { createAdminClient } from './supabase/admin'
import { loadProfileReport } from './profile-report-data'
import { loadProfile } from './upwork/profiles'
import { mcpTransport } from './upwork/transport-mcp'
import { milestoneAlertKind } from './milestone-alerts'
import { reportEmailConfigured } from './report-email-config'
import { clientEnv } from './env'

const attempts = new Map<string, number>()
/** At most two budget-limited milestone reads per tick. Never infer completion from silence. */
export async function runMilestoneNotifications() {
  const db = createAdminClient(), report = await loadProfileReport(), now = new Date()
  const projects = report.projects.filter(p => p.status?.toUpperCase()==='ACTIVE' && /FIXED|MILESTONE/i.test(p.contract_type??'') && p.profileIds.length===1 && Date.parse(p.fetched_at)>now.getTime()-86400000)
  const {data:cached,error} = await db.from('up_billing_details').select('*')
  if(error) throw new Error('Milestone cache unavailable')
  const details = new Map((cached??[]).map(d=>[d.contract_id,d]))
  const targets = projects.filter(p => {
    const row=details.get(p.contract_id)
    return (!row?.milestones || Date.parse(row.fetched_at)<now.getTime()-21600000) && (attempts.get(p.contract_id)??0)<now.getTime()-900000
  }).sort((a,b)=>(attempts.get(a.contract_id)??0)-(attempts.get(b.contract_id)??0)).slice(0,2)
  for(const p of targets) {
    attempts.set(p.contract_id,now.getTime())
    try {
      const acting=await loadProfile(p.profileIds[0])
      const milestones=await mcpTransport.listMilestones(acting,p.contract_id,{priority:'background'})
      const row={contract_id:p.contract_id,milestones,fetched_at:new Date().toISOString(),total_hours:null,hours_complete:false}
      const {error:saveError}=await db.from('up_billing_details').upsert(row)
      if(saveError) throw new Error('Milestone save failed')
      details.set(p.contract_id,row)
    } catch { /* No alert from stale or unavailable milestone data. Retry after cooldown. */ }
  }
  for(const p of projects) {
    const row=details.get(p.contract_id)
    if(!row?.milestones || Date.parse(row.fetched_at)<now.getTime()-86400000) continue
    for(const milestone of row.milestones) {
      const kind=milestoneAlertKind(milestone,now)
      if(!kind) continue
      const {error:queueError}=await db.rpc('queue_milestone_notice',{p_contract:p.contract_id,p_milestone:milestone.milestoneId,p_due:milestone.dueAt!,p_kind:kind,
        p_title:kind==='milestone_due'?'Milestone due soon':'Milestone overdue · review needed',
        p_body:`${p.clientLabel} · ${milestone.title||'Milestone'} · Due ${milestone.dueAt!.slice(0,10)}. ${kind==='milestone_due'?'Please review and submit the deliverable.':'No submission is recorded in the latest synced data. Please check with the responsible team; this is not a finding that no work was done.'}`})
      if(queueError) throw new Error('Milestone notification could not be queued')
    }
  }
  if(!reportEmailConfigured(process.env)) return {email:'not_configured'}
  const {data:outbox,error:outboxError}=await db.from('milestone_email_outbox').select('*').eq('status','pending').order('created_at').limit(3)
  if(outboxError) throw new Error('Milestone email queue unavailable')
  const port=Number(process.env.REPORT_SMTP_PORT||587)
  const transport=nodemailer.createTransport({host:process.env.REPORT_SMTP_HOST,port,secure:port===465,requireTLS:true,
    auth:{user:process.env.REPORT_SMTP_USER,pass:process.env.REPORT_SMTP_PASS},connectionTimeout:5000,greetingTimeout:5000,socketTimeout:10000,
    dnsTimeout:5000,disableFileAccess:true,disableUrlAccess:true})
  try {
    for(const item of outbox??[]) {
      const {data:claimed}=await db.from('milestone_email_outbox').update({status:'sending'}).eq('id',item.id).eq('status','pending').select('id').maybeSingle()
      if(!claimed) continue
      try {
        const project=projects.find(p=>p.contract_id===item.contract_id)
        const {data:row}=await db.from('up_billing_details').select('*').eq('contract_id',item.contract_id).maybeSingle()
        const milestone=row?.milestones?.find(m=>m.milestoneId===item.milestone_id)
        const {data:eligible,error:recipientError}=await db.rpc('milestone_notice_recipient',{p_contract:item.contract_id,p_user:item.user_id,p_overdue:item.kind==='milestone_overdue'})
        if(recipientError) throw new Error('Recipient could not be verified')
        if(!project || !eligible || !row || Date.parse(row.fetched_at)<Date.now()-86400000 || !milestone || milestone.dueAt!==item.due_at || milestoneAlertKind(milestone)!==item.kind) {
          await db.from('milestone_email_outbox').update({status:'cancelled'}).eq('id',item.id); continue
        }
        const {data:recipient}=await db.from('app_users').select('email').eq('id',item.user_id).eq('is_active',true).single()
        if(!recipient?.email) throw new Error('Recipient unavailable')
        const link=new URL(`/workload?project=${encodeURIComponent(item.contract_id)}#projects`,clientEnv.NEXT_PUBLIC_APP_URL)
        if(link.protocol!=='https:') throw new Error('Secure portal URL required')
        const result=await transport.sendMail({from:process.env.REPORT_SMTP_FROM,to:recipient.email,
          subject:item.kind==='milestone_due'?'Milestone due soon':'Milestone overdue — please review',
          text:`${project.clientLabel}\n${milestone.title||'Milestone'}\nDue: ${item.due_at.slice(0,10)}\nPlease review the current delivery status with the team. No submission is recorded in the latest synced data; this does not establish that no work was done.\n${link.href}`,
          messageId:`<milestone-${item.id}@${link.hostname}>`})
        if(!result.accepted?.length) throw new Error('Email not accepted')
        const {error:saveError}=await db.from('milestone_email_outbox').update({status:'sent',sent_at:new Date().toISOString()}).eq('id',item.id)
        if(saveError) throw new Error('Delivery state could not be saved')
      } catch { await db.from('milestone_email_outbox').update({status:'error'}).eq('id',item.id) }
    }
  } finally {transport.close()}
  return {email:'checked'}
}
