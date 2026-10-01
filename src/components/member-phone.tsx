'use client'

import { useState, useTransition } from 'react'
import { updateMemberPhone } from '@/app/team/invite-actions'
import { whatsAppHref } from '@/lib/phone'

export function MemberPhone({ userId, phone }: { userId: string; phone: string | null }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(phone ?? '+91 ')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  if (editing) return (
    <form className="min-w-48 space-y-2" onSubmit={(event) => {
      event.preventDefault()
      setError(null)
      startTransition(async () => {
        const result = await updateMemberPhone(userId, value)
        if (result.error) setError(result.error)
        else setEditing(false)
      })
    }}>
      <label className="block text-xs text-soft">
        WhatsApp number · +91 default
        <input type="tel" autoComplete="tel" maxLength={80} autoFocus value={value}
          onChange={(event) => setValue(event.target.value)} placeholder="+91 98765 43210"
          className="mt-1 block w-full rounded border bg-sunk px-2 py-1 text-sm text-ink" />
      </label>
      <p className="text-xs text-faint">Enter 10 digits after +91; change the prefix for another country. Leave blank to remove. Changes are logged.</p>
      <div className="flex gap-2">
        <button disabled={pending} className="rounded bg-action px-2 py-1 text-xs text-action-ink disabled:opacity-50">{pending ? 'Saving…' : 'Save number'}</button>
        <button type="button" disabled={pending} onClick={() => setEditing(false)} className="rounded border px-2 py-1 text-xs">Cancel</button>
      </div>
      {error && <p role="alert" className="text-xs text-stop">{error}</p>}
    </form>
  )
  return (
    <div className="space-y-1">
      <div className="whitespace-nowrap text-xs tabular">{phone || 'Not added'}</div>
      <div className="flex flex-wrap gap-2 text-xs">
        <button type="button" className="rounded border px-2 py-1 hover:bg-sunk" onClick={() => {
          setValue(phone ?? '+91 ')
          setError(null)
          setEditing(true)
        }}>{phone ? 'Edit number' : 'Add number'}</button>
        {phone && <a href={whatsAppHref(phone)} target="_blank" rel="noopener noreferrer" className="py-1 underline underline-offset-2">Open WhatsApp</a>}
      </div>
    </div>
  )
}
