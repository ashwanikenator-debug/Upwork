import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { canReadBilling,loadBilling } from '@/lib/billing-data'
import { billingWeek,validReportWeek,weekDates,dailyActuals,hoursGap,observedLimit,paymentLabel,hasWeeklyPayment } from '@/lib/weekly-report'
import { AppShell } from '@/components/app-shell'
import { PageHead,Panel,Notice,buttonClass,inputClass } from '@/components/ui'
import { HourRecommendation } from '@/components/hour-recommendation'
import { requestBillingWeek,changeBillingAccess,refreshBillingDetail } from './actions'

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
  const link=(extras:Record<string,string>={})=>`/billing/weekly?${new URLSearchParams({week,profile,search,status,kind,...extras})}`
  const filtered=projects.filter(p=>(!profile || p.profileIds.includes(profile)) && (status==='ALL' || p.status===status)
    && (!search || `${p.clientLabel} ${p.title} ${p.contract_id}`.toLowerCase().includes(search))
    && (!kind || (kind==='weekly'?hasWeeklyPayment(p):kind==='hourly'?/HOURLY/i.test(p.contract_type??''):/FIXED|MILESTONE/i.test(p.contract_type??''))))
    .sort((a,b)=>a.clientLabel.localeCompare(b.clientLabel))
  const rows=filtered.map(p=>{
    const actual=dailyActuals(days,p.profileIds.length===1?p.profileIds[0]:null,p.contract_id,week,now)
    const fresh=Date.parse(p.fetched_at)>=now.getTime()-86400000
    const limit=observedLimit(history,p.contract_id,week,fresh?p.weekly_hours_limit:null,now)
    const hourly=/HOURLY/i.test(p.contract_type??'')
    return {p,actual,limit,hourly,gap:hourly?hoursGap(limit,actual.total):null,recommendation:recommendations.find(r=>r.contract_id===p.contract_id),...roles(p)}
  })
  const detail=projects.find(p=>p.contract_id===client), cache=details.find(d=>d.contract_id===client), detailRoles=detail?roles(detail):null
  const isCurrent=week===billingWeek(now)
  const ownLeadIds=new Set(reporting.filter(r=>r.manager_id===user.id).map(r=>r.user_id))
  const manageable=members.filter(m=>['team_lead','team_member'].includes(m.role) && (user.role==='owner' || ownLeadIds.has(m.id) || reporting.some(r=>r.user_id===m.id && !!r.lead_id && ownLeadIds.has(r.lead_id)) || access.some(a=>a.user_id===m.id && a.granted_by===user.id)))
  return <AppShell user={user}>
    <p className="mb-3 text-xs text-soft"><Link href="/billing" className="underline">Billing</Link> / Weekly billing</p>
    <PageHead title="Weekly billing" meta={`${date(dates[0])} – ${date(dates[6])} · ${isCurrent?'Week to date':'Selected week'} · Upwork billing dates (UTC)`}><Link href={link()} className={buttonClass()}>Refresh view</Link></PageHead>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4 rounded-xl border border-line bg-surface p-4">
      <form action={requestBillingWeek} className="flex flex-wrap items-end gap-2"><label className="text-xs text-soft">Week starting Monday<input key={week} name="week" type="date" defaultValue={week} min="2000-01-03" max={billingWeek(now)} required className={inputClass('mt-1')}/></label><button className={buttonClass('primary')}>Load week</button></form>
      <div className="flex gap-2"><Link href={link({week:billingWeek(now)})} className={buttonClass()}>This week</Link><Link href={link({week:billingWeek(new Date(now.getTime()-7*86400000))})} className={buttonClass()}>Last week</Link></div>
    </div>
    {pick('notice')==='queued' && <div className="mb-4"><Notice tone="warn">Selected week queued for the rate-limited Upwork sync. Refresh the view as daily cells fill. Older weeks are fetched again; raw time reports are not retained beyond the existing 24-hour cache.</Notice></div>}
    {pick('notice')==='detail-unavailable' && <Notice tone="warn">Upwork details could not be refreshed. No unverified totals were substituted.</Notice>}
    {pick('notice')==='lifetime-queued' && <Notice tone="warn">Lifetime hours are being checked in smaller date ranges. The total will appear only after all ranges are complete. Refresh the view to check progress.</Notice>}
    <div className="mb-5 grid gap-3 sm:grid-cols-3">{[
      ['Projects in this view',`${rows.length}`],['Verified hourly totals',`${rows.filter(r=>r.hourly && r.actual.total!==null).length} / ${rows.filter(r=>r.hourly).length}`],['TL recommendations above limit',`${rows.filter(r=>r.recommendation && r.limit!==null && r.recommendation.hours>r.limit).length}`]
    ].map(([label,value])=><div key={label} className="rounded-xl border border-line bg-surface p-4"><p className="text-xs text-soft">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></div>)}</div>
    <Panel title="Project hours" hint="Actual hours come from Upwork. The gap uses the Upwork contract limit, never the TL’s optional recommendation.">
      <form key={`${week}:${profile}:${status}:${kind}:${search}`} method="get" className="mb-4 grid gap-3 sm:grid-cols-5"><input type="hidden" name="week" value={week}/>
        <label className="text-xs text-soft">Profile<select name="profile" defaultValue={profile} className={inputClass()}><option value="">All profiles</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        <label className="text-xs text-soft">Client / project<input name="search" defaultValue={search} placeholder="Search client or project" className={inputClass()}/></label>
        <label className="text-xs text-soft">Current status<select name="status" defaultValue={status} className={inputClass()}><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option><option value="ALL">All</option></select></label>
        <label className="text-xs text-soft">Payment model<select name="kind" defaultValue={kind} className={inputClass()}><option value="">All types</option><option value="hourly">Hourly (incl. mixed)</option><option value="weekly">Weekly payment</option><option value="milestone">Milestone</option></select></label><button className={`${buttonClass()} self-end`}>Apply</button>
      </form>
      <div className="overflow-x-auto rounded-lg border border-line"><table className="w-full min-w-[1480px] text-left text-xs"><caption className="sr-only">Daily project hours for the week starting {week}</caption><thead className="bg-sunk text-soft"><tr>{['Client / project','Profile','Manager / TL','Working member',...dates.map(d=>new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'})),isCurrent?'Total to date':'Weekly total',isCurrent?'Upwork limit':'Observed limit*','Remaining / over','TL recommendation','Weekly payment'].map(h=><th key={h} scope="col" className="whitespace-nowrap px-3 py-3 font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{rows.map(({p,actual,limit,hourly,gap,recommendation,lead,manager})=><tr key={p.contract_id} className="bg-surface hover:bg-sunk/50">
          <td className="max-w-64 px-3 py-4"><Link href={link({client:p.contract_id})+'#detail'} className="font-semibold text-action underline-offset-2 hover:underline">{p.clientLabel}</Link><p className="mt-1 truncate text-soft" title={p.title??''}>{p.title}</p><p className="mt-1 text-[10px] text-faint">{paymentLabel(p)} · {p.status}</p></td>
          <td className="px-3 py-4">{profiles.filter(x=>p.profileIds.includes(x.id)).map(x=>x.label).join(', ') || 'Link pending'}</td><td className="px-3 py-4"><p>{name(manager)}</p><p className="mt-1 text-soft">TL: {name(lead)}</p></td><td className="px-3 py-4">{p.memberIds.map(id=>name(id)).join(', ') || 'Unassigned'}</td>
          {actual.days.map(d=><td key={d.date} className={`px-3 py-4 tabular-nums ${d.hours===null?'text-faint':''}`} title={!hourly?'Not hourly':d.future?'Future day':d.hours===null?'Verified data pending':''}>{!hourly?'N/A':d.future?'—':d.hours===null?'Pending':d.hours}</td>)}
          <td className="px-3 py-4 font-semibold tabular-nums">{hourly?hours(actual.total):'N/A'}</td><td className="px-3 py-4 tabular-nums">{hourly?limit===null?'Unavailable':hours(limit):'N/A'}</td>
          <td className={`px-3 py-4 tabular-nums ${gap?.over?'font-semibold text-stop':''}`}>{!hourly?'N/A':gap?gap.over?`${gap.over} h over`:`${gap.remaining} h remaining`:'Unavailable'}</td>
          <td className={`px-3 py-4 ${recommendation && limit!==null && recommendation.hours>limit?'font-semibold text-stop':''}`}>{recommendation?<><p>{recommendation.hours} h{limit!==null && recommendation.hours>limit?' · Red flag':''}</p><p className="mt-1 text-[10px]">{name(recommendation.author_id)}</p></>:'Not set'}</td>
          <td className="px-3 py-4">{hasWeeklyPayment(p)?<>{money(p.weekly_charge_amount,p.currency)}<p className="mt-1 text-[10px] text-soft">Current agreed amount · not payment proof</p></>:'—'}</td>
        </tr>)}</tbody></table>{!rows.length && <p className="p-5 text-sm text-soft">No projects match these filters.</p>}</div>
      <p className="mt-3 text-xs text-soft">Today’s hours are provisional. Pending means incomplete or stale data, not zero. Historical limits are the last value observed by week end, not a verified effective-date history. Current status, ownership and weekly payment terms are shown even for an older week.</p>
      <p className="mt-2 text-xs text-soft">Fixed weekly payment may coexist with hourly billing. Zero tracked hours alone do not indicate unpaid or inactive work on those contracts.</p>
    </Panel>
    {detail && <section id="detail" className="mt-6 scroll-mt-4"><Panel title={detail.clientLabel} action={<Link href={link({client:''})} className={buttonClass()}>Close</Link>}>
      <p className="mb-4 text-sm text-soft">{detail.title} · {paymentLabel(detail)} · {detail.status}</p>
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
