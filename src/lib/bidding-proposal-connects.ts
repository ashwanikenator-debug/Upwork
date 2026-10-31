import type {ConnectsSnapshot} from './bidding-connects.ts'
import type {ProposalSnapshot} from './bidding-import.ts'
import {canonicalJobId} from './bidding-reconciliation.ts'

type Wallet={wallet:string;profileIds:string[];transactions:ConnectsSnapshot['profiles'][number]['transactions']}
export type ProposalConnects={profile_id:string;entity_key:string;spent_min:number;spent_max:number;application_min:number;application_max:number;issues:string[];fetched_at:string}
/** Match saved wallet debits to one proposal, never distribute a wallet total by bid count. */
export function matchProposalConnects(personal:ConnectsSnapshot,proposals:ProposalSnapshot,agencies:Wallet[]){
 const candidates=new Map<string,{profile:string;id:string;job:string;at:number}>(),conflicts=new Set<string>()
 for(const p of proposals.profiles)for(const n of p.proposals){
  const at=Date.parse(n.at??''),job=canonicalJobId(n.jobId),key=`${p.id}:${n.id}`
  if(n.status==='Pending'||!job||!Number.isFinite(at))continue
  const old=candidates.get(key)
  if(old&&(old.job!==job||old.at!==at))conflicts.add(key)
  candidates.set(key,{profile:p.id,id:n.id,job,at})
 }
 for(const key of conflicts)candidates.delete(key)
 const wallets:Wallet[]=[...personal.profiles.map(p=>({wallet:p.wallet,profileIds:[p.id],transactions:p.transactions})),...agencies]
 const walletIds=new Set<string>()
 for(const w of wallets){if(!w.wallet||walletIds.has(w.wallet))throw Error('Wallet identity must be unique');walletIds.add(w.wallet)}
 const rows=new Map<string,ProposalConnects>(),seen=new Set<string>()
 let unmatched=0
 for(const wallet of wallets)for(const t of wallet.transactions){
  const amount=Number(t.amount),at=Date.parse(t.at),job=canonicalJobId(t.jobId)
  if(t.type!=='Connects spent'||!Number.isSafeInteger(amount)||amount>=0||!Number.isFinite(at))continue
  if(at<Date.parse(personal.from)||at>Date.parse(personal.to))continue
  const hits=[...candidates.values()].filter(p=>job&&p.job===job&&wallet.profileIds.includes(p.profile)&&Math.abs(p.at-at)<=3000)
  if(hits.length!==1){unmatched++;continue}
  const p=hits[0],key=`${p.profile}:${p.id}`,fingerprint=JSON.stringify([wallet.wallet,t.at,t.amount,t.type,t.reason,job]),duplicate=seen.has(fingerprint)
  seen.add(fingerprint)
  const row=rows.get(key)??{profile_id:p.profile,entity_key:`proposal:${p.id}`,spent_min:0,spent_max:0,application_min:0,application_max:0,issues:['Matched wallet debits only. Refunds are not deducted; unmatched or later boost charges may be missing.'],fetched_at:personal.finishedAt}
  row.spent_max-=amount;if(!duplicate)row.spent_min-=amount
  if(t.reason==='Job application'){row.application_max-=amount;if(!duplicate)row.application_min-=amount}
  if(duplicate&&!row.issues.includes('Identical wallet rows lack transaction IDs; the amount is shown as a range.'))row.issues.push('Identical wallet rows lack transaction IDs; the amount is shown as a range.')
  rows.set(key,row)
 }
 return{items:[...rows.values()],unmatched}
}
