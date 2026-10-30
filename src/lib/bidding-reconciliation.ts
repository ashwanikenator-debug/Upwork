import type {ConnectsSnapshot} from './bidding-connects.ts'
import type {ProposalSnapshot} from './bidding-import.ts'
type Transaction=ConnectsSnapshot['profiles'][number]['transactions'][number]
export const canonicalJobId=(id:string|null)=>id?.replace(/^~02(?=\d+$)/,'')??null
/** Attribute only a unique job + submission-time match. Shared jobs alone are insufficient. */
export function reconcileAgencyConnects(personal:ConnectsSnapshot,proposals:ProposalSnapshot,agency:{transactions:(Transaction&{profileIds?:string[]})[];complete:boolean;profileIds?:string[]}){
 const result=structuredClone(personal),assigned=new Map<string,Transaction[]>(),proposalMatches=new Map<string,Set<string>>()
 const candidates=proposals.profiles.flatMap(p=>p.proposals.filter(n=>n.status!=='Pending'&&n.at&&n.jobId).map(n=>({profile:p.id,...n})))
 let unmatchedSpent=0
 const match=(t:Transaction)=>candidates.filter(n=>canonicalJobId(n.jobId)===canonicalJobId(t.jobId)&&t.jobId&&Math.abs(Date.parse(n.at!)-Date.parse(t.at))<=3000)
 for(const t of agency.transactions){
  if(t.type!=='Connects spent'||!Number.isSafeInteger(Number(t.amount))||Number(t.amount)>=0)continue
  const allowed=t.profileIds??agency.profileIds
  const hits=match(t).filter(n=>!allowed||allowed.includes(n.profile)),keys=new Set(hits.map(n=>`${n.profile}:${n.id}`))
  if(keys.size!==1){unmatchedSpent+=-Number(t.amount);continue}
  const h=hits[0];assigned.set(h.profile,[...(assigned.get(h.profile)??[]),t])
  if(t.reason==='Job application'){const ids=proposalMatches.get(h.profile)??new Set();ids.add(h.id);proposalMatches.set(h.profile,ids)}
 }
 const audit=[]
 for(const p of result.profiles){
  const agencyRows=assigned.get(p.id)??[],ids=proposalMatches.get(p.id)??new Set<string>()
  for(const t of p.transactions){if(t.type!=='Connects spent'||t.reason!=='Job application')continue;for(const n of match(t).filter(n=>n.profile===p.id))ids.add(n.id)}
  const eligible=proposals.profiles.find(n=>n.id===p.id)?.proposals.filter(n=>n.status!=='Pending'&&n.status!=='Activated')??[]
  const matched=eligible.filter(n=>ids.has(n.id)).length,agencySpent=agencyRows.reduce((sum,t)=>sum-Number(t.amount),0)
  p.transactions.push(...agencyRows)
  // Wallet history can be complete while cross-wallet attribution is still partial.
  p.complete=false
  p.issues=[...(p.issues??[]),`Includes ${agencySpent} Agency Connects matched by job and submission time, plus the Freelancer wallet. Application charges matched ${matched} of ${eligible.length} tracked proposals.`, 'Agency refunds and unmatched Agency charges are not allocated to a profile. These are recorded costs, not a verified full bid cost.']
  audit.push({profile:p.id,matched,total:eligible.length,agencySpent})
 }
 return{snapshot:result,audit,unmatchedSpent,agencyComplete:agency.complete}
}
