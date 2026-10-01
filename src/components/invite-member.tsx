'use client'

import { useState, useTransition } from 'react'

import { inviteMember } from '@/app/team/invite-actions'
import type { AppRole } from '@/lib/database.types'
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions'

export function InviteMember({ canCreateOwner }: { canCreateOwner: boolean }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [whatsappPhone, setWhatsappPhone] = useState('')
  const [role, setRole] = useState<AppRole>('team_member')
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<{ email: string; tempPassword: string; notice?: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const roles: AppRole[] = canCreateOwner
    ? ['team_member', 'team_lead', 'bidder', 'manager', 'owner']
    : ['team_member', 'team_lead', 'bidder', 'manager']

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)

    startTransition(async () => {
      const result = await inviteMember({ email, fullName, role, whatsappPhone })
      if (result?.error) {
        setError(result.error)
        return
      }
      if (result?.ok && result.tempPassword) {
        setCreated({ email: result.email!, tempPassword: result.tempPassword, notice: result.notice })
        setEmail('')
        setFullName('')
        setWhatsappPhone('')
        setRole('team_member')
      }
    })
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-[--radius-sm] bg-action px-3.5 py-2 text-sm font-medium text-action-ink"
      >
        Add member
      </button>
    )
  }

  return (
    <div className="rounded-[--radius] border bg-surface p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Add a member</h2>
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            setCreated(null)
          }}
          className="text-sm text-soft hover:text-ink"
        >
          Close
        </button>
      </div>

      {created ? (
        <div className="mt-4 rounded-[--radius-sm] bg-ok/10 p-4">
          <p className="text-sm text-ok">Account created for {created.email}.</p>
          {created.notice && <p role="alert" className="mt-2 text-sm text-stop">{created.notice}</p>}
          <p className="mt-2 text-xs text-soft">
            Send them this. The password is shown once and never stored in readable form. They do
            not need an Upwork login of their own — the portal holds the agency&apos;s profiles.
          </p>

          <pre className="code mt-2 whitespace-pre-wrap rounded bg-sunk px-3 py-2 text-xs">
{`Portal: ${typeof window === 'undefined' ? '' : window.location.origin}
Email:    ${created.email}
Password: ${created.tempPassword}

Sign in and you're ready — the conversations you have been
given access to are already there. Change your password
from the Team page after your first sign-in.`}
          </pre>

          <button
            type="button"
            onClick={() =>
              navigator.clipboard?.writeText(
                `Portal: ${window.location.origin}\nEmail: ${created.email}\n` +
                  `Password: ${created.tempPassword}\n\n` +
                  `Sign in and you're ready — the conversations you have been given ` +
                  `access to are already there.`,
              )
            }
            className="mt-2 rounded-[--radius-sm] border px-3 py-1.5 text-xs hover:bg-sunk"
          >
            Copy handoff message
          </button>

          <button
            type="button"
            onClick={() => setCreated(null)}
            className="ml-2 mt-2 text-sm text-ink underline underline-offset-2"
          >
            Add another
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full name"
            aria-label="Full name"
            className="rounded-[--radius-sm] border bg-sunk px-3 py-2 text-sm outline-none focus:border-line-strong"
          />
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="email@your-agency.com"
            aria-label="Email address"
            className="rounded-[--radius-sm] border bg-sunk px-3 py-2 text-sm outline-none focus:border-line-strong"
          />
          <label className="text-xs text-soft">
            WhatsApp number (optional)
            <input
              type="tel"
              autoComplete="tel"
              maxLength={80}
              value={whatsappPhone}
              onChange={(e) => setWhatsappPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="mt-1 block w-full rounded-[--radius-sm] border bg-sunk px-3 py-2 text-sm text-ink outline-none focus:border-line-strong"
            />
            <span className="mt-1 block">Include country code. Owners and managers manage numbers; team leads can edit their own.</span>
          </label>
          <div className="flex items-start gap-2 pt-5">
            <select
              value={role}
              aria-label="Member role"
              onChange={(e) => setRole(e.target.value as AppRole)}
              className="flex-1 rounded-[--radius-sm] border bg-sunk px-2 py-2 text-sm outline-none focus:border-line-strong"
            >
              {roles.map((r) => (
                <option key={r} value={r} title={ROLE_DESCRIPTIONS[r]}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={pending}
              className="rounded-[--radius-sm] bg-action px-3.5 py-2 text-sm font-medium text-action-ink disabled:opacity-50"
            >
              {pending ? '…' : 'Create'}
            </button>
          </div>

          <p className="text-xs text-soft sm:col-span-2">{ROLE_DESCRIPTIONS[role]}</p>

          {error && <p role="alert" className="text-sm text-stop sm:col-span-2">{error}</p>}
        </form>
      )}
    </div>
  )
}
