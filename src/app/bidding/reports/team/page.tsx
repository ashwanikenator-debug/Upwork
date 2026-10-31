import Link from 'next/link'
import {BiddingPersonPerformance} from '@/components/bidding-person-performance'
import {personPerformance} from '@/lib/bidding-person-performance'
import {BiddingProjectBreakdown} from '@/components/bidding-project-breakdown'
import {AppShell} from '@/components/app-shell'
import {PageHead,Notice,buttonClass,inputClass} from '@/components/ui'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {pagedRead} from '@/lib/paged-read'
import {BID_SOURCES,BID_STAGES} from '@/lib/bidding-tracker'
import {formatDate,formatDateTime} from '@/lib/format'
import {indiaDate,reportFiltersSchema,REPORT_GROUPS} from '@/lib/bidding-reports'

type Params={from?:string;to?:string;group?:string;profile?:string;manager?:string;person?:string}
export default async function BiddingReportsPage({searchParams}:{searchParams:Promise<Params>}) {
  const user=await requireUser({allowBidding:true})
  const params=await searchParams
  const today=indiaDate()
  const parsed=reportFiltersSchema.safeParse({from:today.slice(0,7)+'-01',to:today,group:'handler',...params})
  if(!parsed.success)return <AppShell user={user} area="bidding"><PageHead title="Person report"/><Notice tone="stop">Choose valid dates, profiles and people, with a range of up to 366 days. <Link href="/bidding/reports/team" className="underline">Reset filters</Link>.</Notice></AppShell>
  const f=parsed.data
  const db=await createClient()
  const [options,result,assignments,conversions,activity,connects]=await Promise.all([db.rpc('bidding_tracker_options',{}),db.rpc('bidding_activity_report',{p_from:f.from,p_to:f.to,p_group:f.group,p_profile:f.profile,p_manager:f.manager,p_person:f.person}),pagedRead((from,to)=>db.from('bidding_profile_assignments').select('*').is('ends_at',null).order('id').range(from,to)),db.rpc('bidding_conversion_report',{p_from:f.from,p_to:f.to,p_profile:f.profile}),db.rpc('bidding_upwork_report',{p_from:f.from,p_to:f.to,p_profile:f.profile,p_offset:0}),db.rpc('bidding_connects_report',{p_from:f.from,p_to:f.to,p_profile:f.profile})])
  if(options.error || result.error || !options.data || !result.data)return <AppShell user={user} area="bidding"><PageHead title="Person report"/><Notice tone="stop">The activity report could not load. No totals are shown until the request succeeds. <Link href="/bidding/reports/team" className="underline">Try again</Link>.</Notice></AppShell>
  const report=result.data,people=options.data.people,profiles=options.data.profiles
  const personName=(id:string)=>people.find(p=>p.id===id)?.name??'Previous team member'
  const profileName=(id:string)=>{const p=profiles.find(p=>p.id===id);return p?`${p.label}${p.username?' · '+p.username:''}`:'Previous profile'}
  const inManager=(id:string)=>{if(!f.manager)return true;const seen=new Set<string>();let current:string|null=id;while(current&&!seen.has(current)){if(current===f.manager)return true;seen.add(current);current=people.find(p=>p.id===current)?.parentId??null}return false}
  const roster=people.filter(p=>(!f.person||p.id===f.person)&&inManager(p.id))
  const assigned=(id:string)=>(assignments.data??[]).filter(a=>(!f.profile||a.profile_id===f.profile)&&(a.bidder_id===id||a.handler_ids.includes(id)))
  const selectedAssignments=(assignments.data??[]).filter(a=>(!f.profile||a.profile_id===f.profile)&&roster.some(person=>a.bidder_id===person.id||a.handler_ids.includes(person.id)))
  const projectProfiles=profiles.filter(p=>(!f.profile||p.id===f.profile)&&(!(f.person||f.manager)||selectedAssignments.some(a=>a.profile_id===p.id&&roster.some(person=>a.bidder_id===person.id)))).map(p=>({...p,assignment:selectedAssignments.filter(a=>a.profile_id===p.id).map(a=>personName(a.bidder_id)+' (primary)'+(a.handler_ids.some(id=>id!==a.bidder_id)?' · '+a.handler_ids.filter(id=>id!==a.bidder_id).map(personName).join(', ')+' (handlers)':'')).join('; ')}))
  const label=(id:string|null)=>{
    if(!id)return 'No manager recorded'
    if(f.group==='day')return id
    if(f.group==='profile'){const p=profiles.find(p=>p.id===id);return p?`${p.label}${p.username?` · ${p.username}`:''}`:'Previous profile'}
    return people.find(p=>p.id===id)?.name??'Previous team member'
  }
  const filters=new URLSearchParams({from:f.from,to:f.to,group:f.group,...(f.profile?{profile:f.profile}:{}),...(f.manager?{manager:f.manager}:{}),...(f.person?{person:f.person}:{})})
  return <AppShell user={user} area="bidding" wide>
    <PageHead title="Person report" meta="Assigned profiles and recorded work · Who handled each activity"/>
    <div className="mb-5 flex flex-wrap gap-3"><Link href="/bidding/tracker" className={buttonClass('primary')}>Profiles &amp; records</Link><Link href={`/bidding/reports/team?${filters}`} className={buttonClass()}>Refresh report</Link><Link href="/bidding/reports" className={buttonClass()}>Profile bidding report</Link></div>
    <form key={filters.toString()} action="/bidding/reports/team" className="mb-6 grid gap-4 rounded-xl border border-line bg-surface p-5 sm:grid-cols-2 lg:grid-cols-4">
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
    <BiddingPersonPerformance rows={personPerformance(roster,profiles.filter(p=>!f.profile||p.id===f.profile),assignments.data??[],activity.error?null:activity.data,connects.error?null:connects.data,conversions.error?null:conversions.data,f.from,f.to)} from={f.from} to={f.to} errors={[...(assignments.error?['assignments']:[]),...(activity.error?['activity']:[]),...(connects.error?['Connects']:[]),...(conversions.error?['projects']:[])]}/>
    <BiddingProjectBreakdown profiles={projectProfiles} report={conversions.data??null} from={f.from} to={f.to} error={Boolean(conversions.error)||Boolean((f.person||f.manager)&&assignments.error)} assignedView/>
    <section className="mb-5 rounded-xl border border-line bg-surface p-5"><h2 className="font-semibold">Current profile assignments</h2><p className="mt-1 text-xs text-soft">Assignments now; these do not establish who performed historical Upwork activity. Click a person to filter their recorded involvement.</p>{assignments.error?<Notice tone="stop">Assignments could not load. Refresh to retry.</Notice>:<div className="mt-3 grid gap-3 md:grid-cols-2">{roster.map(person=><div key={person.id} className="rounded-lg border border-line p-3"><Link className="text-sm font-semibold underline" href={'/bidding/reports/team?'+new URLSearchParams({from:f.from,to:f.to,group:'handler',person:person.id})}>{person.name}</Link><span className="ml-2 text-xs text-soft">{person.role}{!person.active?' · inactive':''}</span><div className="mt-2 space-y-1 text-xs text-soft">{assigned(person.id).length?assigned(person.id).map(a=><p key={a.id}><Link className="underline" href={`/bidding/rankings/${a.profile_id}`}>{profileName(a.profile_id)}</Link> · {a.bidder_id===person.id?'Primary bidder':'Enquiry handler'}</p>):<p>No current profile assignment</p>}</div></div>)}</div>}</section>
    <div className="mb-6 grid gap-4 sm:grid-cols-3">{[
      ['bid','Bid',report.totals.bids],['direct_enquiry','Direct message',report.totals.direct_messages],['invitation','Invitation',report.totals.invitations],
    ].map(([source,title,value])=>{const outcome=report.sourceOutcomes?.find(r=>r.source===source);return <section key={source} className="rounded-xl border border-line bg-surface p-5"><h2 className="text-sm text-soft">{title}</h2><p className="mt-2 text-3xl font-semibold">{value}</p><div className="mt-3 border-t border-line pt-3 text-sm"><p>Offer received: {outcome?.offers??0}</p><p className="mt-1">Won: {outcome?.wins??0}</p><p className="mt-1 text-xs text-soft">Offer / won rate: {outcome?.activities?((outcome.offers+outcome.wins)*100/outcome.activities).toFixed(1)+'%':'—'} · team-reported current status</p></div></section>})}</div>
    <p className="mb-4 text-sm text-soft">{report.totals.total} records · {report.totals.drafts} drafts excluded from source counts. Dates use the activity date in India time. Outcomes show each record’s current status. A bid conversation stays a bid when replies arrive.</p>
    <section className="overflow-hidden rounded-xl border border-line bg-surface"><h2 className="border-b border-line p-5 font-semibold">By {REPORT_GROUPS[f.group].toLowerCase()}</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{[REPORT_GROUPS[f.group],'Bids','Invitations','Direct messages','Drafts','Client replied','Offer received','Won'].map(h=><th key={h} className="whitespace-nowrap p-4">{h}</th>)}</tr></thead><tbody>{report.rows.map(r=><tr key={r.key??'none'} className="border-t border-line"><td className="p-4 font-medium">{label(r.key)}</td>{[r.bids,r.invitations,r.direct_messages,r.drafts,r.replied,r.offers,r.wins].map((v,i)=><td key={i} className="p-4 tabular-nums">{v}</td>)}</tr>)}</tbody></table></div>{!report.rows.length&&<p className="p-6 text-sm text-soft">No CRM records match these filters. This does not mean there was no activity on Upwork.</p>}</section>
    <section className="mt-5 rounded-xl border border-line bg-surface"><div className="flex flex-wrap justify-between gap-2 border-b border-line p-5"><h2 className="font-semibold">Who did what · latest recorded activities</h2><Link className={buttonClass()} href="/bidding/tracker">Add / update work</Link></div><div className="divide-y divide-line">{(report.items??[]).map(item=><article key={item.id} className="p-4"><div className="flex flex-wrap justify-between gap-2 text-xs text-soft"><span>{BID_SOURCES[item.source]} · {BID_STAGES[item.stage]}</span><span>{formatDate(item.activity_date)}</span></div><a className="mt-2 block text-sm font-semibold underline" href={item.reference_url} target="_blank" rel="noreferrer">{item.title}</a><p className="mt-2 text-sm">Handled by <strong>{personName(item.handler_id)}</strong> · {profileName(item.profile_id)}</p><p className="mt-1 text-xs text-soft">Primary bidder: {personName(item.primary_bidder_id)} · Updated {formatDateTime(item.updated_at)}</p>{item.notes&&<p className="mt-2 whitespace-pre-wrap text-sm text-soft">{item.notes}</p>}</article>)}</div>{!report.items?.length&&<p className="p-5 text-sm text-soft">No person-attributed CRM work is recorded for this selection. Use Add / update work to record the activity and its handler; imported profile totals remain in the profile report.</p>}{report.totals.total>100&&<p className="p-4 text-xs text-soft">Showing the latest 100 records. Narrow the dates or person filter for earlier work.</p>}</section>
    {report.truncated&&<Notice>Showing the first 500 groups. Totals cover the full selection; narrow the date range or filters to see every group.</Notice>}
    {report.totals.logged_date_fallback>0&&<p className="mt-3 text-sm text-soft">{report.totals.logged_date_fallback} older records use their CRM recorded date because no activity date was entered.</p>}
    <p className="mt-5 text-sm text-soft">Team-reported CRM records only. Offers and wins are mutually exclusive current statuses of activities dated in the selected period, not offers received during that period. Imported profile history is not credited to today’s assignees. All data stays in this portal; Loomz sync is not enabled. Replies stay with the original record.</p>
  </AppShell>
}
