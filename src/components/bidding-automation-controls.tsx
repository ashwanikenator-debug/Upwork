'use client'
import {useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {saveBiddingAutomation} from '@/app/bidding/automations/actions'
import {AUTOMATION_FREQUENCIES,AUTOMATION_TASKS,type BiddingAutomation,type AutomationCadence} from '@/lib/bidding-automations'
import {formatDateTime} from '@/lib/format'
import {buttonClass,inputClass,Notice} from '@/components/ui'

function AutomationControl({task}:{task:BiddingAutomation}){
 const definition=AUTOMATION_TASKS[task.key],router=useRouter()
 const [enabled,setEnabled]=useState(task.enabled),[cadence,setCadence]=useState(task.cadence),[time,setTime]=useState(task.local_time.slice(0,5)),[error,setError]=useState(''),[message,setMessage]=useState(''),[pending,startTransition]=useTransition()
 const dirty=enabled!==task.enabled||cadence!==task.cadence||time!==task.local_time.slice(0,5)
 const status=!task.enabled?'Off':task.running?'Running':task.queued?task.retry_at?'Waiting for request limits':'Work queued':'On'
 return <section className="rounded-xl border border-line bg-surface p-5">
  <div className="flex flex-wrap items-start justify-between gap-3"><h2 className="font-semibold">{definition.title}</h2><span className={`rounded-full px-3 py-1 text-xs font-medium ${task.enabled?'bg-ok/10 text-ok':'bg-sunk text-soft'}`}>{status}</span></div>
  <p className="mt-2 max-w-3xl text-sm leading-6 text-soft">{definition.description}</p>
  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
   <div><dt className="text-xs text-soft">Saved frequency</dt><dd className="mt-1 font-medium">{task.cadence==='event'?'When a profile / keyword is added':definition.mode==='cache'?`${task.cadence==='weekly'?'7 days':task.cadence==='monthly'?'1 calendar month':AUTOMATION_FREQUENCIES[task.cadence]} reuse period`:`${AUTOMATION_FREQUENCIES[task.cadence]} at ${task.local_time.slice(0,5)} India time`}</dd></div>
   <div><dt className="text-xs text-soft">Last check started</dt><dd className="mt-1">{task.last_started_at?formatDateTime(task.last_started_at):'Not recorded yet'}</dd></div>
   <div><dt className="text-xs text-soft">Next scheduled start</dt><dd className="mt-1">{!task.enabled?'Off':definition.mode==='event'?'On the next new profile / keyword':definition.mode==='cache'?'After a ranking check, when its snapshot is old':formatDateTime(task.next_run_at)}</dd></div>
  </dl>
  <p className="mt-3 text-xs leading-5 text-soft">{task.queued} waiting{!task.enabled&&task.queued?' · automatic work paused':''} · {task.running} running · Last finished check: {task.last_finished_at?formatDateTime(task.last_finished_at):'Not recorded yet'}</p>
  {task.enabled&&task.retry_at&&<p className="mt-1 text-xs text-warn">Next available retry: {formatDateTime(task.retry_at)}. This is a retry slot, not a guarantee that every check will finish then.</p>}
  {task.last_note&&<p className="mt-2 text-xs text-soft">{task.last_note}</p>}
  <form className="mt-5 flex flex-wrap items-end gap-4 border-t border-line pt-4" onSubmit={event=>{event.preventDefault();setError('');setMessage('');startTransition(async()=>{try{const response=await saveBiddingAutomation({key:task.key,enabled,cadence,time,revision:task.revision});if(response.error){setError(response.error);return}setMessage('Settings saved. No Upwork fetch was started by saving.');router.refresh()}catch{setError('Could not confirm the save. Refresh before trying again.')}})}}>
   <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={event=>setEnabled(event.target.checked)} disabled={pending}/>Automatic task on</label>
   {definition.mode!=='event'&&<label className="text-sm">{definition.mode==='cache'?'Refresh saved competitor content after':'Frequency'}<select className={inputClass('mt-1')} value={cadence} disabled={pending} onChange={event=>setCadence(event.target.value as AutomationCadence)}>{Object.entries(AUTOMATION_FREQUENCIES).map(([key,label])=><option key={key} value={key}>{definition.mode==='cache'&&key==='weekly'?'7 days':label}</option>)}</select></label>}
   {definition.mode==='schedule'&&<label className="text-sm">Start time · India<input type="time" className={inputClass('mt-1')} value={time} onChange={event=>setTime(event.target.value)} disabled={pending} required/></label>}
   <button className={buttonClass('primary')} disabled={!dirty||pending}>{pending?'Saving…':'Save settings'}</button>
  </form>
  {dirty&&<p className="mt-2 text-xs text-warn">Unsaved changes. Save settings to apply them.</p>}
  {error&&<div className="mt-3" role="alert"><Notice tone="stop">{error}</Notice></div>}
  {message&&<p className="mt-3 text-sm text-ok" role="status">{message}</p>}
 </section>
}
export function BiddingAutomationControls({tasks}:{tasks:BiddingAutomation[]}){
 return <div className="space-y-5">{(['report_facts','rankings','profile_content','first_rankings','competitor_content'] as const).map(key=>{const task=tasks.find(t=>t.key===key);return task?<AutomationControl key={`${key}:${task.revision}`} task={task}/>:<Notice key={key} tone="stop">Task settings could not be loaded: {AUTOMATION_TASKS[key].title}</Notice>})}</div>
}
