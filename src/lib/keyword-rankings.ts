export type RankingKeyword={id:string;query:string;active:boolean;created_at:string}
export type RankingRun={id:string;keyword_id:string;reference_profile_id:string;kind:'ranking'|'demand';started_at:string;finished_at:string|null;status:'running'|'complete'|'partial'|'failed';checked_count:number;organic_checked:number;error:string|null;window_start:string|null;window_end:string|null;job_count:number|null}
export type RankingResult={run_id:string;profile_id:string;organic_position:number|null;result_position:number|null;boosted_position:number|null;status:'found'|'not_found'|'incomplete'|'identity_missing'}
export type SearchResult={profile_key:string;boosted:boolean}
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
