import {cleanProfileText,phraseCount} from './profile-content-audit'
import {searchNotFound,type SearchResult} from './keyword-rankings'
export const AUDIT_SECTIONS={title:'Title',overview:'Overview',education:'Education',workHistory:'Work history sample',portfolio:'Portfolio sample',skills:'Skills',catalog:'Project Catalog',certifications:'Certifications',employment:'Employment'} as const
export type AuditSection=keyof typeof AUDIT_SECTIONS
export type PublicContent={capturedAt?:string;name:string|null;sections:Record<AuditSection,string|null>}
export type BenchmarkItem={key:string;position:number;status:'pending'|'complete'|'failed';content:PublicContent|null;fetchedAt:string|null;error?:string}
export type Benchmark={run_id:string;profile_id:string;keyword_id:string;items:BenchmarkItem[];status:string;created_at:string}
export type ComparisonObservation={runId:string;position:number|null;checkedCount:number;status:string;resultStatus:string;checkedAt:string|null}
/** Only compare positions from the exact search that supplied the competitors. */
export function comparisonRank(runId:string,observations:ComparisonObservation[]){
 const observation=observations.find(o=>o.runId===runId)
 if(!observation)return{label:'Not available for this search',checkedAt:null,partial:false}
 const label=observation.status!=='complete'?'Check incomplete':observation.position!==null?`Organic #${observation.position}`:observation.resultStatus==='identity_missing'?'Profile identity unavailable':observation.status==='complete'&&observation.resultStatus==='not_found'?searchNotFound(observation.checkedCount):'Coverage incomplete — position unknown'
 return{label,checkedAt:observation.checkedAt,partial:observation.status!=='complete'}
}
export type PublicSnapshot={profile_key:string;content:PublicContent|null;fetched_at:string|null;last_attempt_at:string|null;error:string|null}
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}
const listText=(v:unknown,fields:string[])=>Array.isArray(v)?v.slice(0,100).map(item=>{const row=record(item);return fields.map(field=>cleanProfileText(row[field])).filter(Boolean).join(' · ')}).filter(Boolean).join('\n').slice(0,30000)||null:null
/** Store public review fields only. Identity IDs, locations and contacts are excluded. */
export function parsePublicContent(payload:unknown):PublicContent{
 const root=record(payload),data=record(root.data),profile=record(data.talentProfileByProfileKey),personal=record(profile.personalData)
 const title=cleanProfileText(personal.title),overview=cleanProfileText(personal.description)
 if(!title&&!overview)throw Error('Public profile content unavailable')
 return{name:[cleanProfileText(personal.firstName),cleanProfileText(personal.lastName)].filter(Boolean).join(' ')||null,sections:{
  title,overview,education:listText(profile.educationRecords,['institutionName','degree','areaOfStudy']),
  employment:listText(profile.employmentRecords,['jobTitle','companyName','description']),skills:listText(profile.skills,['prettyName']),
  portfolio:root.portfolio_available===true?listText(root.portfolio_projects,['title','description']):null,
  workHistory:root.work_history_available===true?listText(root.work_history,['title']):null,catalog:null,certifications:null,
 }}
}
export function topOrganicFive(rows:SearchResult[]):BenchmarkItem[]{
 const seen=new Set<string>(),out:BenchmarkItem[]=[]
 let position=0
 for(const row of rows){if(row.boosted)continue;position++;if(seen.has(row.profile_key))continue;seen.add(row.profile_key);out.push({key:row.profile_key,position,status:'pending',content:null,fetchedAt:null});if(out.length===5)break}
 return out
}
export function sectionComparison(items:BenchmarkItem[],own:PublicContent|null,query:string){
 return(Object.keys(AUDIT_SECTIONS) as AuditSection[]).map(section=>{
  const available=items.filter(item=>item.status==='complete'&&item.content?.sections[section])
  return{section,available:available.length,matched:available.filter(item=>(phraseCount(item.content!.sections[section],query)??0)>0).length,own:phraseCount(own?.sections[section],query)}
 })
}
/** Shared phrases come from visible skill labels, rather than invented competitor intent. */
export function commonServices(items:BenchmarkItem[],own:PublicContent|null){
 const available=items.filter(i=>i.status==='complete'&&i.content?.sections.skills)
 const names=new Map<string,string>()
 for(const item of available)for(const phrase of item.content!.sections.skills!.split('\n'))if(phrase.length>=2)names.set(phrase.toLocaleLowerCase('en-US'),phrase)
 const ownAvailable=(Object.keys(AUDIT_SECTIONS) as AuditSection[]).filter(section=>!!cleanProfileText(own?.sections[section]))
 return [...names.values()].map(phrase=>{
  const sources=available.filter(i=>(phraseCount(i.content!.sections.skills,phrase)??0)>0).map(i=>({key:i.key,name:i.content!.name,position:i.position,skillTags:i.content!.sections.skills!.split('\n').filter(tag=>(phraseCount(tag,phrase)??0)>0)}))
  const ownSections=ownAvailable.filter(section=>(phraseCount(own!.sections[section],phrase)??0)>0)
  return{phrase,count:sources.length,available:available.length,own:ownAvailable.length?ownSections.length>0:null,ownSections,sources}
 }).filter(r=>r.count>=3).sort((a,b)=>b.count-a.count||a.phrase.localeCompare(b.phrase)).slice(0,12)
}

/** Review advice is based on saved evidence, never a claimed ranking cause. */
export function focusReview(own:PublicContent|null,competitor:PublicContent|null,keywords:{query:string;priority?:'primary'|'secondary'}[]){
 return keywords.filter(k=>k.priority==='primary').map(k=>{
  const title=phraseCount(own?.sections.title,k.query),overview=phraseCount(own?.sections.overview,k.query)
  const competitorTitle=phraseCount(competitor?.sections.title,k.query)
  const evidence=['portfolio','workHistory','employment'].some(section=>(phraseCount(own?.sections[section as AuditSection],k.query)??0)>0)
  const action=title===null?'Fetch your title before reviewing this keyword.':!title?'Review a natural title mention for this main service. Keep only the most relevant services in the title.':overview===null?'Fetch your description to check how this service is explained.':!overview?'Explain this main service in the opening description, with genuine deliverables and examples.':!evidence?'Title and description cover this keyword. Review a relevant case study or work example; missing samples may need a manual review.':'Keep this focus: the keyword appears in your title, description and available work evidence.'
  return{query:k.query,title,overview,competitorTitle,action:!title&&title!==null&&competitorTitle?`The competitor title includes this phrase. ${action}`:action}
 })
}
