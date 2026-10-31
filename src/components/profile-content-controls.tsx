'use client'
import {useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {refreshProfileContent,savePortfolioText} from '@/app/bidding/rankings/[profileId]/actions'
import {buttonClass,inputClass,Notice} from '@/components/ui'
export function ProfileContentControls({profileId,portfolio,connected}:{profileId:string;portfolio:string|null;connected:boolean}){
 const router=useRouter(),[text,setText]=useState(portfolio??''),[error,setError]=useState(''),[note,setNote]=useState(''),[pending,startTransition]=useTransition()
 function run(kind:'refresh'|'portfolio'){setError('');setNote('');startTransition(async()=>{try{const r=await(kind==='refresh'?refreshProfileContent(profileId):savePortfolioText(profileId,text));if(r.error)setError(r.error);else setNote(r.note??'Saved.');router.refresh()}catch{setError('The request was interrupted. Refresh saved content before retrying.')}})}
 return <div className="space-y-3">
  <div className="flex flex-wrap items-center gap-3"><button className={buttonClass('primary')} disabled={pending||!connected} onClick={()=>run('refresh')}>Update profile content</button><p className="text-xs text-soft">Saved content is reused for 24 hours. Opening this page does not call Upwork.</p></div>
  {error&&<Notice tone="stop">{error}</Notice>}{note&&<p role="status" className="text-sm text-soft">{note}</p>}{pending&&<p role="status" className="text-sm text-soft">Saving / updating content…</p>}
  <details className="rounded-xl border border-line bg-surface p-4"><summary className="cursor-pointer text-sm font-medium">Add / edit portfolio text for review</summary><form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();run('portfolio')}}><p className="text-xs text-soft">Paste the titles and descriptions from this profile’s portfolio. This is a manual CRM copy, not an Upwork edit or a verified complete portfolio.</p><label className="block text-sm">Portfolio text<textarea className={inputClass('mt-1 min-h-36')} value={text} onChange={e=>setText(e.target.value)} maxLength={30000} disabled={pending}/></label><button className={buttonClass()} disabled={pending}>Save portfolio text</button></form></details>
 </div>
}
