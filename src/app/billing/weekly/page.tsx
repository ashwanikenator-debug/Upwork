import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { canReadBilling,loadBilling } from '@/lib/billing-data'
import { billingWeek,validReportWeek,weekDates,dailyActuals,hoursGap,observedLimit,paymentLabel,hasWeeklyPayment,reportPagination } from '@/lib/weekly-report'
import { AppShell } from '@/components/app-shell'
import { PageHead,Panel,Notice,buttonClass,inputClass } from '@/components/ui'
import { HourRecommendation } from '@/components/hour-recommendation'
import { changeBillingAccess,refreshBillingDetail } from './actions'
import { BillingSyncStatus } from '@/components/billing-sync-status'

const hours=(n:number|null)=>n===null?'Pending':`${n} h`
const money=(n:number|null,currency:string|null)=>n===null?'Not provided':`${currency || 'Currency unknown'} ${n.toFixed(2)}`
const date=(v:string)=>new Date(v).toLocaleDateString('en-IN',{timeZone:'UTC',day:'numeric',month:'short'})
const time=(v:string)=>new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})
export default async function WeeklyBillingPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const user=await requireUser()
  if (!await canReadBilling()) redirect('/?error=forbidden')
  const params=await searchParams, pick=(key:string)=>typeof params[key]==='string'?params[key] as string:''
  const now=new Date(), proposed=pick('week'), week=validReportWeek(proposed,now)?proposed:billingWeek(now), dates=weekDates(week)
  const profile=pick('profile'), search=pick('search').trim().toLowerCase(), status=pick('status') || 'ACTIVE', kind=pick('kind'), client=pick('client')
  const view=pick('view')==='summary'?'summary':'daily', coverage=pick('coverage'), size=pick('size')||'25'
  let data
  try {data=await loadBilling(week)} catch {return <AppShell user={user}><PageHead title="Weekly billing"/><Notice tone="stop">Complete billing data could not be loaded. Please refresh. Unavailable hours are not zero.</Notice></AppShell>}
  const {profiles,projects,members,ownership,reporting,execution,days,history,recommendations,access,details}=data
  const name=(id?:string|null)=>members.find(m=>m.id===id)?.full_name || 'Unassigned'
  const roles=(p:typeof projects[number])=>{
    const assignment=ownership.find(o=>o.contract_id===p.contract_id), worker=members.find(m=>m.id===(assignment?.assigned_to ?? p.memberIds[0]))
    const lead=execution.find(e=>e.contract_id===p.contract_id)?.lead_id ?? (worker?.role==='team_lead'?worker.id:reporting.find(r=>r.user_id===worker?.id)?.lead_id)
    const manager=assignment?.manager_id ?? (worker?.role==='manager'?worker.id:reporting.find(r=>r.user_id===lead)?.manager_id)
    return {lead,manager}
  }
  const link=(extras:Record<string,string>={})=>`/billing/weekly?${new URLSearchParams({week,profile,search,status,kind,view,coverage,size,page:pick('page')||'1',...extras})}`
  const filtered=projects.filter(p=>(!profile || p.profileIds.includes(profile)) && (status==='ALL' || p.status===status)
    && (!search || `${p.clientLabel} ${p.title} ${p.contract_id}`.toLowerCase().includes(search))
    && (!kind || (kind==='weekly'?hasWeeklyPayment(p):kind==='hourly'?/HOURLY/i.test(p.contract_type??''):/FIXED|MILESTONE/i.test(p.contract_type??''))))
    .sort((a,b)=>a.clientLabel.localeCompare(b.clientLabel))
  const allRows=filtered.map(p=>{
    const actual=dailyActuals(days,p.profileIds.length===1?p.profileIds[0]:null,p.contract_id,week,now)
    const fresh=Date.parse(p.fetched_at)>=now.getTime()-86400000
    const limit=observedLimit(history,p.contract_id,week,fresh?p.weekly_hours_limit:null,now)
    const hourly=/HOURLY/i.test(p.contract_type??'')
    return {p,actual,limit,hourly,gap:hourly?hoursGap(limit,actual.total):null,recommendation:recommendations.find(r=>r.contract_id===p.contract_id),...roles(p)}
  })
  const rows=allRows.filter(r=>coverage==='pending'?r.hourly && r.actual.total===null:coverage==='ready'?r.hourly && r.actual.total!==null:coverage==='over'?!!r.gap?.over:true)
  const pagination=reportPagination(rows.length,pick('page'),size), visibleRows=rows.slice(pagination.start,pagination.end)
  const hourlyRows=allRows.filter(r=>r.hourly), verifiedRows=hourlyRows.filter(r=>r.actual.total!==null)
  const verifiedTotal=Math.round(verifiedRows.reduce((sum,r)=>sum+r.actual.total!,0)*100)/100
  const lastSync=days.map(d=>d.fetched_at).sort().at(-1)
  const failedDays=data.attempts.filter(a=>a.outcome==='error').length
  const detail=projects.find(p=>p.contract_id===client), cache=details.find(d=>d.contract_id===client), detailRoles=detail?roles(detail):null
  const isCurrent=week===billingWeek(now)
  const ownLeadIds=new Set(reporting.filter(r=>r.manager_id===user.id).map(r=>r.user_id))
  const manageable=members.filter(m=>['team_lead','team_member'].includes(m.role) && (user.role==='owner' || ownLeadIds.has(m.id) || reporting.some(r=>r.user_id===m.id && !!r.lead_id && ownLeadIds.has(r.lead_id)) || access.some(a=>a.user_id===m.id && a.granted_by===user.id)))
  return <AppShell user={user} wide>
    <p className="mb-3 text-xs text-soft"><Link href="/billing" className="underline">Billing</Link> / Weekly billing</p>
    <PageHead title="Weekly billing" meta={`${date(dates[0])} – ${date(dates[6])} · ${isCurrent?'Week to date':'Selected week'} · Upwork billing dates (UTC)`}><Link href={link()} className={buttonClass()}>Refresh view</Link></PageHead>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4 rounded-xl border border-line bg-surface p-4">
      <form method="get" className="flex flex-wrap items-end gap-2"><label className="text-xs text-soft">Week starting Monday<input key={week} name="week" type="date" defaultValue={week} min="2000-01-03" max={billingWeek(now)} step="7" required className={inputClass('mt-1')}/></label>{Object.entries({profile,status,kind,view,size}).map(([key,value])=><input key={key} type="hidden" name={key} value={value}/>)}<button className={buttonClass('primary')}>View week</button></form>
      <div className="flex flex-wrap gap-2"><Link href={link({week:billingWeek(new Date(Date.parse(week+'T00:00:00Z')-7*86400000)),page:'1'})} className={buttonClass()}>← Previous week</Link><Link href={link({week:billingWeek(now),page:'1'})} className={buttonClass()}>This week</Link><Link href={link({week:billingWeek(new Date(now.getTime()-7*86400000)),page:'1'})} className={buttonClass()}>Last week</Link></div>
    </div>
    <div className="mb-5 rounded-xl border border-line bg-surface p-4"><BillingSyncStatus key={week} week={week} pending={verifiedRows.length<hourlyRows.length}/><p className="mt-2 text-xs text-soft">{lastSync?`Latest daily data received: ${time(lastSync)} IST.`:'No daily data received for this week yet.'} {failedDays>0?`${failedDays} profile-days had a failed request; other profiles continue syncing.`:''} Complete days are reused, not fetched on every page view.</p></div>
    {pick('notice')==='detail-unavailable' && <Notice tone="warn">Upwork details could not be refreshed. No unverified totals were substituted.</Notice>}
    {pick('notice')==='lifetime-queued' && <Notice tone="warn">Lifetime hours are being checked in smaller date ranges. The total will appear only after all ranges are complete. Refresh the view to check progress.</Notice>}
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
      ['Matching projects',`${allRows.length}`],['Hours · fully verified projects only',`${verifiedTotal} h`],['Hourly projects ready',`${verifiedRows.length} / ${hourlyRows.length}`],['Hourly projects awaiting data',`${hourlyRows.length-verifiedRows.length}`]
    ].map(([label,value])=><div key={label} className="rounded-xl border border-line bg-surface p-4"><p className="text-xs text-soft">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></div>)}</div>
    <Panel title="Project hours" hint="Actual hours come from Upwork. The gap uses the Upwork contract limit, never the TL’s optional recommendation.">
      <form key={`${week}:${profile}:${status}:${kind}:${search}:${coverage}`} method="get" className="mb-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-6"><input type="hidden" name="week" value={week}/><input type="hidden" name="view" value={view}/><input type="hidden" name="size" value={size}/>
        <label className="text-xs text-soft">Profile<select name="profile" defaultValue={profile} className={inputClass()}><option value="">All profiles</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        <label className="text-xs text-soft">Client / project<input name="search" defaultValue={search} placeholder="Search client or project" className={inputClass()}/></label>
        <label className="text-xs text-soft">Current status<select name="status" defaultValue={status} className={inputClass()}><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option><option value="ALL">All</option></select></label>
        <label className="text-xs text-soft">Payment model<select name="kind" defaultValue={kind} className={inputClass()}><option value="">All types</option><option value="hourly">Hourly (incl. mixed)</option><option value="weekly">Weekly payment</option><option value="milestone">Milestone</option></select></label><label className="text-xs text-soft">Hours data<select name="coverage" defaultValue={coverage} className={inputClass()}><option value="">All data</option><option value="ready">Verified totals</option><option value="pending">Data pending</option><option value="over">Above Upwork limit</option></select></label><button className={`${buttonClass('primary')} self-end`}>Apply filters</button>
      </form>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" aria-label="Report layout">{(['daily','summary'] as const).map(mode=><Link key={mode} href={link({view:mode})} aria-current={view===mode?'page':undefined} className={buttonClass(view===mode?'primary':'quiet','sm')}>{mode==='daily'?'Daily hours':'Compact summary'}</Link>)}</div>
        <p className="text-xs text-soft">{rows.length?`${pagination.start+1}–${pagination.end}`:'0'} of {rows.length} projects · click a client for details</p>
      </div>
      <div role="region" aria-label="Scrollable billing hours" tabIndex={0} className="max-h-[65vh] overflow-auto rounded-lg border border-line focus:outline-action"><table className={`w-full ${view==='daily'?'min-w-[1100px]':'min-w-[750px]'} border-separate border-spacing-0 text-left text-sm`}><caption className="sr-only">Daily project hours for the week starting {week}. Values with ≥ are partial and excluded from totals.</caption><thead className="sticky top-0 z-20 bg-sunk text-soft"><tr>
        <th scope="col" className="sticky left-0 z-30 w-64 min-w-60 border-b border-line bg-sunk px-4 py-3 text-xs font-medium">Client / profile</th>
        {view==='daily' && dates.map(d=><th key={d} scope="col" className="whitespace-nowrap border-b border-line bg-sunk px-2 py-3 text-right text-xs font-medium"><span className="block">{new Date(d+'T00:00:00Z').toLocaleDateString('en-IN',{timeZone:'UTC',weekday:'short'})}</span><span className="font-normal text-faint">{date(d)}</span></th>)}
        {[isCurrent?'Total to date':'Weekly total',isCurrent?'Upwork limit':'Observed limit*','Gap',...(view==='summary'?['Team']:[])].map(h=><th key={h} scope="col" className="whitespace-nowrap border-b border-line bg-sunk px-3 py-3 text-xs font-medium">{h}</th>)}
      </tr></thead>
        <tbody>{visibleRows.map(({p,actual,limit,hourly,gap,recommendation,lead,manager})=><tr key={p.contract_id} className="group bg-surface hover:bg-sunk">
          <th scope="row" className="sticky left-0 z-10 max-w-64 border-b border-r border-line bg-surface px-4 py-3 text-left font-normal group-hover:bg-sunk"><Link href={link({client:p.contract_id})+'#detail'} className="block truncate font-semibold text-action hover:underline" title={p.clientLabel}>{p.clientLabel}</Link><p className="mt-1 truncate text-xs text-soft" title={p.title??''}>{p.title}</p><p className="mt-1 truncate text-xs text-soft">{profiles.filter(x=>p.profileIds.includes(x.id)).map(x=>x.label).join(', ') || 'Profile link pending'}</p><span className="text-[10px] text-faint">{paymentLabel(p)} · {p.status}</span>{recommendation && limit!==null && recommendation.hours>limit && <p className="mt-1 text-xs font-medium text-stop">TL recommendation above limit</p>}</th>
          {view==='daily' && actual.days.map(d=><td key={d.date} className={`border-b border-line px-2 py-3 text-right tabular-nums ${d.hours===null?'text-soft':''}`} title={!hourly?'Not hourly':d.future?'Future day':d.partialHours!==null?'Partial Upwork response: at least these hours; not a complete daily total':d.hours===null?'Awaiting verified Upwork data':''}>{!hourly?'—':d.future?'—':d.hours!==null?d.hours:d.partialHours!==null?<span className="text-warn">≥{d.partialHours}</span>:<span className="text-[11px] text-faint">Pending</span>}</td>)}
          <td className="border-b border-line px-3 py-3 tabular-nums"><strong>{hourly?hours(actual.total):'Not hourly'}</strong>{hourly && actual.total===null && <p className="mt-1 whitespace-nowrap text-[11px] text-soft">{actual.verifiedDays}/{actual.elapsedDays} days verified</p>}{hasWeeklyPayment(p) && <p className="mt-1 text-xs text-soft">Weekly pay: {money(p.weekly_charge_amount,p.currency)}</p>}</td>
          <td className="border-b border-line px-3 py-3 tabular-nums">{hourly?limit===null?'Unknown':hours(limit):'—'}</td>
          <td className={`border-b border-line px-3 py-3 tabular-nums ${gap?.over?'font-semibold text-stop':''}`}>{!hourly?'—':gap?gap.over?<>{gap.over} h<p className="text-[11px]">over limit</p></>:<>{gap.remaining} h<p className="text-[11px] text-soft">remaining</p></>:'Unavailable'}</td>
          {view==='summary' && <td className="border-b border-line px-3 py-3 text-xs"><p>Manager: {name(manager)}</p><p className="mt-1">TL: {name(lead)}</p><p className="mt-1 text-soft">Primary: {p.memberIds.map(id=>name(id)).join(', ')||'Unassigned'}</p></td>}
        </tr>)}</tbody></table>{!rows.length && <p className="p-5 text-sm text-soft">No projects match these filters. <Link href={link({search:'',profile:'',coverage:'',page:'1'})} className="underline">Clear filters</Link></p>}</div>
      <nav aria-label="Billing pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex items-center gap-2"><span className="text-xs text-soft">Per page</span>{[10,25,50].map(n=><Link key={n} href={link({size:String(n),page:'1'})} aria-current={pagination.size===n?'page':undefined} className={buttonClass(pagination.size===n?'primary':'quiet','sm')}>{n}</Link>)}</div>
        <div className="flex items-center gap-3">{pagination.page>1 && <Link href={link({page:String(pagination.page-1)})} className={buttonClass('quiet','sm')}>Previous</Link>}<span>Page {pagination.page} of {pagination.pages}</span>{pagination.page<pagination.pages && <Link href={link({page:String(pagination.page+1)})} className={buttonClass('quiet','sm')}>Next</Link>}</div>
      </nav>
      <p className="mt-3 text-xs text-soft">Pending is not zero. ≥ means a partial response; these values are excluded from weekly totals and gaps. Today’s hours are provisional. Historical limits are observations, not verified effective dates. Current status and team are shown even for older weeks.</p>
      <details className="mt-3 text-xs text-soft"><summary className="cursor-pointer">Saved data & refresh policy</summary><p className="mt-2">Synced days are reused for up to 24 hours under Upwork’s API terms. Current and previous weeks refresh automatically; opening an older week queues missing data. Permanent API history requires Upwork’s permission and is not enabled. A failed refresh does not erase a still-valid complete day.</p></details>
      <p className="mt-2 text-xs text-soft">Fixed weekly payment may coexist with hourly billing. Zero tracked hours alone do not indicate unpaid or inactive work on those contracts.</p>
    </Panel>
    {detail && <section id="detail" className="mt-6 scroll-mt-4"><Panel title={detail.clientLabel} action={<Link href={link({client:''})} className={buttonClass()}>Close</Link>}>
      <p className="mb-4 text-sm text-soft">{detail.title} · {paymentLabel(detail)} · {detail.status}</p>
      <div className="mb-4 grid gap-3 rounded-lg bg-sunk p-3 text-sm sm:grid-cols-3"><p>Manager: <strong>{name(detailRoles?.manager)}</strong></p><p>Team lead: <strong>{name(detailRoles?.lead)}</strong></p><p>Primary: <strong>{detail.memberIds.map(id=>name(id)).join(', ')||'Unassigned'}</strong></p></div>
      {data.totalJobs.find(j=>j.contract_id===client)?.status==='pending' && <p className="mb-3 text-sm text-warn">Lifetime-hours backfill in progress. Partial totals are not shown.</p>}
      {data.totalJobs.find(j=>j.contract_id===client)?.status==='error' && <p className="mb-3 text-sm text-warn">Lifetime-hours backfill could not finish. Refresh details to retry; no partial total is treated as complete.</p>}
      <dl className="grid gap-4 text-sm sm:grid-cols-3"><div><dt className="text-soft">All-time project hours</dt><dd className="font-semibold">{cache?.hours_complete?hours(cache.total_hours):'Unavailable until a complete total is returned'}</dd></div><div><dt className="text-soft">Current weekly payment</dt><dd className="font-semibold">{money(detail.weekly_charge_amount,detail.currency)}</dd></div><div><dt className="text-soft">Hourly rate</dt><dd className="font-semibold">{money(detail.hourly_rate,detail.currency)}</dd></div></dl>
      <form action={refreshBillingDetail} className="my-4"><input type="hidden" name="contract" value={detail.contract_id}/><input type="hidden" name="week" value={week}/><button disabled={detail.profileIds.length!==1} className={buttonClass()}>Refresh lifetime / milestone details</button><p className="mt-2 text-xs text-soft">Read-only Upwork request. Truncated totals stay unavailable; no charges or client messages are sent. {cache?`Last checked: ${time(cache.fetched_at)} IST.`:''}</p></form>
      {/FIXED|MILESTONE/i.test(detail.contract_type??'') && <div className="mt-4"><h3 className="font-semibold">Milestones {cache?.milestones?`· ${cache.milestones.length} returned`:''}</h3>{cache?.milestones?<div className="divide-y divide-line">{cache.milestones.map(m=><div key={m.milestoneId} className="grid gap-2 py-3 text-sm sm:grid-cols-4"><span>{m.title || 'Milestone'}<span className="block text-xs text-soft">{m.stateLabel || m.state}</span></span><span>Funded: {money(m.fundedAmount,m.currency)}</span><span>Paid: {money(m.paidAmount,m.currency)}</span><span>Due: {m.dueAt?date(m.dueAt):'Not provided'}</span></div>)}{!cache.milestones.length && <p className="py-3 text-sm text-soft">No milestones returned by Upwork.</p>}</div>:<p className="my-3 text-sm text-soft">Use Refresh details to load milestones. Payment is not inferred from status.</p>}</div>}
      <details className="mt-4 rounded-lg border border-line p-3" open><summary className="cursor-pointer text-sm font-semibold">Weekly limit history</summary><p className="my-2 text-xs text-soft">These are sync observation times (IST). The actual change time and person who changed it are not supplied. Tracking starts with the baseline; earlier changes are unknown.</p><ul className="space-y-2 text-sm">{history.filter(h=>h.contract_id===detail.contract_id).map(h=><li key={h.id}>{h.baseline?`Initial observed limit: ${h.new_limit} h`:`${h.old_limit} h → ${h.new_limit} h`} <span className="text-xs text-soft">· Detected {time(h.observed_at)}</span></li>)}</ul></details>
      <details className="mt-3 rounded-lg border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">TL recommendation history · selected week</summary>{recommendations.filter(r=>r.contract_id===detail.contract_id).map(r=><div key={r.id} className="border-b border-line py-3 text-sm"><strong>{r.hours} h</strong> · {name(r.author_id)} · {time(r.created_at)}<p className="mt-1 whitespace-pre-wrap text-soft">{r.reason}</p></div>)}</details>
      {isCurrent && user.role==='team_lead' && detailRoles?.lead===user.id && detail.status==='ACTIVE' && /HOURLY/i.test(detail.contract_type??'') && <HourRecommendation contract={detail.contract_id} limit={detail.weekly_hours_limit}/>}
    </Panel></section>}
    {['owner','manager'].includes(user.role) && <details className="mt-6 rounded-xl border border-line bg-surface p-4"><summary className="cursor-pointer font-semibold">Manage billing access</summary><p className="my-3 text-sm text-soft">Owners and managers already have access. Grant selected team leads/members billing across all profiles, not chat access. Managers can grant only within their reporting team. Grants are rechecked when team membership changes.</p>
      {manageable.map(m=>{const granted=access.some(a=>a.user_id===m.id);return <form key={m.id} action={changeBillingAccess} className="flex items-center justify-between gap-3 border-t border-line py-3"><span className="text-sm">{m.full_name} · {m.role.replace('_',' ')}</span><input type="hidden" name="user" value={m.id}/><input type="hidden" name="enabled" value={granted?'false':'true'}/><button className={buttonClass(granted?'danger':'quiet','sm')}>{granted?'Revoke billing access':'Grant billing access'}</button></form>})}
    </details>}
  </AppShell>
}
