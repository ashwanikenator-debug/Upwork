'use client'
import {useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {manageRankingKeyword,manageProfileKeyword,checkKeyword} from '@/app/bidding/rankings/actions'
import {buttonClass,inputClass,Notice} from '@/components/ui'
import type {RankingKeyword} from '@/lib/keyword-rankings'

export function RankingKeywordManager({keywords,disabled=false,onSaved,profileId,referenceId}:{keywords:RankingKeyword[];disabled?:boolean;onSaved?:(id:string)=>void;profileId?:string;referenceId?:string}){
 const router=useRouter(),[query,setQuery]=useState(''),[editing,setEditing]=useState<string|null>(null),[draft,setDraft]=useState(''),[deleting,setDeleting]=useState<string|null>(null),[message,setMessage]=useState(''),[error,setError]=useState(''),[pending,startTransition]=useTransition()
 const busy=disabled||pending
 function save(action:'add'|'edit'|'delete',id?:string){
  setError('');setMessage('')
  startTransition(async()=>{try{
   const change={action,id,query:action==='add'?query:draft}
   const response=await (profileId?manageProfileKeyword({...change,profileId}):manageRankingKeyword(change))
   if(response.error){setError(response.error);return}
   setQuery('');setEditing(null);setDeleting(null)
   setMessage(action==='delete'?'Keyword removed from tracking. Saved history is retained.':action==='edit'?'Keyword updated. Earlier results stay with their original search query.':'Keyword added. Run a check when you are ready.')
   if(action!=='delete'&&response.id)onSaved?.(response.id)
   router.refresh()
  }catch{setError('Could not confirm the change. Refresh saved results before trying again.')}})
 }
 function check(id:string){setError('');setMessage('');startTransition(async()=>{try{const response=await checkKeyword({keywordId:id,referenceId:referenceId??'',kind:'ranking'});if(response.error)setError(response.error);else setMessage(response.note??'Ranking check saved.');router.refresh()}catch{setError('Check could not be confirmed. Refresh saved results before retrying.')}})}
 return <details className="rounded-xl border border-line bg-surface p-4">
  <summary className="cursor-pointer text-sm font-semibold text-action">{profileId?"This profile’s keywords":"Default keywords"} · Add / Edit / Delete <span className="ml-2 font-normal text-soft">({keywords.length} tracked)</span></summary>
  <p className="mt-3 text-xs leading-5 text-soft">{profileId?'Changes apply only to this profile. Other profiles and historical rankings stay unchanged.':'Defaults for newly connected profiles.'} Changes save in the CRM; adding or editing a keyword does not run an Upwork search. Delete removes it from tracking and keeps saved history.</p>
  {error&&<div className="mt-3" role="alert"><Notice tone="stop">{error}</Notice></div>}
  {message&&<p className="mt-3 text-sm text-soft" role="status">{message}</p>}
  <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={e=>{e.preventDefault();save('add')}}>
   <label className="min-w-0 flex-1 text-sm">New keyword<input className={inputClass('mt-1')} value={query} onChange={e=>setQuery(e.target.value)} minLength={2} maxLength={80} required placeholder="e.g. Shopify SEO" disabled={busy}/></label>
   <button className={buttonClass('primary')} disabled={busy}>Add keyword</button>
  </form>
  <ul className="mt-4 divide-y divide-line">{keywords.map(k=><li key={k.id} className="py-3">
   {editing===k.id?<form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();save('edit',k.id)}}>
    <label className="min-w-0 flex-1 text-sm">Edit keyword<input autoFocus className={inputClass('mt-1')} value={draft} onChange={e=>setDraft(e.target.value)} required minLength={2} maxLength={80} disabled={busy}/></label>
    <button className={buttonClass('primary','sm')} disabled={busy}>Save keyword</button><button type="button" className={buttonClass('quiet','sm')} disabled={busy} onClick={()=>setEditing(null)}>Cancel</button>
   </form>:<div className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words text-sm font-medium">{k.query}</span><div className="flex gap-2">{profileId&&<button className={buttonClass('quiet','sm')} disabled={busy||!referenceId} aria-label={`Check ${k.query}`} onClick={()=>check(k.id)}>Check ranking</button>}<button className={buttonClass('quiet','sm')} disabled={busy} aria-label={`Edit ${k.query}`} onClick={()=>{setEditing(k.id);setDraft(k.query);setDeleting(null)}}>Edit</button><button className={buttonClass('quiet','sm')} disabled={busy} aria-label={`Delete ${k.query}`} onClick={()=>{setDeleting(k.id);setEditing(null)}}>Delete</button></div></div>}
   {deleting===k.id&&<div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-sunk p-3 text-sm"><span>Remove “{k.query}” from tracking?</span><button className={buttonClass('primary','sm')} disabled={busy} onClick={()=>save('delete',k.id)}>Remove keyword</button><button className={buttonClass('quiet','sm')} disabled={busy} onClick={()=>setDeleting(null)}>Cancel</button></div>}
  </li>)}</ul>
  {pending&&<p className="mt-3 text-xs text-soft" role="status">Saving changes or checking ranking…</p>}
 </details>
}
