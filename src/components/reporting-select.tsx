'use client'
import { useState, useTransition } from 'react'
import { changeMemberLead, changeTeamLeadManager } from '@/app/team/invite-actions'
import { buttonClass, inputClass } from './ui'

export function ReportingSelect({ userId, role, currentId, options, disabled }: {
  userId: string; role: 'team_member' | 'team_lead'; currentId: string | null;
  options: { id: string; name: string }[]; disabled: boolean
}) {
  const [selected, setSelected] = useState(currentId ?? '')
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState('')
  const [pending, start] = useTransition()
  const label = role === 'team_member' ? 'Team lead' : 'Manager'
  return <div className="min-w-48 space-y-2">
    <label className="text-xs text-soft">{label}
      <select aria-label={`Select ${label.toLowerCase()}`} disabled={disabled || pending} value={selected} onChange={(e) => { setSelected(e.target.value); setConfirm(false); setMessage('') }} className={inputClass('mt-1')}>
        <option value="">Not assigned — select</option>
        {currentId && !options.some((o) => o.id === currentId) && <option value={currentId}>Previous {label.toLowerCase()} unavailable</option>}
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </label>
    {!confirm ? <button disabled={disabled || pending || selected === currentId || !options.some((o) => o.id === selected)} type="button" onClick={() => setConfirm(true)} className={buttonClass('quiet','sm')}>Save reporting</button> : <div className="rounded border p-2 text-xs">
      Move under {options.find((o) => o.id === selected)?.name}? Projects, chats and individual capacity remain unchanged.
      <div className="mt-2 flex gap-2"><button disabled={pending} type="button" className={buttonClass('primary','sm')} onClick={() => start(async () => {
        const result = role === 'team_member' ? await changeMemberLead(userId,selected) : await changeTeamLeadManager(userId,selected)
        setMessage(result.error ?? 'Reporting updated. Projects and chats unchanged.')
        setConfirm(false)
      })}>{pending ? 'Saving…' : 'Confirm'}</button><button disabled={pending} type="button" onClick={() => setConfirm(false)} className={buttonClass('quiet','sm')}>Cancel</button></div>
    </div>}
    {message && <p role="status" className="text-xs text-soft">{message}</p>}
  </div>
}
