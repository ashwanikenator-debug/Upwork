export type RankingKeyword={id:string;query:string;active:boolean;created_at:string;is_default?:boolean;priority?:'primary'|'secondary'}
export type RankingRun={id:string;keyword_id:string;reference_profile_id:string;kind:'ranking'|'demand';started_at:string;finished_at:string|null;status:'running'|'complete'|'partial'|'failed';checked_count:number;organic_checked:number;error:string|null;window_start:string|null;window_end:string|null;job_count:number|null;local_refusal?:boolean}
export type RankingResult={run_id:string;profile_id:string;organic_position:number|null;result_position:number|null;boosted_position:number|null;status:'found'|'not_found'|'incomplete'|'identity_missing'}
export const RANKING_RESULT_LIMIT=100
export const searchNotFound=(checked:number)=>checked===RANKING_RESULT_LIMIT?'Search not found · first 100 result slots checked':`Search not found · all ${checked} results checked`
export type SearchResult={profile_key:string;boosted:boolean}
export function rankingCheckState(row:{run?:RankingRun;attempt?:RankingRun;result?:RankingResult},jobs:{keyword_id:string|null;status:string;error:string|null;retry_at?:string|null;requested_at?:string|null;fresh_required?:boolean;automation_paused?:boolean}[],keywordId:string,now=Date.now()){
 const savedAt=row.run?.finished_at?Date.parse(row.run.finished_at):NaN
 const pending=jobs.find(j=>{const satisfiedAt=j.fresh_required&&row.run?Date.parse(row.run.started_at):savedAt;return j.keyword_id===keywordId&&['running','queued'].includes(j.status)&&!(j.requested_at&&Number.isFinite(satisfiedAt)&&Date.parse(j.requested_at)<=satisfiedAt)})
 const controlPaused=pending?.automation_paused&&pending.status==='queued'
 const retryAt=!controlPaused&&pending?.retry_at&&Date.parse(pending.retry_at)>now?pending.retry_at:null
 const paused=pending?.status==='queued'&&!!retryAt
 const latestFailure=(row.attempt?.status==='failed'||row.attempt?.status==='partial')&&(!Number.isFinite(savedAt)||Date.parse(row.attempt.started_at)>savedAt)
 const reason=controlPaused?'Automatic checks are off in Automation controls. Saved positions are retained.':paused?pending?.error??null:!pending&&latestFailure?row.attempt?.error??null:null
 const updateLabel=controlPaused?'Automatic checks off':pending?.status==='running'?'Checking now':paused?'Paused · automatic retry':pending?'Fresh check queued':null
 const label=row.result?.status==='identity_missing'?'Profile identity unavailable':row.result?.status==='not_found'&&row.run?.status==='complete'?searchNotFound(row.run.checked_count):row.run?row.run.status==='partial'?`Position unknown · ${row.run.checked_count} results checked (partial scan)`:'Position unavailable for this saved check':updateLabel??(row.attempt?.local_refusal?'Paused before search':row.attempt?.status==='failed'?'Check failed':row.attempt?.status==='partial'?`Check incomplete · ${row.attempt.checked_count} results verified`:'Not checked')
 return{label,updateLabel,reason,retryAt}
}
/** One observation per keyword, from one reference account. Paid-only hits do not count as organic rankings. */
export function profileKeywordVisibility(profileId:string,referenceId:string,keywords:RankingKeyword[],runs:RankingRun[],results:RankingResult[]){
 const scoped=runs.filter(r=>r.reference_profile_id===referenceId&&r.kind==='ranking').sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at))
 const rows=keywords.map(keyword=>{
  const history=scoped.filter(r=>r.keyword_id===keyword.id),complete=history.filter(r=>r.status==='complete'),run=complete[0]
  const result=run?results.find(r=>r.run_id===run.id&&r.profile_id===profileId):undefined
  const prior=complete[1]?results.find(r=>r.run_id===complete[1].id&&r.profile_id===profileId):undefined
  return{keyword,run,result,attempt:history[0],change:run?.status==='complete'?positionChange(result?.organic_position??null,prior?.organic_position??null):null}
 })
 const organicCount=rows.filter(r=>r.result?.organic_position!=null).length
 const paidCount=rows.filter(r=>r.result?.boosted_position!=null).length
 const observedCount=rows.filter(r=>r.result&&r.result.status!=='identity_missing').length
 const completeCount=rows.filter(r=>r.run?.status==='complete'&&r.result&&r.result.status!=='identity_missing').length
 const partialCount=rows.filter(r=>!r.run&&r.attempt?.status==='partial').length
 const lastObservedAt=rows.map(r=>r.result?r.run?.finished_at:null).filter((s):s is string=>!!s).sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??null
 return{rows,organicCount,paidCount,observedCount,completeCount,partialCount,unavailableCount:keywords.length-observedCount-partialCount,lastObservedAt}
}
export function profileKey(url:string|null|undefined){
 if(!url)return null
 try{const u=new URL(url);if(u.protocol!=='https:'||!['upwork.com','www.upwork.com'].includes(u.hostname)||u.username||u.password||u.port)return null;return u.pathname.match(/^\/freelancers\/(~[a-zA-Z0-9]+)\/?$/)?.[1]??null}catch{return null}
}
export function parseRankingPage(value:unknown):{items:SearchResult[];hasMore:boolean;nextOffset:number|null}{
 const r=value as Record<string,unknown>
 if(!r||!Array.isArray(r.freelancers)||typeof r.hasMore!=='boolean'||r.freelancers.length>25)throw Error('Search response could not be verified')
 const items=r.freelancers.map((v:unknown)=>{const n=v as Record<string,unknown>;if(!n||typeof n.profile_key!=='string'||!/^~[a-zA-Z0-9]+$/.test(n.profile_key)||typeof n.boosted!=='boolean')throw Error('Search identity or paid-placement flag missing');return{profile_key:n.profile_key,boosted:n.boosted}})
 return{items,hasMore:r.hasMore,nextOffset:Number.isInteger(r.next_offset)?r.next_offset as number:null}
}
export function rankProfiles(profiles:{id:string;profileUrl?:string|null}[],rows:SearchResult[],complete:boolean):Omit<RankingResult,'run_id'>[]{
 return profiles.map(p=>{const key=profileKey(p.profileUrl);let organic=0,organicPosition:number|null=null,resultPosition:number|null=null,boostedPosition:number|null=null
  rows.forEach((r,i)=>{if(!r.boosted)organic++;if(r.profile_key===key){if(r.boosted)boostedPosition??=i+1;else{organicPosition??=organic;resultPosition??=i+1}}})
  return{profile_id:p.id,organic_position:organicPosition,result_position:resultPosition,boosted_position:boostedPosition,status:!key?'identity_missing':organicPosition!==null||boostedPosition!==null?'found':complete?'not_found':'incomplete'}
 })
}
export function positionChange(current:number|null,previous:number|null){return current===null||previous===null?null:previous-current}
export type DemandJob={id:string;publishedAt:number}
export function parseDemandPage(value:unknown){
 const r=value as Record<string,unknown>,page=r?.pageInfo as Record<string,unknown>
 if(!r||!Array.isArray(r.jobs)||!page||typeof page.hasNextPage!=='boolean'||r.jobs.length>10)throw Error('Job search response could not be verified')
 if((Array.isArray(r.filters_ignored)&&r.filters_ignored.length)||(Array.isArray(r.filters_rejected)&&r.filters_rejected.length))throw Error('Search filters were not applied')
 const jobs:DemandJob[]=r.jobs.map((v:unknown)=>{const j=v as Record<string,unknown>,date=j?.published_date
  if(!j||typeof j.id!=='string'||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(date)||!Number.isFinite(Date.parse(date)))throw Error('Job identity or publication date unavailable')
  return{id:j.id,publishedAt:Date.parse(date)}
 })
 return{jobs,hasMore:page.hasNextPage,cursor:typeof page.endCursor==='string'?page.endCursor:null}
}
export function countDemand(jobs:DemandJob[],start:string,end:string){
 const from=Date.parse(start),to=Date.parse(end)
 return new Set(jobs.filter(j=>j.publishedAt>=from&&j.publishedAt<to).map(j=>j.id)).size
}

/** Background work must never silently change the account used to view saved ranks. */
export function savedRankingReference(profiles:{id:string;connected:boolean;label:string}[],requested?:string){
 const connected=profiles.filter(p=>p.connected)
 return connected.find(p=>p.id===requested)?.id??[...connected].sort((a,b)=>a.label.localeCompare(b.label)||a.id.localeCompare(b.id))[0]?.id??''
}

/** One latest verified check per keyword/account; partial work still counts as checked. */
export function keywordCheckSummary(keywords:{id:string}[],runs:RankingRun[],referenceId:string,now=Date.now()){
 const ids=new Set(keywords.map(k=>k.id)),latest=new Map<string,RankingRun>()
 for(const run of runs){
  const time=run.finished_at?Date.parse(run.finished_at):NaN
  if(run.kind!=='ranking'||run.reference_profile_id!==referenceId||!ids.has(run.keyword_id)||!['complete','partial'].includes(run.status)||run.checked_count<0||(run.status==='partial'&&run.checked_count===0)||!Number.isFinite(time)||time<=now-7*86400_000||time>now)continue
  const previous=latest.get(run.keyword_id)
  if(!previous||time>Date.parse(previous.finished_at!))latest.set(run.keyword_id,run)
 }
 const complete=[...latest.values()].filter(r=>r.status==='complete').length,partial=latest.size-complete
 return{total:ids.size,checked:latest.size,complete,partial,unchecked:ids.size-latest.size}
}
