'use client'

import {useState} from 'react'
import {conversionSummary,type ConversionReport} from '@/lib/bidding-conversions'

type Profile={id:string;label:string;username?:string|null;assignment?:string}
type Sort='profile'|'total'|'bid'|'direct_enquiry'|'invitation'|'unmatched'
const columns:[Sort,string][]=[['profile','Profile / projects'],['total','Total projects'],['bid','From Bid'],['direct_enquiry','From Direct message'],['invitation','From Invitation'],['unmatched','Source not linked']]
const sources={bid:'Bid',direct_enquiry:'Direct message',invitation:'Invitation'}
const date=(value:string)=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium'}).format(new Date(value))

export function BiddingProjectBreakdown({profiles,report,from,to,error=false,assignedView=false}:{profiles:Profile[];report:ConversionReport|null;from:string;to:string;error?:boolean;assignedView?:boolean}){
 const [sort,setSort]=useState<Sort>('profile'),[direction,setDirection]=useState<'asc'|'desc'>('asc')
 const toggle=(key:Sort)=>{if(key===sort)setDirection(direction==='asc'?'desc':'asc');else{setSort(key);setDirection(key==='profile'?'asc':'desc')}}
 const visible=new Set(profiles.map(p=>p.id))
 const scoped=report?{contracts:report.contracts.filter(c=>visible.has(c.profile_id)),coverage:report.coverage.filter(c=>visible.has(c.profile_id))}:null
 const total=scoped?conversionSummary(scoped,from,to):null
 const available=Boolean(scoped&&(scoped.contracts.length||scoped.coverage.length))
 const rows=profiles.map(p=>{
    const contracts=[...new Map((scoped?.contracts??[]).filter(c=>c.profile_id===p.id).map(c=>[c.contract_id,c])).values()].sort((a,b)=>b.started_at.localeCompare(a.started_at))
    const coverage=scoped?.coverage.find(c=>c.profile_id===p.id)
    const known=Boolean(contracts.length||coverage)
    const counts=conversionSummary({contracts,coverage:coverage?[coverage]:[]},from,to)
    return {p,contracts,coverage,known,counts}
 }).sort((a,b)=>{
  const label=a.p.label.localeCompare(b.p.label,undefined,{numeric:true,sensitivity:'base'})||a.p.id.localeCompare(b.p.id)
  if(sort==='profile')return direction==='asc'?label:-label
  if(!a.known||!b.known)return a.known===b.known?label:a.known?-1:1
  const value=(r:typeof a)=>sort==='total'?r.counts.total:sort==='unmatched'?r.counts.unmatched:r.counts.sources[sort].projects
  return (direction==='asc'?value(a)-value(b):value(b)-value(a))||label
 })
 return <section id="project-breakdown" className="mb-5 overflow-hidden rounded-xl border border-line bg-surface" aria-label="Projects by profile and source">
  <div className="border-b border-line p-5"><h2 className="font-semibold">Projects by profile &amp; source</h2><p className="mt-1 text-sm text-soft">Projects started between {date(from+'T00:00:00+05:30')} and {date(to+'T00:00:00+05:30')}. Click a column heading to sort. Expand a profile to see its projects and original source.</p>{assignedView&&<p className="mt-2 text-xs text-soft">Person and manager filters use current primary-profile assignments. These are profile results, not verified personal win credit; current ownership does not identify who won older projects.</p>}</div>
  {error?<p role="alert" className="p-5 text-sm">Project data could not load. Refresh the report to retry; missing figures are not zero.</p>:<>
   <div className="grid grid-cols-2 gap-3 border-b border-line p-5 sm:grid-cols-5">{[['Total projects',total?.total],['From Bid',total?.sources.bid.projects],['From Direct message',total?.sources.direct_enquiry.projects],['From Invitation',total?.sources.invitation.projects],['Source not linked',total?.unmatched]].map(([label,value])=><div key={label}><p className="text-xs text-soft">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{available?value:'—'}</p></div>)}</div>
   <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{columns.map(([key,label])=><th key={key} className="p-4" aria-sort={sort===key?(direction==='asc'?'ascending':'descending'):'none'}><button type="button" onClick={()=>toggle(key)} className="inline-flex items-center gap-2 text-left hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-4" aria-label={`${label}: sort ${sort===key&&direction==='asc'?'descending':sort===key?'ascending':key==='profile'?'ascending':'descending'}`}>{label}<span aria-hidden="true">{sort===key?(direction==='asc'?'↑':'↓'):'↕'}</span></button></th>)}</tr></thead><tbody>{rows.map(({p,contracts,coverage,known,counts})=>{
    return <tr key={p.id} className="border-t border-line align-top"><td className="min-w-64 p-4"><details><summary className="cursor-pointer font-medium">{p.label}{p.username&&<span className="ml-2 text-xs font-normal text-soft">{p.username}</span>}</summary>{p.assignment&&<p className="mt-2 text-xs text-soft">Currently assigned: {p.assignment}</p>}<div className="mt-3 space-y-3">{contracts.map(c=><article key={c.contract_id} className="rounded-lg border border-line p-3"><p className="font-medium">{c.title??'Untitled project'}</p><p className="mt-1 text-xs text-soft">{c.source?sources[c.source]:'Source not linked'}{c.source&&!c.source_verified?' · provisional':''} · Started {date(c.started_at)}</p>{c.status&&<p className="mt-1 text-xs text-soft">{c.status}</p>}</article>)}{!contracts.length&&<p className="text-xs text-soft">{known?'No started projects recorded in the saved coverage.':'Project history not imported for this profile and period.'}</p>}{coverage?.issues.map(issue=><p key={issue} className="text-xs text-soft">{issue}</p>)}</div></details>{!coverage?.complete&&<p className="mt-1 text-xs text-soft">{known?'Partial coverage':'Not imported'}</p>}</td>{[counts.total,counts.sources.bid.projects,counts.sources.direct_enquiry.projects,counts.sources.invitation.projects,counts.unmatched].map((n,i)=><td key={i} className="p-4 tabular-nums">{known?n:'—'}{i===1&&counts.sources.bid.provisional&&<span className="mt-1 block text-xs text-soft">Provisional</span>}</td>)}</tr>
   })}</tbody></table></div>
   {!profiles.length&&<p className="p-5 text-sm text-soft">No profiles match this selection.</p>}
   <p className="border-t border-line p-4 text-xs text-soft">Source counts include linked projects only. Unlinked projects are included in the total, never assumed to be Direct message. Bid source may be provisional. Zero means no matched project in saved data, not a verified zero on Upwork. Offers are not counted as started projects.</p>
  </>}
 </section>
}
