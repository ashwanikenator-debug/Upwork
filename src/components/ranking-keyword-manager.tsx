'use client'
import {useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {manageRankingKeyword,manageProfileKeyword,checkKeyword} from '@/app/bidding/rankings/actions'
import {buttonClass,inputClass,Notice} from '@/components/ui'
import type {RankingKeyword} from '@/lib/keyword-rankings'

export function RankingKeywordManager({keywords,disabled=false,onSaved,profileId,referenceId}:{keywords:RankingKeyword[];disabled?:boolean;onSaved?:(id:string)=>void;profileId?:string;referenceId?:string}){
 const router=useRouter(),[query,setQuery]=useState(''),[editing,setEditing]=useState<string|null>(null),[draft,setDraft]=useState(''),[deleting,setDeleting]=useState<string|null>(null),[message,setMessage]=useState(''),[error,setError]=useState(''),[pending,startTransition]=useTransition()
 const busy=disabled||pending
 const [priority,setPriority]=useState<'primary'|'secondary'>('secondary'),[draftPriority,setDraftPriority]=useState<'primary'|'secondary'>('secondary')
 const primaryCount=keywords.filter(k=>k.priority==='primary').length
 const priorityField=(value:'primary'|'secondary',change:(value:'primary'|'secondary')=>void,alreadyPrimary=false)=><label className="text-sm">Keyword focus<select className={inputClass('mt-1')} value={value} onChange={e=>change(e.target.value as 'primary'|'secondary')} disabled={busy}><option value="secondary">Secondary · supporting service</option><option value="primary" disabled={primaryCount>=3&&!alreadyPrimary}>Primary · main service</option></select></label>
 function save(action:'add'|'edit'|'delete',id?:string){
  setError('');setMessage('')
  startTransition(async()=>{try{
   const change={action,id,query:action==='add'?query:draft}
   const response=await (profileId?manageProfileKeyword({...change,profileId,priority:action==='add'?priority:draftPriority}):manageRankingKeyword(change))
   if(response.error){setError(response.error);return}
   setQuery('');setPriority('secondary');setEditing(null);setDeleting(null)
   setMessage(action==='delete'?'Keyword removed from tracking. Saved history is retained.':action==='edit'?'Keyword updated. Earlier results stay with their original search query.':'Keyword added. Run a check when you are ready.')
   if(action!=='delete'&&response.id)onSaved?.(response.id)
   router.refresh()
  }catch{setError('Could not confirm the change. Refresh saved results before trying again.')}})
 }
 function check(id:string){setError('');setMessage('');startTransition(async()=>{try{const response=await checkKeyword({keywordId:id,referenceId:referenceId??'',kind:'ranking'});if(response.error)setError(response.error);else setMessage(response.note??'Ranking check saved.');router.refresh()}catch{setError('Check could not be confirmed. Refresh saved results before retrying.')}})}
 return <details className="rounded-xl border border-line bg-surface p-4">
  <summary className="cursor-pointer text-sm font-semibold text-action">{profileId?"This profile’s keywords":"Default keywords"} · Add / Edit / Delete <span className="ml-2 font-normal text-soft">({keywords.length} tracked)</span></summary>
  <p className="mt-3 text-xs leading-5 text-soft">{profileId?'Changes apply only to this profile. Other profiles and historical rankings stay unchanged.':'Defaults for newly connected profiles.'} Changes save in the CRM; adding or editing a keyword does not run an Upwork search. Delete removes it from tracking and keeps saved history.</p>
  {profileId&&<p className="mt-2 text-sm text-soft"><strong>{primaryCount} / 3 Primary keywords selected.</strong> Choose 2–3 main services to focus your title and examples. Secondary keywords describe supporting services; they are still tracked for rankings.</p>}
  {error&&<div className="mt-3" role="alert"><Notice tone="stop">{error}</Notice></div>}
  {message&&<p className="mt-3 text-sm text-soft" role="status">{message}</p>}
  <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={e=>{e.preventDefault();save('add')}}>
   <label className="min-w-0 flex-1 text-sm">New keyword<input className={inputClass('mt-1')} value={query} onChange={e=>setQuery(e.target.value)} minLength={2} maxLength={80} required placeholder="e.g. Shopify SEO" disabled={busy}/></label>
   {profileId&&priorityField(priority,setPriority)}
   <button className={buttonClass('primary')} disabled={busy}>Add keyword</button>
  </form>
  <ul className="mt-4 divide-y divide-line">{keywords.map(k=><li key={k.id} className="py-3">
   {editing===k.id?<form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();save('edit',k.id)}}>
    <label className="min-w-0 flex-1 text-sm">Edit keyword<input autoFocus className={inputClass('mt-1')} value={draft} onChange={e=>setDraft(e.target.value)} required minLength={2} maxLength={80} disabled={busy}/></label>
    {profileId&&priorityField(draftPriority,setDraftPriority,k.priority==='primary')}
    <button className={buttonClass('primary','sm')} disabled={busy}>Save keyword</button><button type="button" className={buttonClass('quiet','sm')} disabled={busy} onClick={()=>setEditing(null)}>Cancel</button>
   </form>:<div className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words text-sm font-medium">{k.query}{profileId&&<span className={`ml-2 rounded-full px-2 py-1 text-xs ${k.priority==='primary'?'bg-action/10 text-action':'bg-sunk text-soft'}`}>{k.priority==='primary'?'Primary':'Secondary'}</span>}</span><div className="flex flex-wrap gap-2">{profileId&&<button className={buttonClass('quiet','sm')} disabled={busy||!referenceId} aria-label={`Check ${k.query}`} onClick={()=>check(k.id)}>Check ranking</button>}<button className={buttonClass('quiet','sm')} disabled={busy} aria-label={`Edit ${k.query}`} onClick={()=>{setEditing(k.id);setDraft(k.query);setDraftPriority(k.priority??'secondary');setDeleting(null)}}>Edit</button><button className={buttonClass('quiet','sm')} disabled={busy} aria-label={`Delete ${k.query}`} onClick={()=>{setDeleting(k.id);setEditing(null)}}>Delete</button></div></div>}
   {deleting===k.id&&<div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-sunk p-3 text-sm"><span>Remove “{k.query}” from tracking?</span><button className={buttonClass('primary','sm')} disabled={busy} onClick={()=>save('delete',k.id)}>Remove keyword</button><button className={buttonClass('quiet','sm')} disabled={busy} onClick={()=>setDeleting(null)}>Cancel</button></div>}
  </li>)}</ul>
  {pending&&<p className="mt-3 text-xs text-soft" role="status">Saving changes or checking ranking…</p>}
 </details>
}
