'use client'
import { useState, useTransition } from 'react'
import { confirmExecution, routeExecution } from '@/app/workload/execution-actions'
import type { ExecutionMember, ExecutionProject } from '@/lib/execution'
import { buttonClass, inputClass } from './ui'

export function ExecutionEditor({ project, members, canConfirm }: { project: ExecutionProject; members: ExecutionMember[]; canConfirm: boolean }) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState('')
  return <form className="mt-4 space-y-3 border-t pt-3" onSubmit={(event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    start(async () => {
      try {
        const result = canConfirm ? await confirmExecution({ contract: project.id, worker: form.get('worker'), hours: Number(form.get('hours')), instructions: form.get('instructions'), version: project.version })
          : await routeExecution({ contract: project.id, lead: form.get('lead') })
        setMessage(result.error ?? (canConfirm ? 'Plan confirmed. Work and linked chats are assigned to the member.' : 'Team lead notified. Work hours remain pending until they confirm.'))
      } catch { setMessage('Could not confirm the save. Refresh to check the current plan before retrying.') }
    })
  }}>
    {canConfirm ? <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-soft">Working team member<select required name="worker" defaultValue={members.some((m) => m.id === project.workerId) ? project.workerId! : ''} disabled={pending} className={inputClass('mt-1')}><option value="">Choose your team member</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label className="text-xs text-soft">Actual work hours / week · not the client billing limit<input required name="hours" type="number" min="0" max="50" step="0.25" defaultValue={project.hours ?? ''} disabled={pending} className={inputClass('mt-1')} /></label>
      </div>
      <label className="block text-xs text-soft">Execution instructions<textarea required name="instructions" maxLength={2000} defaultValue={project.instructions} disabled={pending} placeholder="What should the member do on this project?" className={inputClass('mt-1')} /></label>
      <p className="text-xs text-soft">Confirming replaces the working assignee and moves all linked client chats. Manager responsibility stays unchanged. A resumed project needs a fresh confirmation.</p>
      <button disabled={pending || !members.length} className={buttonClass('primary')}>{pending ? 'Saving…' : 'Confirm plan + assign work'}</button>
      {!members.length && <p className="text-xs text-warn">No active members report to you. Ask an owner or manager to set the Team hierarchy first.</p>}
    </> : <>
      <label className="block text-xs text-soft">Responsible team lead<select required name="lead" defaultValue={project.leadId ?? ''} disabled={pending} className={inputClass('mt-1')}><option value="">Choose a team lead</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <button disabled={pending} className={buttonClass()}>{pending ? 'Saving…' : 'Send to TL for review'}</button>
      <p className="text-xs text-soft">The TL will select their working member, confirm hours and provide instructions. Existing work must be reconfirmed if you change the responsible TL.</p>
    </>}
    {message && <p role="status" className="text-sm text-soft">{message}</p>}
  </form>
}
