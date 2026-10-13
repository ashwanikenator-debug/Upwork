import { decodeEntities } from './upwork/text.ts'
export type ClientMention = {label:string;token:string}
export function extractMentions(body: string | null): ClientMention[] {
  const found=new Map<string,ClientMention>()
  for(const m of decodeEntities(body??'').matchAll(/<@(\d+:\d+)\|([^<>|\r\n]{1,120})>/g)) {
    const label=m[2].trim()
    if(label) found.set(m[1],{label,token:`<@${m[1]}|${label}>`})
  }
  return [...found.values()]
}
export function clientMentionTargets(rows: {mention_targets?:unknown;direction?:string;author_name?:string|null}[], roomName:string|null): ClientMention[] {
  const names=new Set([roomName?.split(',')[0]?.trim().toLowerCase(),...rows.filter(r=>r.direction==='inbound').map(r=>r.author_name?.trim().toLowerCase())].filter(Boolean))
  const tokens=new Map<string,ClientMention[]>()
  for(const row of rows) for(const item of Array.isArray(row.mention_targets)?row.mention_targets:[]) {
    if(!item || typeof item.label!=='string' || typeof item.token!=='string' || !names.has(item.label.trim().toLowerCase())) continue
    const parsed=extractMentions(item.token)
    if(parsed.length!==1 || parsed[0].label!==item.label || parsed[0].token!==item.token) continue
    const key=item.label.toLowerCase(), bucket=tokens.get(key)??[]
    if(!bucket.some(t=>t.token===item.token)) bucket.push(item)
    tokens.set(key,bucket)
  }
  // Same display name with different identities must not silently pick one.
  return [...tokens.values()].filter(t=>t.length===1).map(t=>t[0])
}
export function encodeClientMentions(body:string,targets:ClientMention[]) {
  // Preserve existing markup and URLs/emails. Only explicit @display-name tokens qualify.
  return body.split(/(<@[^>]+>|https?:\/\/\S+)/g).map(part=>{
    if(part.startsWith('<@')||/^https?:\/\//.test(part)) return part
    for(const target of [...targets].sort((a,b)=>b.label.length-a.label.length)) {
      const name=target.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
      part=part.replace(new RegExp(`(^|\\s)@${name}(?=$|[\\s,!.?:;])`,'gi'),(_m,space:string)=>space+target.token)
    }
    return part
  }).join('')
}
