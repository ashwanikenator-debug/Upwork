export type ConnectsSummary={profile_id:string;spent_min:number;spent_max:number;returned_min:number;returned_max:number;complete:boolean;issues:string[];fetched_at:string;through_at:string}
export type ConnectsReport={profiles:ConnectsSummary[]}
export type ConnectsSnapshot={from:string;to:string;finishedAt:string;profiles:{id:string;wallet:string;complete:boolean;error?:string;issues?:string[];transactions:{at:string;amount:string;type:string;reason:string;jobId:string|null}[]}[]}
export function normalizeConnects(snapshot:ConnectsSnapshot){
 const day=(value:string)=>new Date(Date.parse(value)+330*60_000).toISOString().slice(0,10)
 const daily:{profile_id:string;day:string;spent_min:number;spent_max:number;returned_min:number;returned_max:number}[]=[],coverage:{profile_id:string;period_start:string;period_end:string;complete:boolean;issues:string[];fetched_at:string;through_at:string}[]=[]
 for(const p of snapshot.profiles){const rows=new Map<string,typeof daily[number]>(),seen=new Set<string>(),issues:string[]=[...(p.issues??[])];let complete=p.complete
  if(snapshot.profiles.some(other=>other.id!==p.id&&other.wallet===p.wallet)){issues.push('This wallet is shared across connected profiles; profile attribution needs reconciliation.');complete=false;coverage.push({profile_id:p.id,period_start:day(snapshot.from),period_end:day(snapshot.to),complete,issues,fetched_at:snapshot.finishedAt,through_at:snapshot.to});continue}
  for(const t of p.transactions){if(!Number.isFinite(Date.parse(t.at))){complete=false;issues.push('A transaction date is unavailable.');continue}if(Date.parse(t.at)<Date.parse(snapshot.from)||Date.parse(t.at)>Date.parse(snapshot.to))continue
   if(!['Connects spent','Connects refunded'].includes(t.type))continue // Purchases, free awards and subscription credits are not refunds.
   const amount=Number(t.amount);if(!Number.isSafeInteger(amount)||(t.type==='Connects spent'?amount>0:amount<0)){complete=false;issues.push('A transaction amount could not be verified.');continue}
   const date=day(t.at),row=rows.get(date)??{profile_id:p.id,day:date,spent_min:0,spent_max:0,returned_min:0,returned_max:0}
   const fingerprint=JSON.stringify([t.at,t.type,t.amount,t.reason,t.jobId]),duplicate=seen.has(fingerprint);seen.add(fingerprint)
   const quantity=Math.abs(amount)
   if(t.type==='Connects spent'){row.spent_max+=quantity;if(!duplicate)row.spent_min+=quantity}else{row.returned_max+=quantity;if(!duplicate)row.returned_min+=quantity}
   if(duplicate)issues.push('Upwork returned identical rows without transaction IDs; affected amounts show a range rather than an assumed exact total.')
   rows.set(date,row)
  }
  daily.push(...rows.values());if(!complete)issues.push('Connects figures are partial: history coverage or cross-wallet attribution is incomplete.')
  coverage.push({profile_id:p.id,period_start:day(snapshot.from),period_end:day(snapshot.to),complete,issues:[...new Set(issues)],fetched_at:snapshot.finishedAt,through_at:snapshot.to})
 }
 return{daily,coverage}
}
