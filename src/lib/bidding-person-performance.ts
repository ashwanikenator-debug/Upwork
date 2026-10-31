import type {UpworkBiddingReport} from './bidding-import.ts'
import type {ConnectsReport} from './bidding-connects.ts'
import {conversionSummary,type ConversionReport} from './bidding-conversions.ts'

type Person={id:string;name:string;role:string}
type Profile={id:string;label:string;username?:string|null}
type Assignment={profile_id:string;bidder_id:string;handler_ids:string[]}
/** Current primary-profile scope only: never claims historical personal authorship. */
export function personPerformance(people:Person[],profiles:Profile[],assignments:Assignment[],activity:UpworkBiddingReport|null,connects:ConnectsReport|null,projects:ConversionReport|null,from:string,to:string){
 return people.map(person=>{
  const primaryIds=new Set(assignments.filter(a=>a.bidder_id===person.id).map(a=>a.profile_id))
  const primary=profiles.filter(p=>primaryIds.has(p.id))
  const ids=new Set(primary.map(p=>p.id))
  const handlers=profiles.filter(p=>!ids.has(p.id)&&assignments.some(a=>a.profile_id===p.id&&a.handler_ids.includes(person.id)))
  const rows=activity?.profiles.filter(p=>ids.has(p.profile_id))??[]
  const missingActivity=primary.filter(p=>!activity||!activity.coverage.some(c=>c.profile_id===p.id)&&!rows.some(c=>c.profile_id===p.id)).length
  const wallets=connects?.profiles.filter(p=>ids.has(p.profile_id))??[]
  const knownActivity=activity&&primary.length&&missingActivity<primary.length
  const scoped=projects?{contracts:projects.contracts.filter(c=>ids.has(c.profile_id)),coverage:projects.coverage.filter(c=>ids.has(c.profile_id))}:null
  const projectKnown=scoped&&primary.length&&(scoped.contracts.length||scoped.coverage.length)
  return {person,primary,handlers,
   activity:knownActivity?{bids:rows.reduce((s,r)=>s+r.bids,0),direct:rows.reduce((s,r)=>s+r.direct_messages,0),invitations:rows.reduce((s,r)=>s+r.invitations,0),provisional:rows.some(r=>r.provisional>0),partial:missingActivity>0||primary.some(p=>!activity.coverage.some(c=>c.profile_id===p.id&&c.period_start<=from&&c.period_end>=to&&c.proposals_complete&&c.direct_complete&&c.invitations_complete))}:null,
   connects:wallets.length?{min:wallets.reduce((s,r)=>s+r.spent_min,0),max:wallets.reduce((s,r)=>s+r.spent_max,0),returnedMin:wallets.reduce((s,r)=>s+r.returned_min,0),returnedMax:wallets.reduce((s,r)=>s+r.returned_max,0),partial:wallets.length<primary.length||wallets.some(w=>!w.complete)}:null,
   projects:projectKnown?conversionSummary(scoped,from,to):null,
   projectsPartial:!scoped||primary.some(p=>!scoped.coverage.some(c=>c.profile_id===p.id&&c.complete)),
  }
 })
}
