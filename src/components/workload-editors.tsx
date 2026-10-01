'use client'

import { useState, useTransition } from 'react'
import { saveProjectWorkload, saveWorkloadSetting } from '@/app/workload/actions'
import type { WorkloadMember, WorkloadPlan, WorkloadSetting } from '@/lib/workload'
import { buttonClass, inputClass } from './ui'

export function WorkloadSettingEditor({ member, setting }: {
  member: WorkloadMember; setting?: WorkloadSetting
}) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState('')
  return <form className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_auto]" onSubmit={(e) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    start(async () => {
      setMessage('')
      const result = await saveWorkloadSetting({ userId: member.id, capacity: data.get('capacity') })
      setMessage(result.error ?? 'Capacity saved. Reporting and projects unchanged.')
    })
  }}>
    <label className="text-xs text-soft">Available working hours / week
      <input required name="capacity" type="number" min="0" max="50" step="0.25" disabled={pending} defaultValue={Math.min(setting?.weekly_capacity ?? 50,50)} placeholder="Maximum 50 hours" className={inputClass('mt-1')} />
    </label>
    <button className={buttonClass()} disabled={pending}>{pending ? 'Saving…' : 'Save capacity'}</button>
    {message && <p role="status" className="text-xs text-soft sm:col-span-2">{message}</p>}
  </form>
}

export function ProjectWorkloadEditor({ userId, contractId, plan }: { userId: string; contractId: string; plan?: WorkloadPlan }) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState('')
  return <form className="mt-3 grid gap-2 sm:grid-cols-3" onSubmit={(e) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    start(async () => {
      setMessage('')
      const result = await saveProjectWorkload({ userId, contractId, weeklyHours: data.get('weeklyHours'), dueOn: data.get('dueOn'), priority: data.get('priority'), blocker: data.get('blocker') })
      setMessage(result.error ?? 'Project plan saved.')
    })
  }}>
    <label className="text-xs text-soft">Planned hours / week
      <input name="weeklyHours" type="number" min="0" max="168" step="0.25" defaultValue={plan?.weekly_hours ?? ''} placeholder="Estimate required" className={inputClass('mt-1')} />
    </label>
    <label className="text-xs text-soft">Next delivery date
      <input type="date" name="dueOn" defaultValue={plan?.due_on ?? ''} className={inputClass('mt-1')} />
    </label>
    <label className="text-xs text-soft">Priority
      <select name="priority" defaultValue={plan?.priority ?? 'normal'} className={inputClass('mt-1')}>
        <option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option>
      </select>
    </label>
    <label className="text-xs text-soft sm:col-span-2">Blocker / waiting for
      <input name="blocker" maxLength={1000} defaultValue={plan?.blocker ?? ''} placeholder="e.g. waiting for client content" className={inputClass('mt-1')} />
    </label>
    <button className={`${buttonClass()} self-end`} disabled={pending}>{pending ? 'Saving…' : 'Save project plan'}</button>
    {message && <p role="status" className="text-xs text-soft sm:col-span-3">{message}</p>}
  </form>
}
