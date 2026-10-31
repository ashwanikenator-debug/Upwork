export type ProfileContent={profile_id:string;title:string|null;description:string|null;skills:string[];fetched_at:string|null;last_attempt_at:string|null;portfolio_text:string|null;portfolio_updated_at:string|null}
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}
const text=(v:unknown)=>typeof v==='string'&&v.trim()?v.trim():null
export function parseProfileContent(payload:unknown){
 const data=record(record(payload).data),personal=record(data.personalData)
 const title=text(personal.title),description=text(personal.description)
 const skills=Array.isArray(data.skills)?data.skills.flatMap(s=>{const r=record(s),name=text(r.prettyName)??text(r.skill);return name?[name]:[]}):[]
 if(!title&&!description&&!skills.length)throw Error('Profile content unavailable')
 return{title,description,skills}
}
/** Literal phrase presence is a content review aid, never a ranking score. */
export function keywordPresence(content:string|null|undefined,keyword:string):boolean|null{
 if(!content?.trim())return null
 const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ')
 const phrase=normalize(keyword)
 return phrase?(` ${normalize(content)} `).includes(` ${phrase} `):false
}
