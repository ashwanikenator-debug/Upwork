import Link from 'next/link'
import {BiddingProfileReportTable} from '@/components/bidding-profile-report-table'
import {AppShell} from '@/components/app-shell'
import {PageHead,Notice,buttonClass,inputClass} from '@/components/ui'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {indiaDate,reportFiltersSchema} from '@/lib/bidding-reports'
import {conversionSummary,observedConversionRate} from '@/lib/bidding-conversions'

type Params={from?:string;to?:string;profile?:string;page?:string}
const sourceName={bid:'Bid',direct_enquiry:'Direct message',invitation:'Invitation'}
const statusName:Record<string,string>={Accepted:'Submitted',Activated:'Invitation accepted',Hired:'Hired',Offered:'Offer received',Archived:'Archived',Declined:'Declined',Withdrawn:'Withdrawn'}
const formatTime=(at:string)=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date(at))

export default async function BiddingReportsPage({searchParams}:{searchParams:Promise<Params>}) {
 const user=await requireUser({allowBidding:true}),params=await searchParams,today=indiaDate()
 const parsed=reportFiltersSchema.safeParse({from:params.from??today.slice(0,7)+'-01',to:params.to??today,profile:params.profile})
 const page=Number(params.page??'1')
 if(!parsed.success||!Number.isInteger(page)||page<1||page>1001)return <AppShell user={user} area="bidding"><PageHead title="Bidding report"/><Notice tone="stop">Choose valid dates and a range of up to 366 days. <Link href="/bidding/reports" className="underline">Reset filters</Link>.</Notice></AppShell>
 const f=parsed.data,db=await createClient()
 const [options,result,connects,conversions]=await Promise.all([db.rpc('bidding_tracker_options',{}),db.rpc('bidding_upwork_report',{p_from:f.from,p_to:f.to,p_profile:f.profile,p_offset:(page-1)*100}),db.rpc('bidding_connects_report',{p_from:f.from,p_to:f.to,p_profile:f.profile}),db.rpc('bidding_conversion_report',{p_from:f.from,p_to:f.to,p_profile:f.profile})])
 if(options.error||result.error||!options.data||!result.data)return <AppShell user={user} area="bidding"><PageHead title="Bidding report"/><Notice tone="stop">The activity report could not load. No totals are shown until the request succeeds. <Link href="/bidding/reports" className="underline">Try again</Link>.</Notice></AppShell>
 const report=result.data,profiles=options.data.profiles.filter(p=>!f.profile||p.id===f.profile)
 const name=(id:string)=>{const p=options.data!.profiles.find(p=>p.id===id);return p?`${p.label}${p.username?` · ${p.username}`:''}`:'Profile'}
 const coverage=(id:string)=>report.coverage.filter(c=>c.profile_id===id).sort((a,b)=>b.fetched_at.localeCompare(a.fetched_at))[0]
 const latest=report.coverage.map(c=>c.fetched_at).sort().at(-1)
 const completed=profiles.filter(p=>coverage(p.id)?.proposals_complete).length
 const wins=conversions.data?conversionSummary(conversions.data,f.from,f.to):null
 const contractCoverage=conversions.data?.coverage.length??0
 const activityAvailable=report.coverage.length>0||report.itemCount>0
 const projectsAvailable=contractCoverage>0||(wins?.total??0)>0
 const extendsImportedDates=report.coverage.some(c=>c.period_start>f.from||c.period_end<f.to)
 const wallets=connects.data?.profiles??[]
 const spend=wallets.reduce((s,c)=>s+c.spent_min,0),spendMax=wallets.reduce((s,c)=>s+c.spent_max,0)
 const returned=wallets.reduce((s,c)=>s+c.returned_min,0),returnedMax=wallets.reduce((s,c)=>s+c.returned_max,0)
 const quantity=(min:number,max:number)=>min===max?min.toLocaleString():`${min.toLocaleString()}–${max.toLocaleString()}`
 const usd=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n*15/100)
 const query=(nextPage:number)=>'/bidding/reports?'+new URLSearchParams({from:f.from,to:f.to,...(f.profile?{profile:f.profile}:{}),page:String(nextPage)})
 return <AppShell user={user} area="bidding" wide>
  <PageHead title="Bidding report" meta="Upwork activity saved in your CRM · Dates in India time"/>
  <div className="mb-5 flex flex-wrap gap-3"><Link href="/bidding/tracker" className={buttonClass('primary')}>Profiles &amp; records</Link><Link href="/bidding/reports/team" className={buttonClass()}>Team-entered reports</Link><Link href={query(page)} className={buttonClass()}>Refresh report</Link></div>
  <form action="/bidding/reports" className="mb-5 grid gap-4 rounded-xl border border-line bg-surface p-5 sm:grid-cols-2 lg:grid-cols-4">
   <label className="text-sm">From<input name="from" type="date" required defaultValue={f.from} className={inputClass('mt-1')}/></label>
   <label className="text-sm">To<input name="to" type="date" required defaultValue={f.to} className={inputClass('mt-1')}/></label>
   <label className="min-w-0 text-sm">Profile<select name="profile" defaultValue={f.profile??''} className={inputClass('mt-1')}><option value="">All visible profiles</option>{options.data.profiles.map(p=><option key={p.id} value={p.id}>{name(p.id)}</option>)}</select></label>
   <div className="flex items-end gap-3"><button className={buttonClass('primary')}>Apply filters</button><Link className={buttonClass()} href="/bidding/reports">Reset</Link></div>
  </form>
  <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[
   {title:'Bid',source:'bid' as const,value:report.totals.bids,hint:report.totals.provisional?'Source split provisional':'Imported bids'},
   {title:'Direct message',source:'direct_enquiry' as const,value:report.totals.direct_messages,hint:'New client-started conversations'},
   {title:'Invitation',source:'invitation' as const,value:report.totals.invitations,hint:'Dated responses; received total unavailable'},
  ].map(card=>{const win=wins?.sources[card.source];const rate=activityAvailable&&projectsAvailable&&win&&win.convertedActivities>0?observedConversionRate(win.convertedActivities,card.value):null;return <section key={card.title} className="min-w-0 rounded-xl border border-line bg-surface p-4"><h2 className="text-sm text-soft">{card.title}</h2><p className="mt-2 text-3xl font-semibold tabular-nums">{activityAvailable?card.value:'—'}</p><p className="mt-2 min-h-8 text-xs text-soft">{card.hint}</p><div className="mt-3 border-t border-line pt-3 text-sm"><p>Matched projects <strong>{projectsAvailable?win?.projects??0:'—'}</strong>{win?.provisional&&<span className="text-xs text-soft"> · provisional</span>}</p><p className="mt-1 text-xs text-soft">Observed conversion {rate??'—'}{rate?' · partial':''}</p></div></section>})}
   <section className="min-w-0 rounded-xl border border-line bg-surface p-4"><h2 className="text-sm text-soft">Connects recorded</h2><p className="mt-2 text-3xl font-semibold tabular-nums">{wallets.length?quantity(spend,spendMax):'—'}</p><p className="mt-2 text-xs text-soft">Wallet history · bid reconciliation incomplete</p><p className="mt-3 border-t border-line pt-3 text-sm">Returned {wallets.length?quantity(returned,returnedMax):'—'}</p></section>
   <section className="min-w-0 rounded-xl border border-line bg-surface p-4"><h2 className="text-sm text-soft">Connects value (USD)</h2><p className="mt-2 text-3xl font-semibold tabular-nums">{wallets.length?spend===spendMax?usd(spend):`${usd(spend)}–${usd(spendMax)}`:'—'}</p><p className="mt-2 text-xs text-soft">Recorded Connects × $0.15</p><p className="mt-3 border-t border-line pt-3 text-xs text-soft">Before returns and taxes. Not the full cost of all bids.</p></section>
  </div>
  <section className="mb-5 rounded-xl border border-line bg-surface p-4" aria-label="Project conversions"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Projects started in this period</h2><strong className="text-2xl tabular-nums">{projectsAvailable?wins?.total:'—'}</strong></div><p className="mt-2 text-sm text-soft">{conversions.error?'Project data could not load. Refresh to retry.':projectsAvailable?`${wins?.unmatched??0} projects still need source attribution. ${contractCoverage} of ${profiles.length} visible profiles checked.`:'Contract history has not been imported for this period.'}</p><details className="mt-3 text-xs text-soft"><summary className="cursor-pointer">How conversion is calculated</summary><p className="mt-2">Observed conversion = distinct activity records from this date range linked to a project started in this range ÷ tracked activity in that category. It is a partial matched rate, not a final success rate. Invitation uses dated responses, not all received invitations. Unmatched projects may originate before this period and are not guessed into a category. A dash means the rate is not established, not zero.</p></details></section>
  <Notice>{activityAvailable?<><strong>Partial historical coverage.</strong> {extendsImportedDates&&<>Selected dates extend beyond saved imports. Totals below include available records only; uncovered dates are not zero. </>} {completed} of {profiles.length} visible profiles have all proposal pages checked. {report.totals.invitation_responses} invitation responses use their proposal date; received-date totals are unavailable. {report.undatedInvitations.toLocaleString()} undated historical invitations are excluded. {report.totals.provisional>0&&<>The original source of {report.totals.provisional} proposal records is unavailable, so their placement under Bid is provisional.</>}</>:<>This date range has not been imported for the selected profiles. An empty report does not mean zero Upwork activity.</>}</Notice>
  {latest&&<p className="my-4 text-xs text-soft">Snapshot collected {formatTime(latest)}. This report reads saved data; Refresh does not fetch new Upwork activity.</p>}
  {connects.error&&<Notice>Connects history could not load. Refresh the report to retry; missing values are not zero.</Notice>}
  <BiddingProfileReportTable rows={profiles.map(p=>({id:p.id,label:p.label,username:p.username??null,counts:report.profiles.find(r=>r.profile_id===p.id)??null,coverage:coverage(p.id)??null,connects:connects.data?.profiles.find(r=>r.profile_id===p.id)??null}))}/>
  <section className="mt-6 rounded-xl border border-line bg-surface"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5"><h2 className="font-semibold">Activity records <span className="font-normal text-soft">· {report.itemCount}</span></h2><span className="text-xs text-soft">Page {page}</span></div>
   <div className="divide-y divide-line">{report.items.map(item=><article key={`${item.profile_id}:${item.entity_key}`} className="flex flex-col gap-3 p-5 sm:flex-row sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full bg-subtle px-2 py-1 font-medium">{sourceName[item.source]}</span>{!item.source_verified&&<span className="text-soft">Provisional source</span>}</div><p className="mt-2 break-words font-medium">{item.reference_url?<a href={item.reference_url} target="_blank" rel="noreferrer" className="hover:underline">{item.title??'Open job'}</a>:item.title??'Client conversation'}</p><p className="mt-1 text-xs text-soft">{name(item.profile_id)}</p></div><div className="shrink-0 text-xs text-soft sm:text-right">{item.source_kind==='proposal'&&<div className="mb-3 rounded-lg border border-line bg-sunk p-3 text-left"><p className="text-sm font-semibold">Connects: {item.connects?quantity(item.connects.spent_min,item.connects.spent_max):'Not matched'}</p>{item.connects?<><p className="mt-1 text-xs text-soft">Recorded debits · before refunds</p><details className="mt-2 text-xs text-soft"><summary className="cursor-pointer">Cost details</summary><p className="mt-2">Application charge: {item.connects.application_min>0?quantity(item.connects.application_min,item.connects.application_max):'Not matched'}</p><ul className="mt-2 max-w-xs space-y-1">{item.connects.issues.map(issue=><li key={issue}>{issue}</li>)}</ul></details></>:<p className="mt-1 max-w-xs text-xs text-soft">A verified wallet match is unavailable; this is not zero.</p>}</div>}<p>{item.occurred_at?formatTime(item.occurred_at):'Date unavailable'}</p><p className="mt-1">{item.source==='direct_enquiry'?'Conversation started':statusName[item.upstream_status??'']??'Imported'}</p>{item.source==='invitation'&&item.date_basis==='proposal_created'&&<p className="mt-1">Response date</p>}</div></article>)}</div>
   {!report.items.length&&<p className="p-5 text-sm text-soft">No dated imported records match this selection. Check coverage above before treating this as zero activity.</p>}
   {(page>1||page*100<report.itemCount)&&<div className="flex justify-between border-t border-line p-5">{page>1?<Link className={buttonClass()} href={query(page-1)}>Previous</Link>:<span/>}{page*100<report.itemCount&&<Link className={buttonClass()} href={query(page+1)}>Next</Link>}</div>}
  </section>
  <p className="mt-5 text-xs text-soft">Imported history is grouped by profile. Today’s team assignments do not establish who handled older work. Team-entered records are kept separately to avoid double counting. No data is sent to Loomz.</p>
 </AppShell>
}
