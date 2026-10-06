import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AppShell } from '@/components/app-shell'
import { Notice, PageHead, Panel, buttonClass, inputClass } from '@/components/ui'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { canReadProfileReport, loadProfileReport } from '@/lib/profile-report-data'
import { changeReportAccess } from './actions'
import { reportEmailConfigured } from '@/lib/report-email-config'

const hoursText = (hours: number | null) => hours == null ? 'Data pending' : `${hours} h`
const contractHours = (p: {contract_type: string | null; hours: number | null}) => p.contract_type?.includes('HOURLY') ? hoursText(p.hours) : 'Not applicable'
const dateText = (date: string | null) => date ? new Date(date).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'}) : 'Not provided'
function reportLink(profile = '', view = '', client = '') {
  return `/profile-report?${new URLSearchParams({profile,view,client})}`
}

export default async function ProfileReportPage({searchParams}: {searchParams: Promise<Record<string,string | string[] | undefined>>}) {
  const user = await requireUser()
  if (!await canReadProfileReport(user)) redirect('/?error=forbidden')
  const params = await searchParams
  const pick = (key: string) => typeof params[key] === 'string' ? params[key] as string : ''
  const profile = pick('profile'), view = pick('view'), client = pick('client'), search = pick('search').trim().toLowerCase()
  let data
  try { data = await loadProfileReport() } catch {
    return <AppShell user={user}><PageHead title="Profile report"/><Notice tone="stop">Could not load the complete report. Refresh to try again; unavailable data is not counted as zero.</Notice></AppShell>
  }
  const {profiles,projects,weeks,members,ownership,reporting,execution} = data
  const db = await createClient()
  const access = user.role === 'owner' ? await db.from('profile_report_access').select('user_id') : null
  const grants = new Set(access?.data?.map((g) => g.user_id) ?? [])
  const detail = projects.find((p) => p.contract_id === client)
  const selected = projects.filter((p) => (!profile || p.profileIds.includes(profile))
    && (!search || [p.title,p.clientLabel,p.client_name,p.contract_id].join(' ').toLowerCase().includes(search))
    && (view === 'this' || view === 'last' ? p.newWeek === view : view === 'zero' ? p.zeroHours : view === 'active' || view === 'paused' ? p.status?.toLowerCase() === view : true))
    .sort((a,b) => (b.started_at ?? '').localeCompare(a.started_at ?? '') || a.clientLabel.localeCompare(b.clientLabel))
  const name = (id?: string | null) => members.find((m) => m.id === id)?.full_name || 'Not assigned'
  const owner = detail ? ownership.find((o) => o.contract_id === detail.contract_id) : null
  const worker = members.find((m) => m.id === (owner?.assigned_to ?? (detail?.memberIds.length === 1 ? detail.memberIds[0] : null)))
  const leadId = execution.find((e) => e.contract_id === detail?.contract_id)?.lead_id
    ?? (worker?.role === 'team_lead' ? worker.id : reporting.find((r) => r.user_id === worker?.id)?.lead_id)
  const managerId = owner?.manager_id ?? (worker?.role === 'manager' ? worker.id : reporting.find((r) => r.user_id === leadId)?.manager_id)
  return <AppShell user={user}>
    <PageHead title="Profile report" meta="All connected profiles · selected-user access · report access does not grant client-chat access.">
      <Link href={reportLink()} className={buttonClass()}>Refresh report</Link>
    </PageHead>
    <p className="mb-4 text-sm text-soft">Last completed week: {dateText(weeks.last.start)} – {dateText(weeks.last.end)} (Monday–Sunday, IST). Weekly limits are client billing ceilings, not assigned work hours.</p>
    {user.role === 'owner' && !reportEmailConfigured(process.env) && <div className="mb-4"><Notice tone="warn">Portal alerts are enabled. Email delivery is not configured yet; queued emails will not send until the mail service is enabled.</Notice></div>}
    <div className="mb-6 grid gap-4 lg:grid-cols-2">
      {profiles.map((p) => {
        const items = projects.filter((c) => c.profileIds.includes(p.id)), active = items.filter((c) => c.status === 'ACTIVE'), paused = items.filter((c) => c.status === 'PAUSED')
        const hourly = active.filter((c) => c.contract_type?.includes('HOURLY')), unknown = hourly.filter((c) => c.weekly_hours_limit == null).length
        const limits = Math.round(hourly.reduce((s,c) => s + (c.weekly_hours_limit ?? 0),0) * 100) / 100
        const counts = [['active','Active contracts',active.length],['paused','Paused contracts',paused.length],['this','New this week',items.filter((c) => c.newWeek === 'this').length],['last','New last week',items.filter((c) => c.newWeek === 'last').length],['zero','Active · no hours',items.filter((c) => c.zeroHours).length]] as const
        return <Panel key={p.id} title={p.label}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{counts.map(([key,label,count]) => <Link key={key} href={reportLink(p.id,key)+'#contracts'} className="rounded-lg border border-line p-3 hover:bg-sunk"><span className="block text-xs text-soft">{label}</span><strong className={`text-xl ${key === 'zero' && count ? 'text-stop' : ''}`}>{count}</strong></Link>)}</div>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3"><div><p className="text-xs text-soft">Active hourly limits</p><strong>{limits} h/week</strong>{unknown > 0 && <p className="text-xs text-warn">+ {unknown} unknown limit(s)</p>}</div><div><p className="text-xs text-soft">Actual hours last week</p><strong>{hoursText(p.hours)}</strong></div></div>
        </Panel>
      })}
    </div>
    <Panel title="Active contracts with no hours" hint="Only active hourly contracts that existed before last week, with seven complete verified days at zero. New or incomplete records are not flagged." className="mb-6">
      <Link href={reportLink('','zero')+'#contracts'} className={buttonClass()}>View {projects.filter((p) => p.zeroHours).length} flagged contracts</Link>
      <p className="mt-2 text-sm text-soft">Review with the responsible team before deciding what to do. The portal never closes a contract automatically.</p>
      <p className="mt-2 text-xs text-soft">{projects.filter((p) => p.status === 'ACTIVE' && p.contract_type?.includes('HOURLY') && p.hours == null).length} active hourly contract(s) still await verified contract-level hours. A zero flagged count does not establish that every contract had work.</p>
    </Panel>
    {detail && <div id="client-detail" className="mb-6"><Panel title={detail.clientLabel} action={<Link href={reportLink(profile,view)+'#contracts'} className={buttonClass()}>Close details</Link>}>
      <h3 className="mb-4 font-semibold">{detail.title || 'Untitled contract'}</h3>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">{[
        ['Company / client account',detail.client_name || 'Not provided'],['Contract ID',detail.contract_id],
        ['Profile',profiles.filter((p) => detail.profileIds.includes(p.id)).map((p) => p.label).join(', ') || 'Profile link pending'],
        ['Status',detail.status || 'Unknown'],['Contract type',detail.contract_type || 'Not provided'],['Started',dateText(detail.started_at)],
        ['Weekly limit',detail.weekly_hours_limit == null ? 'Not provided' : `${detail.weekly_hours_limit} hours`],['Last week actual hours',contractHours(detail)],
        ['Hourly rate',detail.hourly_rate == null ? 'Not provided' : `${detail.currency || ''} ${detail.hourly_rate}`],['Assigned member',detail.memberIds.map((id) => name(id)).join(', ') || 'Not assigned'],['Team lead',name(leadId)],['Manager',name(managerId)],
        ['Contract last synced',dateText(detail.fetched_at)],
      ].map(([label,value]) => <div key={label}><dt className="text-soft">{label}</dt><dd className="font-medium">{value}</dd></div>)}</dl>
      <p className="mt-4 text-xs text-soft">This is contract metadata, not a client-chat permission. Missing information stays unavailable; it is never guessed.</p>
    </Panel></div>}
    <div id="contracts" className="scroll-mt-4"><Panel title="Clients and contracts" hint="New labels roll forward automatically each week; contract status is unchanged. Counts refer to contracts, not distinct first-time clients.">
      <form key={`${profile}:${view}:${search}`} className="mb-4 grid gap-3 sm:grid-cols-4" method="get">
        <label className="text-xs text-soft">Profile<select name="profile" defaultValue={profile} className={inputClass()}><option value="">All profiles</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        <label className="text-xs text-soft">Show<select name="view" defaultValue={view} className={inputClass()}>{[['','All contracts'],['active','Active'],['paused','Paused'],['this','New this week'],['last','New last week'],['zero','Active · no hours']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-xs text-soft">Client or project<input name="search" defaultValue={pick('search')} className={inputClass()} placeholder="Search name or contract"/></label><button className={`${buttonClass('primary')} self-end`}>Apply</button>
      </form>
      <p className="mb-3 text-xs text-soft">{selected.length} contracts. {projects.filter((p) => !p.profileIds.length).length} contract(s) have no confirmed profile link. Unknown start dates are excluded from new-contract counts.</p>
      <div className="divide-y divide-line">{selected.map((p) => <Link key={p.contract_id} href={reportLink(profile,view,p.contract_id)+'#client-detail'} className="flex flex-wrap items-center justify-between gap-3 py-4 hover:bg-sunk">
        <div className="min-w-0"><strong className="block">{p.clientLabel}</strong><span className="text-sm text-soft">{p.title}</span><p className="mt-1 text-xs text-soft">{p.status} · {p.contract_type || 'Type pending'}{p.newWeek ? ` · New ${p.newWeek} week` : ''}</p></div>
        <div className="text-right text-sm"><p>Last week: {contractHours(p)}</p>{p.zeroHours && <span className="text-stop">No hours logged · review needed</span>}<p className="text-xs text-soft">View client details →</p></div>
      </Link>)}{!selected.length && <p className="py-6 text-sm text-soft">No contracts match this view.</p>}</div>
    </Panel></div>
    {user.role === 'owner' && <details className="mt-6 rounded-lg border border-line bg-surface p-4"><summary className="cursor-pointer font-semibold">Manage report access</summary>
      <p className="my-3 text-sm text-soft">Owners already have access. Grant selected people read-only reporting across all profiles; this does not change their chat permissions. Changes appear in Activity.</p>
      {access?.error ? <Notice tone="stop">Access list unavailable. Refresh before making changes.</Notice> : members.filter((m) => m.role !== 'owner').sort((a,b) => (a.full_name ?? '').localeCompare(b.full_name ?? '')).map((m) => <form key={m.id} action={changeReportAccess} className="flex items-center justify-between gap-3 border-t border-line py-2">
        <span className="text-sm">{m.full_name || 'Unnamed member'} <span className="text-xs text-soft">· {m.role.replace('_',' ')}</span></span><input type="hidden" name="userId" value={m.id}/><input type="hidden" name="enabled" value={grants.has(m.id) ? 'false' : 'true'}/><button className={buttonClass(grants.has(m.id) ? 'danger' : 'quiet','sm')}>{grants.has(m.id) ? 'Revoke report access' : 'Grant report access'}</button>
      </form>)}
    </details>}
  </AppShell>
}
