'use client'
import Link from 'next/link'
import {useMemo} from 'react'
import {profileKeywordVisibility,type RankingKeyword,type RankingRun,type RankingResult} from '@/lib/keyword-rankings'
import {formatDateTime} from '@/lib/format'
import type {TrackerOptions} from '@/lib/bidding-tracker'

export function ProfileVisibilityOverview({profiles,keywords,targets,runs,results,referenceId,openProfile,onHover,onOpen}:{
 targets:{profile_id:string;keyword_id:string}[];profiles:TrackerOptions['profiles'];keywords:RankingKeyword[];runs:RankingRun[];results:RankingResult[];referenceId:string;openProfile?:string;onHover:(id:string)=>void;onOpen:(id:string,trigger:HTMLButtonElement)=>void
}){
 const summaries=useMemo(()=>new Map(profiles.map(profile=>{const selected=keywords.filter(k=>targets.some(t=>t.profile_id===profile.id&&t.keyword_id===k.id));return[profile.id,profileKeywordVisibility(profile.id,referenceId,selected,runs,results)]})),[profiles,keywords,targets,runs,results,referenceId])
 return <section className="space-y-3" aria-label="Keyword coverage by profile">
  <div><h2 className="font-semibold">How many keywords does each profile rank for?</h2><p className="mt-1 text-sm text-soft">Open a profile for its content review and recommendations. Hover or click its keyword count for rankings.</p></div>
  <p className="text-xs leading-5 text-soft">Only completed searches count toward rankings. A search checks the first 100 result slots, including repeat appearances, or all available slots if Upwork returns fewer.</p>
  <div className="overflow-x-auto rounded-xl border border-line bg-surface"><table className="w-full min-w-[700px] text-left text-sm">
   <thead className="border-b border-line bg-sunk text-xs text-soft"><tr>{['Profile','Keywords ranked · Organic','Paid keywords','Check coverage','Last observation'].map(label=><th key={label} className="px-5 py-4 font-medium">{label}</th>)}</tr></thead>
   <tbody>{profiles.map(profile=>{
    const selected=keywords.filter(k=>targets.some(t=>t.profile_id===profile.id&&t.keyword_id===k.id))
    const v=summaries.get(profile.id)!
    const trigger={ 'data-profile-peek':profile.id,'aria-haspopup':'dialog' as const,'aria-expanded':openProfile===profile.id,'aria-controls':openProfile===profile.id?'profile-keyword-peek':undefined,onMouseEnter:()=>onHover(profile.id),onClick:(event:React.MouseEvent<HTMLButtonElement>)=>onOpen(profile.id,event.currentTarget)}
    return <tr key={profile.id} className="border-b border-line last:border-0 hover:bg-sunk/40">
     <td className="px-5 py-4"><Link href={`/bidding/rankings/${profile.id}?reference=${referenceId}`} className="text-left font-medium underline underline-offset-4 focus-visible:outline-2">{profile.label}</Link><p className="mt-1 text-xs text-soft">{profile.username||'Username not added'}{profile.profileUrl&&<> · <a className="underline" href={profile.profileUrl} target="_blank" rel="noreferrer">Open profile</a></>}</p></td>
     <td className="px-5 py-4"><button {...trigger} aria-label={`View ${profile.label} keyword count and rankings`} className="rounded-lg bg-sunk px-3 py-2 text-base font-semibold tabular-nums underline decoration-dotted underline-offset-4 focus-visible:outline-2">{v.organicCount?`${v.organicCount} ${v.organicCount===1?'keyword':'keywords'}`:!selected.length?'—':v.completeCount===selected.length?'Search not found':'Awaiting full checks'}</button><p className="mt-1 text-xs text-soft">{selected.length?`${selected.length} keywords tracked`:'No keywords selected'}</p></td>
     <td className="px-5 py-4 tabular-nums">{v.paidCount||(v.completeCount===selected.length&&selected.length?0:'—')}</td>
     <td className="px-5 py-4 text-xs text-soft"><span className={v.completeCount<selected.length?'text-warn':''}>{v.completeCount} / {selected.length} complete</span>{v.partialCount>0&&<p className="mt-1">{v.partialCount} incomplete</p>}{v.unavailableCount>0&&<p className="mt-1">{v.unavailableCount} without results</p>}</td>
     <td className="px-5 py-4 text-xs text-soft">{formatDateTime(v.lastObservedAt)}</td>
    </tr>
   })}</tbody>
  </table>{!profiles.length&&<p className="p-6 text-sm text-soft">No matching profiles.</p>}</div>
 </section>
}
