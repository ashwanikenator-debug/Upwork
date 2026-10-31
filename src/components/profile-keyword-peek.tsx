'use client'
import {useEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import {buttonClass} from '@/components/ui'
import {formatDateTime} from '@/lib/format'
import {positionChange,type RankingKeyword,type RankingRun,type RankingResult} from '@/lib/keyword-rankings'
import type {TrackerOptions} from '@/lib/bidding-tracker'

/** Saved observations only: opening this panel never performs a new search. */
export function ProfileKeywordPeek({profile,keywords,runs,results,account,selectedKeyword,onSelect,onClose,focusOnOpen}:{
 profile:TrackerOptions['profiles'][number];keywords:RankingKeyword[];runs:RankingRun[];results:RankingResult[];account:string;selectedKeyword:string;onSelect:(id:string)=>void;onClose:()=>void;focusOnOpen:boolean
}){
 const panel=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  let closeTimer:ReturnType<typeof setTimeout>|undefined
  const pointer=(event:PointerEvent)=>{
   if(focusOnOpen)return
   if(closeTimer)clearTimeout(closeTimer)
   const target=event.target
   if(target instanceof Element&&(panel.current?.contains(target)||target.closest('[data-profile-peek]')?.getAttribute('data-profile-peek')===profile.id))return
   closeTimer=setTimeout(onClose,350)
  }
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose()}
  document.addEventListener('keydown',escape)
  document.addEventListener('pointerover',pointer)
  if(focusOnOpen)panel.current?.focus()
  return()=>{document.removeEventListener('keydown',escape);document.removeEventListener('pointerover',pointer);if(closeTimer)clearTimeout(closeTimer)}
 },[onClose,focusOnOpen,profile.id])
 const rows=keywords.map(keyword=>{
  const history=runs.filter(r=>r.kind==='ranking'&&r.keyword_id===keyword.id),complete=history.filter(r=>r.status==='complete'),run=complete[0]??history.find(r=>r.status==='partial')
  const result=run?results.find(r=>r.run_id===run.id&&r.profile_id===profile.id):undefined
  const prior=complete[1]?results.find(r=>r.run_id===complete[1].id&&r.profile_id===profile.id):undefined
  const change=run?.status==='complete'?positionChange(result?.organic_position??null,prior?.organic_position??null):null
  const attempt=history[0]
  const status=!result?(attempt?.status==='failed'?'Check failed':attempt?.status==='running'?'Checking...':'Not checked'):result.status==='identity_missing'?'Profile identity unavailable':result.status==='not_found'?`Not found in ${run?.checked_count} results`:result.status==='incomplete'?'Coverage incomplete':run?.status==='partial'?'Partial scan':'Complete scan'
  return{keyword,run,result,change,attempt,status,found:result?.organic_position!=null||result?.boosted_position!=null}
 })
 const found=rows.filter(r=>r.found),other=rows.filter(r=>!r.found)
 const renderRow=({keyword,run,result,change,attempt,status}:typeof rows[number])=><li key={keyword.id} className={`rounded-lg border p-3 ${keyword.id===selectedKeyword?'border-line-strong bg-sunk':'border-line bg-surface'}`}>
  <div className="flex items-start justify-between gap-4">
   <button className="text-left text-sm font-medium underline decoration-dotted underline-offset-4 hover:text-action focus-visible:outline-2" onClick={()=>onSelect(keyword.id)}>{keyword.query}</button>
   <div className="shrink-0 text-right">
    {result?.organic_position!=null?<span className="text-sm font-semibold tabular-nums">Organic #{result.organic_position}</span>:result?.boosted_position!=null?<span className="text-xs text-soft">Paid only</span>:<span className="text-xs text-soft">No rank available</span>}
    {result?.boosted_position!=null&&<div className="mt-1 text-xs text-soft">Paid slot {result.boosted_position}</div>}
    {change!==null&&<div className={`mt-1 text-xs ${change<0?'text-warn':change>0?'text-ok':'text-soft'}`}>{change===0?'No change':`${change>0?'↑':'↓'} ${Math.abs(change)} places`}</div>}
   </div>
  </div>
  <div className="mt-2 flex flex-wrap justify-between gap-1 text-xs text-soft"><span>{status}</span><span>{run?formatDateTime(run.finished_at):attempt?formatDateTime(attempt.finished_at??attempt.started_at):'No observation yet'}</span></div>
  {attempt&&run&&attempt.id!==run.id&&<p className="mt-1 text-xs text-warn">Latest attempt incomplete; showing previous {run.status==='complete'?'complete check':'partial observations'}.</p>}
 </li>
 return createPortal(<div ref={panel} id="profile-keyword-peek" role="dialog" aria-modal="false" aria-labelledby="profile-keyword-peek-title" tabIndex={-1} className="fixed left-3 right-3 top-20 z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl border border-line-strong bg-surface shadow-xl outline-none sm:left-auto sm:right-6 sm:w-[min(30rem,calc(100%-3rem))]">
  <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-surface p-4"><div><h2 id="profile-keyword-peek-title" className="font-semibold">{profile.label}</h2><p className="mt-1 text-xs text-soft">{profile.username||'Username not added'} · Keyword rankings</p></div><button className={buttonClass('quiet','sm')} onClick={onClose} aria-label="Close keyword positions">Close</button></div>
  <div className="space-y-4 p-4">
   <p className="rounded-lg bg-sunk p-3 text-xs leading-5 text-soft"><strong className="text-ink">Rank is a search position, not a score.</strong> Organic #16 means the 16th unpaid result for that keyword. Lower is better. Paid placements are separate.</p>
   <section aria-label="Keywords where this profile was found"><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-soft">Found in {found.length} of {keywords.length} tracked keywords</h3>{found.length?<ul className="space-y-2">{found.map(renderRow)}</ul>:<p className="text-sm text-soft">No ranking observed yet. Unchecked or incomplete searches do not establish absence.</p>}</section>
   {!!other.length&&<details className="rounded-lg border border-line p-3"><summary className="cursor-pointer text-sm font-medium">Other keywords ({other.length})<span className="mt-1 block text-xs font-normal text-soft">Unchecked, incomplete or not found in checked results</span></summary><ul className="mt-3 space-y-2">{other.map(renderRow)}</ul></details>}
   <p className="border-t border-line pt-3 text-xs leading-5 text-soft">Search account: {account}. Select any keyword for its full report. These are saved observations; positions can vary by account and time.</p>
  </div>
 </div>,document.body)
}
