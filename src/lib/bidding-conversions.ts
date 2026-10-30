export type ConversionSource='bid'|'invitation'|'direct_enquiry'
export type ImportedContract={profile_id:string;contract_id:string;started_at:string;title:string|null;status:string|null;entity_key:string|null;source:ConversionSource|null;source_verified:boolean|null;activity_at:string|null}
export type ConversionReport={contracts:ImportedContract[];coverage:{profile_id:string;complete:boolean;issues:string[];fetched_at:string}[]}
const indiaDay=(at:string)=>new Date(Date.parse(at)+330*60_000).toISOString().slice(0,10)
export function conversionSummary(report:ConversionReport,from:string,to:string){
 const contracts=[...new Map(report.contracts.map(c=>[c.contract_id,c])).values()]
 const sources:Record<ConversionSource,{projects:number;convertedActivities:number;provisional:boolean}>={bid:{projects:0,convertedActivities:0,provisional:false},invitation:{projects:0,convertedActivities:0,provisional:false},direct_enquiry:{projects:0,convertedActivities:0,provisional:false}}
 for(const source of Object.keys(sources) as ConversionSource[]){
  const matching=contracts.filter(c=>c.source===source)
  sources[source]={projects:matching.length,provisional:matching.some(c=>!c.source_verified),convertedActivities:new Set(matching.filter(c=>c.entity_key&&c.activity_at&&indiaDay(c.activity_at)>=from&&indiaDay(c.activity_at)<=to).map(c=>`${c.profile_id}:${c.entity_key}`)).size}
 }
 return {total:contracts.length,unmatched:contracts.filter(c=>!c.source).length,sources}
}
export function observedConversionRate(converted:number,total:number){
 return total>0&&converted<=total?`${(100*converted/total).toFixed(1)}%`:null
}
