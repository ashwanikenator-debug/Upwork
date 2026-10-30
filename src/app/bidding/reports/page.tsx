import Link from 'next/link'
import {AppShell} from '@/components/app-shell'
import {PageHead,Notice,buttonClass,inputClass} from '@/components/ui'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {indiaDate,reportFiltersSchema} from '@/lib/bidding-reports'

type Params={from?:string;to?:string;profile?:string;page?:string}
const sourceName={bid:'Bid',direct_enquiry:'Direct message',invitation:'Invitation'}
const statusName:Record<string,string>={Accepted:'Submitted',Activated:'Invitation accepted',Hired:'Hired',Offered:'Offer received',Archived:'Archived',Declined:'Declined',Withdrawn:'Withdrawn'}
const formatTime=(at:string)=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date(at))

export default async function BiddingReportsPage({searchParams}:{searchParams:Promise<Params>}) {
 const user=await requireUser({allowBidding:true}),params=await searchParams,today=indiaDate()
 const parsed=reportFiltersSchema.safeParse({from:params.from??today.slice(0,7)+'-01',to:params.to??today,profile:params.profile})
 const page=Number(params.page??'1')
 if(!parsed.success||!Number.isInteger(page)||page<1||page>1001)return <AppShell user={user} area="bidding"><PageHead title="Bidding activity"/><Notice tone="stop">Choose valid dates and a range of up to 366 days. <Link href="/bidding/reports" className="underline">Reset filters</Link>.</Notice></AppShell>
 const f=parsed.data,db=await createClient()
 const [options,result]=await Promise.all([db.rpc('bidding_tracker_options',{}),db.rpc('bidding_upwork_report',{p_from:f.from,p_to:f.to,p_profile:f.profile,p_offset:(page-1)*100})])
 if(options.error||result.error||!options.data||!result.data)return <AppShell user={user} area="bidding"><PageHead title="Bidding activity"/><Notice tone="stop">The activity report could not load. No totals are shown until the request succeeds. <Link href="/bidding/reports" className="underline">Try again</Link>.</Notice></AppShell>
 const report=result.data,profiles=options.data.profiles.filter(p=>!f.profile||p.id===f.profile)
 const name=(id:string)=>{const p=options.data!.profiles.find(p=>p.id===id);return p?`${p.label}${p.username?` · ${p.username}`:''}`:'Profile'}
 const coverage=(id:string)=>report.coverage.filter(c=>c.profile_id===id).sort((a,b)=>b.fetched_at.localeCompare(a.fetched_at))[0]
 const latest=report.coverage.map(c=>c.fetched_at).sort().at(-1)
 const completed=profiles.filter(p=>coverage(p.id)?.proposals_complete).length
 const query=(nextPage:number)=>'/bidding/reports?'+new URLSearchParams({from:f.from,to:f.to,...(f.profile?{profile:f.profile}:{}),page:String(nextPage)})
 return <AppShell user={user} area="bidding" wide>
  <PageHead title="Bidding activity" meta="Upwork activity saved in your CRM · Dates in India time"/>
  <div className="mb-5 flex flex-wrap gap-3"><Link href="/bidding/tracker" className={buttonClass('primary')}>Profiles &amp; records</Link><Link href="/bidding/reports/team" className={buttonClass()}>Team-entered reports</Link><Link href={query(page)} className={buttonClass()}>Refresh report</Link></div>
  <form action="/bidding/reports" className="mb-5 grid gap-4 rounded-xl border border-line bg-surface p-5 sm:grid-cols-2 lg:grid-cols-4">
   <label className="text-sm">From<input name="from" type="date" required defaultValue={f.from} className={inputClass('mt-1')}/></label>
   <label className="text-sm">To<input name="to" type="date" required defaultValue={f.to} className={inputClass('mt-1')}/></label>
   <label className="min-w-0 text-sm">Profile<select name="profile" defaultValue={f.profile??''} className={inputClass('mt-1')}><option value="">All visible profiles</option>{options.data.profiles.map(p=><option key={p.id} value={p.id}>{name(p.id)}</option>)}</select></label>
   <div className="flex items-end gap-3"><button className={buttonClass('primary')}>Apply filters</button><Link className={buttonClass()} href="/bidding/reports">Reset</Link></div>
  </form>
  <div className="mb-5 grid gap-4 sm:grid-cols-3">{[
   {title:'Bid',value:report.totals.bids,hint:report.totals.provisional?'Proposal records · source split provisional':'Imported bid records'},
   {title:'Direct message',value:report.totals.direct_messages,hint:'New client-started one-to-one conversations'},
   {title:'Invitation',value:report.totals.invitations,hint:'Dated invitation activity, including accepted invitations'},
  ].map(card=><section key={card.title} className="rounded-xl border border-line bg-surface p-5"><h2 className="text-sm text-soft">{card.title}</h2><p className="mt-2 text-3xl font-semibold">{report.coverage.length?card.value:'—'}</p><p className="mt-2 text-xs text-soft">{card.hint}</p></section>)}</div>
  <Notice>{report.coverage.length?<><strong>Partial historical coverage.</strong> {completed} of {profiles.length} visible profiles have all proposal pages checked. {report.totals.invitation_responses} invitation responses use their proposal date; received-date totals are unavailable. {report.undatedInvitations.toLocaleString()} undated historical invitations are excluded. {report.totals.provisional>0&&<>The original source of {report.totals.provisional} proposal records is unavailable, so their placement under Bid is provisional.</>}</>:<>This date range has not been imported for the selected profiles. An empty report does not mean zero Upwork activity.</>}</Notice>
  {latest&&<p className="my-4 text-xs text-soft">Snapshot collected {formatTime(latest)}. This report reads saved data; Refresh does not fetch new Upwork activity.</p>}
  <section className="mt-5 overflow-hidden rounded-xl border border-line bg-surface"><h2 className="border-b border-line p-5 font-semibold">By profile</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Profile','Bid','Direct message','Invitation','Coverage'].map(h=><th key={h} className="whitespace-nowrap p-4">{h}</th>)}</tr></thead><tbody>{profiles.map(p=>{const counts=report.profiles.find(r=>r.profile_id===p.id),c=coverage(p.id);return <tr key={p.id} className="border-t border-line"><td className="p-4"><span className="font-medium">{p.label}</span>{p.username&&<span className="mt-1 block text-xs text-soft">{p.username}</span>}</td>{[counts?.bids,counts?.direct_messages,counts?.invitations].map((v,i)=><td className="p-4 tabular-nums" key={i}>{c?v??0:'—'}</td>)}<td className="p-4 text-xs text-soft">{c?<details><summary className="cursor-pointer">Partial · details</summary><ul className="mt-2 max-w-sm space-y-2">{c.issues.map(issue=><li key={issue}>{issue}</li>)}</ul></details>:'Not imported'}</td></tr>})}</tbody></table></div></section>
  <section className="mt-6 rounded-xl border border-line bg-surface"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5"><h2 className="font-semibold">Activity records <span className="font-normal text-soft">· {report.itemCount}</span></h2><span className="text-xs text-soft">Page {page}</span></div>
   <div className="divide-y divide-line">{report.items.map(item=><article key={`${item.profile_id}:${item.entity_key}`} className="flex flex-col gap-3 p-5 sm:flex-row sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full bg-subtle px-2 py-1 font-medium">{sourceName[item.source]}</span>{!item.source_verified&&<span className="text-soft">Provisional source</span>}</div><p className="mt-2 break-words font-medium">{item.reference_url?<a href={item.reference_url} target="_blank" rel="noreferrer" className="hover:underline">{item.title??'Open job'}</a>:item.title??'Client conversation'}</p><p className="mt-1 text-xs text-soft">{name(item.profile_id)}</p></div><div className="shrink-0 text-xs text-soft sm:text-right"><p>{item.occurred_at?formatTime(item.occurred_at):'Date unavailable'}</p><p className="mt-1">{item.source==='direct_enquiry'?'Conversation started':statusName[item.upstream_status??'']??'Imported'}</p>{item.source==='invitation'&&item.date_basis==='proposal_created'&&<p className="mt-1">Response date</p>}</div></article>)}</div>
   {!report.items.length&&<p className="p-5 text-sm text-soft">No dated imported records match this selection. Check coverage above before treating this as zero activity.</p>}
   {(page>1||page*100<report.itemCount)&&<div className="flex justify-between border-t border-line p-5">{page>1?<Link className={buttonClass()} href={query(page-1)}>Previous</Link>:<span/>}{page*100<report.itemCount&&<Link className={buttonClass()} href={query(page+1)}>Next</Link>}</div>}
  </section>
  <p className="mt-5 text-xs text-soft">Imported history is grouped by profile. Today’s team assignments do not establish who handled older work. Team-entered records are kept separately to avoid double counting. No data is sent to Loomz.</p>
 </AppShell>
}
