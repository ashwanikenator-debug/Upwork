'use client'
import {useEffect} from 'react'
import {useRouter} from 'next/navigation'

/** Poll saved CRM state only. This component never starts an Upwork check. */
export function SavedRankingProgress({pending,retryAt}:{pending:boolean;retryAt:string|null}){
 const router=useRouter()
 useEffect(()=>{
  if(!pending)return
  let timer:ReturnType<typeof setTimeout>
  let stopped=false
  const schedule=()=>{
   const wait=retryAt?Math.min(300_000,Math.max(30_000,Date.parse(retryAt)-Date.now()+5000)):30_000
   timer=setTimeout(()=>{if(stopped)return;if(document.visibilityState==='visible')router.refresh();schedule()},wait)
  }
  const visible=()=>{if(document.visibilityState==='visible')router.refresh()}
  schedule();document.addEventListener('visibilitychange',visible)
  return()=>{stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',visible)}
 },[pending,retryAt,router])
 return pending?<p role="status" className="mb-3 text-sm text-soft">Ranking checks continue automatically. This page updates saved results while open; you do not need to click Check again.</p>:null
}
