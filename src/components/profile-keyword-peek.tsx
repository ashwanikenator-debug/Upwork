'use client'

import {useEffect,useRef} from 'react'

import {createPortal} from 'react-dom'

import {buttonClass} from '@/components/ui'

import {formatDateTime} from '@/lib/format'

import {positionChange,type RankingKeyword,type RankingRun,type RankingResult} from '@/lib/keyword-rankings'

import type {TrackerOptions} from '@/lib/bidding-tracker'



/** A single hover/click panel, outside the scrolling table so it is never clipped. */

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

 return createPortal(<div ref={panel} id="profile-keyword-peek" role="dialog" aria-modal="false" aria-labelledby="profile-keyword-peek-title" tabIndex={-1} className="fixed left-3 right-3 top-20 z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl border border-line-strong bg-surface shadow-xl outline-none sm:left-auto sm:right-6 sm:w-[min(34rem,calc(100%-3rem))]">

  <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-line bg-surface p-4"><div><h2 id="profile-keyword-peek-title" className="font-semibold">{profile.label} · Keyword positions</h2><p className="mt-1 text-xs text-soft">{profile.username||'Username not added'} · Search account: {account}</p></div><button className={buttonClass('quiet','sm')} onClick={onClose} aria-label="Close keyword positions">Close</button></div>

  <div className="p-4"><p className="mb-3 text-xs leading-5 text-soft">Organic positions for each saved search query. Select a query to view the main report. Paid slots are separate.</p>

   <ul className="divide-y divide-line">{keywords.map(k=>{

    const history=runs.filter(r=>r.kind==='ranking'&&r.keyword_id===k.id),complete=history.filter(r=>r.status==='complete'),run=complete[0]??history.find(r=>r.status==='partial')

    const r=run?results.find(r=>r.run_id===run.id&&r.profile_id===profile.id):undefined,prior=complete[1]?results.find(r=>r.run_id===complete[1].id&&r.profile_id===profile.id):undefined

    const change=run?.status==='complete'?positionChange(r?.organic_position??null,prior?.organic_position??null):null

    const attempt=history[0]

    const status=!r?(attempt?.status==='failed'?'Check failed':attempt?.status==='running'?'Checking...':'Not checked'):r.status==='identity_missing'?'Profile identity unavailable':r.status==='not_found'?`Not found in ${run?.checked_count} results`:r.status==='incomplete'?'Coverage incomplete':r.organic_position?'Found organically':'Paid placement only'

    return <li key={k.id} className={`py-3 ${k.id===selectedKeyword?'rounded-lg bg-sunk px-3':'px-1'}`}><div className="flex items-start justify-between gap-4"><button className="text-left text-sm font-medium underline decoration-dotted underline-offset-4 hover:text-action focus-visible:outline-2" onClick={()=>onSelect(k.id)}>{k.query}</button><div className="shrink-0 text-right"><span className="font-semibold tabular-nums">{r?.organic_position?`#${r.organic_position}`:'—'}</span>{change!==null&&<span className={`ml-2 text-xs ${change<0?'text-warn':change>0?'text-ok':'text-soft'}`}>{change===0?'No change':`${change>0?'↑':'↓'} ${Math.abs(change)}`}</span>}</div></div><div className="mt-1 flex flex-wrap justify-between gap-1 text-xs text-soft"><span>{status}{run?.status==='partial'&&r?.status==='found'?' · Partial scan':''}{r?.boosted_position?` · Paid slot ${r.boosted_position}`:''}</span><span>{run?formatDateTime(run.finished_at):attempt?formatDateTime(attempt.finished_at??attempt.started_at):'No observation yet'}</span></div>{history[0]&&run&&history[0].id!==run.id&&<p className="mt-1 text-xs text-warn">Latest attempt incomplete; showing the previous {run.status==='complete'?'complete check':'partial observations'}.</p>}</li>

   })}</ul>

   <p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-soft">Only this search account is compared. Missing data is not rank zero. Positions are observed snapshots, not universal rankings.</p>

  </div>

 </div>,document.body)

}

