export type ProfileContent={profile_id:string;title:string|null;description:string|null;skills:string[];fetched_at:string|null;last_attempt_at:string|null;portfolio_text:string|null;portfolio_updated_at:string|null;employment_text?:string|null;audit_sections?:import('./profile-benchmarks').PublicContent|null}
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}
export const cleanProfileText=(v:unknown)=>typeof v==='string'?v.replace(/<\/?untrusted_participant_content>/gi,'').trim()||null:null
const text=cleanProfileText
export function parseProfileContent(payload:unknown){
 const data=record(record(payload).data),personal=record(data.personalData)
 const title=text(personal.title),description=text(personal.description)
 const skills=Array.isArray(data.skills)?data.skills.flatMap(s=>{const r=record(s),name=text(r.prettyName)??text(r.skill);return name?[name]:[]}):[]
 if(!title&&!description&&!skills.length)throw Error('Profile content unavailable')
 const employment=Array.isArray(data.employmentHistory)?data.employmentHistory:null
 const employment_text=employment?employment.flatMap(item=>{const r=record(item);return [text(r.title),text(r.description),text(r.company)].filter(Boolean)}).join('\n')||null:null
 return{title,description,skills,employment_text}
}
/** Literal phrase presence is a content review aid, never a ranking score. */
export function keywordPresence(content:string|null|undefined,keyword:string):boolean|null{
 content=cleanProfileText(content)
 if(!content)return null
 const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ')
 const phrase=normalize(keyword)
 return phrase?(` ${normalize(content)} `).includes(` ${phrase} `):false
}

/** Counts exact normalized phrases; repeats never increase unique keyword coverage. */
export function phraseCount(content:string|null|undefined,keyword:string):number|null{
 const clean=cleanProfileText(content)
 if(!clean)return null
 const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ')
 const phrase=normalize(keyword)
 if(!phrase)return 0
 const words=normalize(clean).split(' '),target=phrase.split(' ')
 let count=0
 for(let i=0;i<=words.length-target.length;i++)if(target.every((word,j)=>words[i+j]===word))count++
 return count
}
export function contentCoverage(fields:(string|null|undefined)[],keywords:string[]){
 const unique=[...new Set(keywords.map(k=>k.trim().toLocaleLowerCase('en-US')).filter(Boolean))]
 const available=fields.filter(v=>!!cleanProfileText(v))
 const covered=available.length?unique.filter(k=>available.some(v=>(phraseCount(v,k)??0)>0)).length:null
 return{covered,total:unique.length,score:covered!==null&&unique.length?Math.round(100*covered/unique.length):null,availableFields:available.length}
}
