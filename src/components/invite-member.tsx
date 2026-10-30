'use client'

import { useRef, useState, useTransition } from 'react'
import { inviteMember } from '@/app/team/invite-actions'
import type { AppRole } from '@/lib/database.types'
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions'
import { MAX_INVITE_ROWS, pendingInviteRows, runInviteRows, validateInviteRows, type InviteRow } from '@/lib/member-invites'
import { buttonClass, inputClass } from './ui'
import { ACCOUNT_EMAIL_STATUS } from '@/lib/account-email'

const newRow = (id: string, role: InviteRow['role'] = 'team_member'): InviteRow => ({ id, email: '', fullName: '', whatsappPhone: '+91 ', role })

export function InviteMember({ canCreateOwner, leads, managers, emailReady = false, ownersOnly = false }: { canCreateOwner: boolean; leads: { id: string; name: string }[]; managers: { id: string; name: string }[]; emailReady?: boolean; ownersOnly?: boolean }) {
  const ownerMode = ownersOnly && canCreateOwner
  const initialRole: InviteRow['role'] = ownerMode ? 'owner' : 'team_member'
  const formTitle = ownerMode ? 'Add owners' : 'Add members'
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<InviteRow[]>([newRow('first', initialRole)])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [current, setCurrent] = useState<string | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)
  const [copyStatus, setCopyStatus] = useState<Record<string, string>>({})
  const [pending, startTransition] = useTransition()
  const submitting = useRef(false)
  const roles: AppRole[] = ownerMode ? ['owner'] : canCreateOwner
    ? ['team_member', 'team_lead', 'bidder', 'manager', 'owner']
    : ['team_member', 'team_lead', 'bidder', 'manager']
  const remaining = pendingInviteRows(rows)
  const created = rows.filter((r) => r.result?.kind === 'created').length

  function edit(id: string, patch: Partial<InviteRow>) {
    setRows((items) => items.map((row) => row.id === id ? { ...row, ...patch, result: undefined } : row))
    setErrors((previous) => ({ ...previous, [id]: '' }))
  }
  function close() {
    setOpen(false)
    setRows([newRow('first', initialRole)])
    setErrors({})
    setCopyStatus({})
    setConfirmClose(false)
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || confirmClose || !remaining.length) return
    const validation = validateInviteRows(rows, canCreateOwner)
    for (const row of remaining) {
      if (row.role === 'team_member' && !leads.some((lead) => lead.id === row.leadId)) validation[row.id] = 'Choose an active team lead for this member.'
      if (row.role === 'team_lead' && !managers.some((manager) => manager.id === row.managerId)) validation[row.id] = 'Choose an active manager for this team lead.'
    }
    setErrors(validation)
    if (Object.keys(validation).length) return
    submitting.current = true
    startTransition(async () => {
      try {
        await runInviteRows(rows, inviteMember, (id, result) => {
          setRows((items) => items.map((row) => row.id === id ? { ...row, result } : row))
        }, setCurrent)
      } finally { submitting.current = false; setCurrent(null) }
    })
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} className={buttonClass('primary')}>{ownerMode ? 'Add owner' : formTitle}</button>

  return <section className="min-w-0 rounded-[--radius] border bg-surface p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">{formTitle}</h2>
      <button type="button" disabled={pending} onClick={() => {
        if (rows.some((r) => r.result || r.fullName || r.email || (r.whatsappPhone?.trim() && r.whatsappPhone.trim() !== '+91'))) setConfirmClose(true)
        else close()
      }} className={buttonClass('quiet', 'sm')}>Close</button>
    </div>
    <p className="mt-2 text-xs text-soft">Use Add more for another person, then create the accounts once. Up to {MAX_INVITE_ROWS} people per batch. Each account gets its own password and Activity entry.</p>
    <p className={`mt-2 text-xs ${emailReady ? 'text-soft' : 'text-warn'}`}>{emailReady ? 'After each account is configured, we attempt to send an individual welcome email with its login details. Check the status below; mail-server acceptance does not confirm inbox delivery. No password change is required on first login.' : 'Automatic welcome emails are not enabled or fully configured. Created accounts will still work; share each person’s login details privately.'}</p>
    {confirmClose && <div role="alert" className="mt-3 rounded border border-warn p-3 text-sm">
      Closing clears the entered details and generated passwords shown here. If email was not accepted, copy the login details for private sharing first. Created accounts will remain.
      <div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={close} className={buttonClass('danger', 'sm')}>Clear form and close</button><button type="button" onClick={() => setConfirmClose(false)} className={buttonClass('quiet', 'sm')}>Keep open</button></div>
    </div>}
    <form onSubmit={submit} noValidate className="mt-4 space-y-3">
      {rows.map((row, index) => {
        const done = row.result?.kind === 'created'
        const locked = pending || done || row.result?.kind === 'uncertain'
        return <div key={row.id} className="min-w-0 rounded border bg-sunk/30 p-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Member {index + 1}{done ? ' · Created' : current === row.id ? ' · Creating…' : ''}</h3>
            {!done && row.result?.kind !== 'uncertain' && rows.length > 1 && <button type="button" disabled={pending} onClick={() => {
              setRows((items) => items.filter((r) => r.id !== row.id))
              setErrors({})
            }} className={buttonClass('quiet', 'sm')} aria-label={`Remove member ${index + 1}`}>Remove</button>}
          </div>
          <fieldset disabled={locked} className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4 disabled:opacity-70">
            <label className="min-w-0 text-xs text-soft">Full name<input required maxLength={120} value={row.fullName} onChange={(e) => edit(row.id, { fullName: e.target.value })} className={inputClass('mt-1 min-w-0')} /></label>
            <label className="min-w-0 text-xs text-soft">Email<input required type="email" value={row.email} onChange={(e) => edit(row.id, { email: e.target.value })} className={inputClass('mt-1 min-w-0')} /></label>
            <label className="min-w-0 text-xs text-soft">WhatsApp (optional)<input type="tel" maxLength={80} value={row.whatsappPhone} onChange={(e) => edit(row.id, { whatsappPhone: e.target.value })} placeholder="+91 98765 43210" className={inputClass('mt-1 min-w-0')} /></label>
            <label className="min-w-0 text-xs text-soft">Role<select value={row.role} onChange={(e) => edit(row.id, { role: e.target.value as InviteRow['role'], leadId: '', managerId: '' })} className={inputClass('mt-1 min-w-0')}>{roles.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</select></label>
            {row.role === 'team_member' && <label className="min-w-0 text-xs text-soft sm:col-span-2">Team lead (required)
              <select required value={row.leadId ?? ''} onChange={(e) => edit(row.id, { leadId: e.target.value })} className={inputClass('mt-1')}>
                <option value="">Who is this member’s team lead?</option>{leads.map((lead) => <option key={lead.id} value={lead.id}>{lead.name}</option>)}
              </select>{leads.length === 0 && <span className="mt-1 block text-warn">Create a team lead first, then add their members.</span>}
            </label>}
            {row.role === 'team_lead' && <label className="min-w-0 text-xs text-soft sm:col-span-2">Manager (required)
              <select required value={row.managerId ?? ''} onChange={(e) => edit(row.id, { managerId: e.target.value })} className={inputClass('mt-1')}>
                <option value="">Who is this team lead’s manager?</option>{managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
              </select>{managers.length === 0 && <span className="mt-1 block text-warn">Create a manager first, then add their team leads.</span>}
            </label>}
          </fieldset>
          <p className="mt-2 text-xs text-soft">{ROLE_DESCRIPTIONS[row.role]}</p>
          {(row.role === 'team_member' || row.role === 'team_lead') && <p className="mt-1 text-xs text-soft">Reports to: {(row.role === 'team_member' ? leads.find((l) => l.id === row.leadId)?.name : managers.find((m) => m.id === row.managerId)?.name) || 'Select above'} · reporting only; project and chat access are assigned separately.</p>}
          {(errors[row.id] || (row.result && row.result.kind !== 'created' && row.result.error)) && <p role="alert" className="mt-2 text-sm text-stop">{errors[row.id] || (row.result?.kind !== 'created' && row.result?.error)}</p>}
          {row.result?.kind === 'created' && <div className="mt-3 rounded bg-ok/10 p-3">
            {row.result.notice && <p role="alert" className="mb-2 text-sm text-stop">{row.result.notice}</p>}
            <p className="break-all text-sm font-medium">Created: {row.result.email}</p>
            {row.result.emailStatus && <p role="status" className={`mt-1 text-xs ${row.result.emailStatus === 'accepted' ? 'text-soft' : 'text-warn'}`}>{ACCOUNT_EMAIL_STATUS[row.result.emailStatus]}</p>}
            <p className="mt-1 text-xs text-soft">Generated password—available here until you leave. Share only with this member. No password change is required on first login. Project/chat access is assigned separately.</p>
            <code className="mt-2 block break-all rounded bg-surface p-2 text-sm">{row.result.tempPassword}</code>
            <button type="button" className={`${buttonClass('quiet', 'sm')} mt-2`} onClick={async () => {
              if (row.result?.kind !== 'created') return
              try {
                await navigator.clipboard.writeText(`Portal: ${window.location.origin}/login\nEmail: ${row.result.email}\nPassword: ${row.result.tempPassword}\n\nKeep these login details private. Your assigned project chats will appear in Inbox.`)
                setCopyStatus((s) => ({ ...s, [row.id]: 'Copied. Share privately with this member only.' }))
              } catch { setCopyStatus((s) => ({ ...s, [row.id]: 'Copy unavailable. Select and copy the password manually.' })) }
            }}>Copy login details</button>
            {copyStatus[row.id] && <p role="status" className="mt-1 text-xs text-soft">{copyStatus[row.id]}</p>}
          </div>}
        </div>
      })}
      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        <button type="button" disabled={pending || rows.length >= MAX_INVITE_ROWS} onClick={() => {
          setRows((items) => items.length < MAX_INVITE_ROWS ? [...items, newRow(crypto.randomUUID(), initialRole)] : items)
          setConfirmClose(false)
        }} className={buttonClass()}>+ Add more</button>
        <button type="submit" disabled={pending || !remaining.length || confirmClose} className={buttonClass('primary')}>{pending ? 'Creating accounts…' : `Create ${remaining.length} ${ownerMode ? 'owner' : 'member'}${remaining.length === 1 ? '' : 's'}`}</button>
        <p role="status" aria-live="polite" className="text-xs text-soft">{created} created · {remaining.length} remaining</p>
      </div>
      <p className="text-xs text-faint">+91 is prefilled: enter the 10-digit mobile number. Change the prefix for another country. No number is saved if only +91 remains. Successful rows are skipped on retry. Keep this page open until creation finishes and you have copied the login details.</p>
    </form>
  </section>
}
