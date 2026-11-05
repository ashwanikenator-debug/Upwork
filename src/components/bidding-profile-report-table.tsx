'use client'

import {useState} from 'react'
import type {ImportedCounts,ImportCoverage} from '@/lib/bidding-import'
import type {ConnectsSummary} from '@/lib/bidding-connects'
import {observedActivityCount} from '@/lib/bidding-report-availability'

type Row={id:string;label:string;username:string|null;counts:ImportedCounts|null;coverage:ImportCoverage|null;connects:ConnectsSummary|null;conversions:ReturnType<typeof import('@/lib/bidding-conversions').conversionSummary>|null}
type Sort='profile'|'bids'|'direct_messages'|'invitations'|'connects'|'value'
const columns:[Sort,string][]=[['profile','Profile'],['bids','Bid'],['direct_messages','Direct message'],['invitations','Invitation'],['connects','Connects recorded'],['value','Connects value (USD)']]
const range=(min:number,max:number)=>min===max?min.toLocaleString():`${min.toLocaleString()}–${max.toLocaleString()}`
// Calculate in cents using the user's chosen $0.15 per Connect rate.
const dollars=(connects:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format((connects*15)/100)
const dollarRange=(min:number,max:number)=>min===max?dollars(min):`${dollars(min)}–${dollars(max)}`
export function BiddingProfileReportTable({rows}:{rows:Row[]}) {
 const [sort,setSort]=useState<Sort>('profile'),[direction,setDirection]=useState<'asc'|'desc'>('asc')
 const connected=rows.flatMap(r=>r.connects?[r.connects]:[])
 const total=connected.reduce((sum,c)=>({spent_min:sum.spent_min+c.spent_min,spent_max:sum.spent_max+c.spent_max,returned_min:sum.returned_min+c.returned_min,returned_max:sum.returned_max+c.returned_max}),{spent_min:0,spent_max:0,returned_min:0,returned_max:0})
 const through=connected.map(c=>c.through_at).sort()[0]
 const sorted=[...rows].sort((a,b)=>{
  const label=a.label.localeCompare(b.label,undefined,{numeric:true,sensitivity:'base'})||a.id.localeCompare(b.id)
  if(sort==='profile')return direction==='asc'?label:-label
  const value=(r:Row)=>sort==='connects'||sort==='value'?r.connects?.spent_max??null:observedActivityCount(sort,r.counts,[r.coverage])
  const av=value(a),bv=value(b)
  if(av===null||bv===null)return av===bv?label:av===null?1:-1
  return (direction==='asc'?av-bv:bv-av)||label
 })
 const toggle=(key:Sort)=>{if(sort===key)setDirection(direction==='asc'?'desc':'asc');else{setSort(key);setDirection(key==='profile'?'asc':'desc')}}
 return <section className="mt-5 overflow-hidden rounded-xl border border-line bg-surface">
  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-5"><h2 className="font-semibold">By profile</h2><p className="text-xs text-soft">Click a column heading to sort</p></div>
  <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{columns.map(([key,label])=><th key={key} className="whitespace-nowrap p-4" aria-sort={sort===key?(direction==='asc'?'ascending':'descending'):'none'}><button type="button" onClick={()=>toggle(key)} className="inline-flex items-center gap-2 rounded text-left hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-4" aria-label={`${label}: sort ${sort===key&&direction==='asc'?'descending':sort===key?'ascending':key==='profile'?'ascending':'descending'}`}>{label}<span aria-hidden="true" className={sort===key?'':'text-soft'}>{sort===key?(direction==='asc'?'↑':'↓'):'↕'}</span></button></th>)}<th className="p-4">Coverage</th></tr></thead>
  <tbody>{sorted.map(p=><tr key={p.id} className="border-t border-line"><td className="p-4"><span className="font-medium">{p.label}</span>{p.username&&<span className="mt-1 block text-xs text-soft">{p.username}</span>}{p.conversions&&<><span className="mt-2 block text-xs font-medium">{p.conversions.total} projects started</span>{p.conversions.unmatched>0&&<span className="mt-1 block text-xs text-soft">{p.conversions.unmatched} source not linked</span>}</>}</td>{(['bids','direct_messages','invitations'] as const).map((key,i)=><td className="p-4 tabular-nums" key={key}>{observedActivityCount(key,p.counts,[p.coverage])??'—'}{p.conversions&&<span className="mt-1 block whitespace-nowrap text-xs text-soft">Converted projects: {p.conversions.sources[(['bid','direct_enquiry','invitation'] as const)[i]].projects} linked</span>}</td>)}
   <td className="p-4 tabular-nums">{p.connects?<><span className="font-medium">{range(p.connects.spent_min,p.connects.spent_max)}{!p.connects.complete?' (partial)':''}</span><span className="mt-1 block whitespace-nowrap text-xs text-soft">Returned {range(p.connects.returned_min,p.connects.returned_max)}</span></>:'—'}</td>
   <td className="whitespace-nowrap p-4 tabular-nums">{p.connects?<><span className="font-medium">{dollarRange(p.connects.spent_min,p.connects.spent_max)}{!p.connects.complete?' (partial)':''}</span><span className="mt-1 block text-xs text-soft">At $0.15 / Connect</span></>:'—'}</td>
   <td className="p-4 text-xs text-soft"><details><summary className="cursor-pointer">Details</summary><ul className="mt-2 max-w-sm space-y-2">{p.coverage?.issues.map(issue=><li key={issue}>{issue}</li>)}{p.connects?.issues.map(issue=><li key={issue}>{issue}</li>)}{!p.connects&&<li>No allocated amount is available for this profile and date range; this is not a confirmed zero.</li>}</ul></details></td>
  </tr>)}</tbody>{connected.length>0&&<tfoot className="border-t border-line bg-subtle"><tr><th colSpan={4} className="p-4 text-left">Connects total · {connected.length} profiles with recorded amounts</th><td className="p-4 tabular-nums"><strong>{range(total.spent_min,total.spent_max)}</strong><span className="mt-1 block whitespace-nowrap text-xs text-soft">Returned {range(total.returned_min,total.returned_max)}</span></td><td className="whitespace-nowrap p-4 tabular-nums"><strong>{dollarRange(total.spent_min,total.spent_max)}</strong></td><td/></tr></tfoot>}</table></div>
  <p className="border-t border-line p-4 text-xs text-soft">Converted projects are started contracts linked to that source. Projects with an unlinked source stay in the profile total; they are not assumed to be Bid or Direct message conversions. Counts use project start dates in the selected period and coverage is partial.</p>
  <p className="px-4 pb-4 text-xs leading-relaxed text-soft">Connects recorded includes Freelancer wallet debits and Agency charges uniquely matched by job and submission time. Shared Agency charges are not counted against multiple profiles. Unmatched Agency charges and Agency refunds are not allocated here; see each profile’s Details. Purchases and free awards are not refunds.</p>
  <p className="px-4 pb-4 text-xs text-soft">Dollar value = recorded Connects × $0.15, before returns and taxes. Partial figures are not a verified full cost of the bids above. This is a calculated value, not cash billed.</p>
  {through&&<p className="px-4 pb-4 text-xs text-soft">Connects checked through {new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date(through))} (India time).</p>}
 </section>
}
