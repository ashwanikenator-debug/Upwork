'use client'
import {useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {fetchLatestProfile,savePortfolioText} from '@/app/bidding/rankings/[profileId]/actions'
import {buttonClass,inputClass,Notice} from '@/components/ui'
export function ProfileContentControls({profileId,portfolio,connected,allowPortfolio=true}:{profileId:string;portfolio:string|null;connected:boolean;allowPortfolio?:boolean}){
 const router=useRouter(),[text,setText]=useState(portfolio??''),[error,setError]=useState(''),[note,setNote]=useState(''),[pending,startTransition]=useTransition()
 function run(kind:'refresh'|'portfolio'){setError('');setNote('');startTransition(async()=>{try{const r=await(kind==='refresh'?fetchLatestProfile(profileId):savePortfolioText(profileId,text));if(r.error)setError(r.error);else setNote(r.note??'Saved.');router.refresh()}catch{setError('The request was interrupted. Refresh saved content before retrying.')}})}
 return <div className="space-y-3">
  <div className="flex flex-wrap items-center gap-3"><button className={buttonClass('primary')} disabled={pending||!connected} onClick={()=>run('refresh')}>Fetch latest content & rankings</button><p className="text-xs text-soft">Rankings normally reuse 7 days of saved data. This button requests fresh content and rankings within API limits. Repeated clicks reuse the pending request; opening the page uses saved data.</p></div>
  {error&&<Notice tone="stop">{error}</Notice>}{note&&<p role="status" className="text-sm text-soft">{note}</p>}{pending&&<p role="status" className="text-sm text-soft">Saving / updating content…</p>}
  {allowPortfolio&&<details className="rounded-xl border border-line bg-surface p-4"><summary className="cursor-pointer text-sm font-medium">Add / edit portfolio text for review</summary><form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();run('portfolio')}}><p className="text-xs text-soft">Paste the titles and descriptions from this profile’s portfolio. This is a manual CRM copy, not an Upwork edit or a verified complete portfolio.</p><label className="block text-sm">Portfolio text<textarea className={inputClass('mt-1 min-h-36')} value={text} onChange={e=>setText(e.target.value)} maxLength={30000} disabled={pending}/></label><button className={buttonClass()} disabled={pending}>Save portfolio text</button></form></details>}
 </div>
}
