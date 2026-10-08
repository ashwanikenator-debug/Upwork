'use client'
import { useState, useTransition } from 'react'
import { recommendHours } from '@/app/billing/weekly/actions'
import { buttonClass,inputClass } from './ui'
export function HourRecommendation({contract,limit}: {contract:string;limit:number|null}) {
  const [hours,setHours]=useState(''), [message,setMessage]=useState(''), [pending,start]=useTransition()
  return <details className="mt-4 rounded-lg border border-line p-3"><summary className="cursor-pointer text-sm font-medium">TL billing-hours recommendation · optional</summary>
    <form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault(); const form=new FormData(e.currentTarget); start(async()=>{try {const result=await recommendHours({contract,hours:Number(hours),reason:form.get('reason')});setMessage(result.error || 'Recommendation saved with your name, date and reason. Upwork limit is unchanged.')}catch{setMessage('Could not confirm the save. Refresh before retrying.')}})}}>
      <label className="block text-xs text-soft">Recommended hours this week<input required type="number" min="0" max="168" step="0.25" value={hours} onChange={e=>setHours(e.target.value)} className={inputClass()} disabled={pending}/></label>
      {hours!=='' && limit!==null && Number(hours)>limit && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">Red flag: {Number(hours)-limit} h above the Upwork limit of {limit} h. This recommendation does not authorize billing extra hours.</p>}
      <label className="block text-xs text-soft">Reason<textarea required name="reason" maxLength={2000} className={inputClass()} disabled={pending}/></label>
      <p className="text-xs text-soft">Current billing week only. This is not a work assignment and does not change the Upwork limit or the member’s 50-hour capacity rule.</p>
      <button disabled={pending} className={buttonClass()}>{pending?'Saving…':'Save recommendation'}</button>{message && <p role="status" className="text-sm">{message}</p>}
    </form></details>
}
