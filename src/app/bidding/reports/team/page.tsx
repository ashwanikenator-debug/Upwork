import Link from 'next/link'
import {AppShell} from '@/components/app-shell'
import {PageHead,Notice,buttonClass,inputClass} from '@/components/ui'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {indiaDate,reportFiltersSchema,REPORT_GROUPS} from '@/lib/bidding-reports'

type Params={from?:string;to?:string;group?:string;profile?:string;manager?:string;person?:string}
export default async function BiddingReportsPage({searchParams}:{searchParams:Promise<Params>}) {
  const user=await requireUser({allowBidding:true})
  const params=await searchParams
  const today=indiaDate()
  const parsed=reportFiltersSchema.safeParse({from:today.slice(0,7)+'-01',to:today,...params})
  if(!parsed.success)return <AppShell user={user} area="bidding"><PageHead title="Bidding activity"/><Notice tone="stop">Choose valid dates, profiles and people, with a range of up to 366 days. <Link href="/bidding/reports/team" className="underline">Reset filters</Link>.</Notice></AppShell>
  const f=parsed.data
  const db=await createClient()
  const [options,result]=await Promise.all([db.rpc('bidding_tracker_options',{}),db.rpc('bidding_activity_report',{p_from:f.from,p_to:f.to,p_group:f.group,p_profile:f.profile,p_manager:f.manager,p_person:f.person})])
  if(options.error || result.error || !options.data || !result.data)return <AppShell user={user} area="bidding"><PageHead title="Bidding activity"/><Notice tone="stop">The activity report could not load. No totals are shown until the request succeeds. <Link href="/bidding/reports/team" className="underline">Try again</Link>.</Notice></AppShell>
  const report=result.data,people=options.data.people,profiles=options.data.profiles
  const label=(id:string|null)=>{
    if(!id)return 'No manager recorded'
    if(f.group==='day')return id
    if(f.group==='profile'){const p=profiles.find(p=>p.id===id);return p?`${p.label}${p.username?` · ${p.username}`:''}`:'Previous profile'}
    return people.find(p=>p.id===id)?.name??'Previous team member'
  }
  const filters=new URLSearchParams({from:f.from,to:f.to,group:f.group,...(f.profile?{profile:f.profile}:{}),...(f.manager?{manager:f.manager}:{}),...(f.person?{person:f.person}:{})})
  return <AppShell user={user} area="bidding" wide>
    <PageHead title="Bidding activity" meta="Bids, invitations and direct messages recorded in Upwork CRM"/>
    <div className="mb-5 flex flex-wrap gap-3"><Link href="/bidding/tracker" className={buttonClass('primary')}>Profiles &amp; records</Link><Link href={`/bidding/reports/team?${filters}`} className={buttonClass()}>Refresh report</Link></div>
    <form action="/bidding/reports/team" className="mb-6 grid gap-4 rounded-xl border border-line bg-surface p-5 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm">From<input name="from" type="date" required defaultValue={f.from} className={inputClass('mt-1')}/></label>
      <label className="text-sm">To<input name="to" type="date" required defaultValue={f.to} className={inputClass('mt-1')}/></label>
      <label className="text-sm">Group by<select name="group" defaultValue={f.group} className={inputClass('mt-1')}>{Object.entries(REPORT_GROUPS).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <div className="flex items-end gap-3"><button className={buttonClass('primary')}>Apply filters</button><Link className={buttonClass()} href="/bidding/reports/team">Reset</Link></div>
      <details className="sm:col-span-2 lg:col-span-4 border-t border-line pt-3" open={Boolean(f.profile||f.manager||f.person)}><summary className="cursor-pointer text-sm font-medium">Team &amp; profile filters{f.profile||f.manager||f.person?' · Applied':''}</summary><div className="mt-4 grid gap-4 sm:grid-cols-3">
      <label className="text-sm">Profile<select name="profile" defaultValue={f.profile??''} className={inputClass('mt-1')}><option value="">All visible profiles</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.label}{p.username?` · ${p.username}`:''}</option>)}</select></label>
      <label className="text-sm">Manager at recording<select name="manager" defaultValue={f.manager??''} className={inputClass('mt-1')}><option value="">All visible teams</option>{people.filter(p=>p.role==='manager').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="text-sm">Primary bidder or handler<select name="person" defaultValue={f.person??''} className={inputClass('mt-1')}><option value="">All visible people</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}{!p.active?' (inactive)':''}</option>)}</select></label>
      </div></details>
    </form>
    <div className="mb-6 grid gap-4 sm:grid-cols-3">{[
      ['Bid',report.totals.bids,'Non-draft bid records'],['Direct message',report.totals.direct_messages,'Unique enquiries, not individual messages'],['Invitation',report.totals.invitations,'Includes proposals sent in response'],
    ].map(([title,value,hint])=><section key={title} className="rounded-xl border border-line bg-surface p-5"><h2 className="text-sm text-soft">{title}</h2><p className="mt-2 text-3xl font-semibold">{value}</p><p className="mt-2 text-xs text-soft">{hint}</p></section>)}</div>
    <p className="mb-4 text-sm text-soft">{report.totals.total} records · {report.totals.drafts} drafts excluded from source counts. Dates use the activity date in India time. Outcomes show each record’s current status. A bid conversation stays a bid when replies arrive.</p>
    <section className="overflow-hidden rounded-xl border border-line bg-surface"><h2 className="border-b border-line p-5 font-semibold">By {REPORT_GROUPS[f.group].toLowerCase()}</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{[REPORT_GROUPS[f.group],'Bids','Invitations','Direct messages','Drafts','Client replied','Offer received','Won'].map(h=><th key={h} className="whitespace-nowrap p-4">{h}</th>)}</tr></thead><tbody>{report.rows.map(r=><tr key={r.key??'none'} className="border-t border-line"><td className="p-4 font-medium">{label(r.key)}</td>{[r.bids,r.invitations,r.direct_messages,r.drafts,r.replied,r.offers,r.wins].map((v,i)=><td key={i} className="p-4 tabular-nums">{v}</td>)}</tr>)}</tbody></table></div>{!report.rows.length&&<p className="p-6 text-sm text-soft">No CRM records match these filters. This does not mean there was no activity on Upwork.</p>}</section>
    {report.truncated&&<Notice>Showing the first 500 groups. Totals cover the full selection; narrow the date range or filters to see every group.</Notice>}
    {report.totals.logged_date_fallback>0&&<p className="mt-3 text-sm text-soft">{report.totals.logged_date_fallback} older records use their CRM recorded date because no activity date was entered.</p>}
    <p className="mt-5 text-sm text-soft">Team-reported CRM records only. Automatic Upwork source classification is not connected to these totals yet. All data stays in this portal; Loomz sync is not enabled. Replies stay with the original record.</p>
  </AppShell>
}
