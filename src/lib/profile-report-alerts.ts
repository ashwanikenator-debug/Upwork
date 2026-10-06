import 'server-only'
import nodemailer from 'nodemailer'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadProfileReport } from '@/lib/profile-report-data'
import { reportEmailConfigured } from '@/lib/report-email-config'
import { logActivity } from '@/lib/activity'
import { clientEnv } from '@/lib/env'

/** Uses cached, verified data only. Never sends a message to an Upwork client. */
export async function runProfileReportAlerts() {
  const db = createAdminClient(), report = await loadProfileReport()
  const flagged = new Map(report.projects.filter((p) => p.zeroHours).map((p) => [p.contract_id,p]))
  for (const p of flagged.values()) {
    const { error } = await db.rpc('queue_zero_hours_alert',{p_profile:p.profileIds[0],p_contract:p.contract_id,p_week:report.weeks.last.start})
    if (error) throw new Error('Could not queue profile-report alerts')
  }
  if (!reportEmailConfigured(process.env)) return {flagged:flagged.size,email:'not_configured'}
  // A transport error might mean the SMTP server accepted the email. Never auto-retry it.
  // Crashed "sending" rows also require an operator review, not a blind resend.
  const {data:outbox,error} = await db.from('report_email_outbox').select('*').eq('status','pending').order('created_at').limit(3)
  if (error) throw new Error('Could not read the email queue')
  const port = Number(process.env.REPORT_SMTP_PORT || 587)
  const transport = nodemailer.createTransport({host:process.env.REPORT_SMTP_HOST,port,secure:port === 465,
    requireTLS:true,auth:{user:process.env.REPORT_SMTP_USER,pass:process.env.REPORT_SMTP_PASS},
    connectionTimeout:5000,greetingTimeout:5000,socketTimeout:10000,dnsTimeout:5000,
    disableFileAccess:true,disableUrlAccess:true})
  let sent = 0
  try {
    for (const item of outbox ?? []) {
      const {data:claimed,error:claimError} = await db.from('report_email_outbox').update({status:'sending'}).eq('id',item.id).eq('status','pending').select('id').maybeSingle()
      if (claimError || !claimed) continue
      try {
        const current = await loadProfileReport()
        const project = current.projects.find((p) => p.contract_id === item.contract_id && p.zeroHours)
        const {data:eligible,error:recipientError} = await db.rpc('report_email_recipient',{p_contract:item.contract_id,p_user:item.user_id})
        if (recipientError) throw new Error('Recipient verification failed')
        if (!eligible || !project || item.week_start !== current.weeks.last.start) {
          await db.from('report_email_outbox').update({status:'cancelled'}).eq('id',item.id)
          continue
        }
        const {data:recipient,error:userError} = await db.from('app_users').select('email').eq('id',item.user_id).eq('is_active',true).single()
        if (userError || !recipient?.email) throw new Error('Recipient unavailable')
        const link = new URL(`/workload?project=${encodeURIComponent(item.contract_id)}#projects`,clientEnv.NEXT_PUBLIC_APP_URL)
        if (link.protocol !== 'https:') throw new Error('A secure portal URL is required')
        const result = await transport.sendMail({from:process.env.REPORT_SMTP_FROM,to:recipient.email,
          subject:'Review needed: active contract with no hours last week',
          text:`${project.clientLabel}\n${project.title || ''}\n\nThis active hourly contract recorded 0 hours for ${report.weeks.last.start} to ${report.weeks.last.end} (IST).\nPlease review with the responsible team. No contract has been closed automatically.\n\nOpen the portal: ${link.href}\n`,
          messageId:`<report-${item.id}@${link.hostname}>`})
        if (!result.accepted?.length) throw new Error('Email not accepted')
        const {error:saveError} = await db.from('report_email_outbox').update({status:'sent',sent_at:new Date().toISOString()}).eq('id',item.id)
        if (saveError) throw new Error('Delivery state could not be saved')
        sent++
        await logActivity({actorId:null,action:'profile_report.email_accepted',targetType:'contract',targetId:item.contract_id,payload:{recipientId:item.user_id,weekStart:item.week_start}})
      } catch {
        await db.from('report_email_outbox').update({status:'error'}).eq('id',item.id)
        await logActivity({actorId:null,action:'profile_report.email_needs_review',targetType:'contract',targetId:item.contract_id,succeeded:false,error:'Email failed or delivery is uncertain. Manual review required before retry.',payload:{recipientId:item.user_id,weekStart:item.week_start}})
      }
    }
  } finally { transport.close() }
  return {flagged:flagged.size,sent}
}
