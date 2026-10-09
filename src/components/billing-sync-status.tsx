'use client'
import {useEffect,useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {queueBillingWeek} from '@/app/billing/weekly/actions'
import {buttonClass} from './ui'

export function BillingSyncStatus({week,pending}:{week:string;pending:boolean}) {
  const router=useRouter(),[busy,start]=useTransition(),[message,setMessage]=useState('')
  useEffect(()=>{
    let mounted=true
    if(pending) void queueBillingWeek(week).then(r=>{if(mounted)setMessage(r.error??'Sync queued · this view updates automatically')}).catch(()=>{if(mounted)setMessage('Sync request unavailable. Please retry.')})
    // Do not poll in a hidden tab. This reads our cache; it does not call Upwork.
    const timer=setInterval(()=>{if(document.visibilityState==='visible')router.refresh()},30000)
    return ()=>{mounted=false;clearInterval(timer)}
  },[week,pending,router])
  return <div className="flex flex-wrap items-center gap-3 text-xs text-soft" aria-live="polite">
    <span>{pending?message||'Checking sync queue…':'Cached hours ready · background refresh enabled'}</span>
    <button disabled={busy} className={buttonClass('quiet','sm')} onClick={()=>start(async()=>{
      try {const result=await queueBillingWeek(week);setMessage(result.error??'Sync queued; fresh cached days are reused.');router.refresh()}
      catch {setMessage('Sync request unavailable. Please retry.')}
    })}>{busy?'Checking…':'Check sync'}</button>
  </div>
}
