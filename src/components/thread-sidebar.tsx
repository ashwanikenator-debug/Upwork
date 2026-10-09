'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

import { assignRoom, setSecondaryAssignee, syncThread } from '@/app/inbox/actions'

type Member = { id: string; full_name: string | null; email: string; role: string }

/**
 * Routing controls for one conversation.
 *
 * Notes deliberately do NOT live here any more. They are written in the
 * composer, which has the four-signal note mode, and read inline in the thread
 * where the context they refer to actually is. A second, plainer note box in
 * this panel undercut both: it was the easy one to reach, and it looked nothing
 * like the mode that guarantees a note cannot leave the building.
 */
export function ThreadSidebar({
  roomId,
  members,
  assignedTo,
  assignedName,
  observers = [],
  isTeamLead = false,
  currentUserId,
  canAssign,
  projectManaged = false,
  canManageProjects = false,
  participantIds,
}: {
  roomId: string
  members: Member[]
  assignedTo: string | null
  assignedName: string | null
  observers?: { id: string; name: string }[]
  isTeamLead?: boolean
  currentUserId: string
  canAssign: boolean
  projectManaged?: boolean
  canManageProjects?: boolean
  /** Members whose own Upwork account can act in this room. */
  participantIds: string[]
}) {
  const router = useRouter()
  const [assignee, setAssignee] = useState(assignedTo ?? '')
  const [secondaryChoice, setSecondaryChoice] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function refresh() {
    setStatus(null)
    startTransition(async () => {
      const result = await syncThread(roomId)
      setStatus(result?.error ?? `Pulled ${result?.messages ?? 0} messages`)
    })
  }

  function changeAssignee(next: string) {
    const previous = assignee
    setAssignee(next)
    setStatus(null)
    startTransition(async () => {
      try {
        const result = await assignRoom(roomId, next || null, previous || null)
        if (result?.error) {
          setAssignee(previous)
          setStatus(result.error)
        } else {
          setStatus(next ? 'Work and linked chats assigned. Team lead oversight is retained.' : 'Conversation is now unassigned.')
          router.refresh()
        }
      } catch {
        setAssignee(previous)
        setStatus('Could not confirm the save. Refresh before trying again.')
      }
    })
  }

  function changeSecondary(memberId: string, enabled: boolean) {
    setStatus(null)
    startTransition(async () => {
      try {
        const result = await setSecondaryAssignee(roomId, memberId, enabled, assignee || null)
        if (result.error) setStatus(result.error)
        else {
          setSecondaryChoice('')
          setStatus(enabled ? 'Secondary access added. No hours allocated.' : 'Secondary access removed. Primary hours are unchanged.')
          router.refresh()
        }
      } catch {
        setStatus('Could not confirm the save. Refresh before trying again.')
      }
    })
  }

  return (
    <aside className="space-y-4">
      <section className="rounded-[--radius] border bg-surface p-4">
        <h2 className="text-sm font-semibold">Thread</h2>
        <button
          type="button"
          onClick={refresh}
          disabled={pending}
          className="mt-2 w-full rounded-[--radius-sm] border px-3 py-1.5 text-sm transition-colors hover:bg-sunk disabled:opacity-50"
        >
          {pending ? 'Working…' : 'Pull latest'}
        </button>
      </section>

      <section className="rounded-[--radius] border bg-surface p-4">
        <h2 className="text-sm font-semibold">Chat assignments</h2>
        <p className="mt-3 text-xs font-semibold">Primary · work &amp; hours</p>
        <select
          aria-label="Primary assignee"
          value={assignee}
          onChange={(e) => changeAssignee(e.target.value)}
          disabled={pending || !canAssign}
          className="mt-2 w-full rounded-[--radius-sm] border bg-sunk px-2 py-1.5 text-sm outline-none focus:border-line-strong disabled:opacity-50"
        >
          <option value="" disabled={isTeamLead}>{isTeamLead ? 'Choose your team member' : 'Unassigned'}</option>
          {assignee && !members.some(m => m.id === assignee) && <option value={assignee} disabled>{assignedName || 'Current assignee'}{assignee === currentUserId ? ' (you)' : ''}</option>}
          {members.map((m) => {
            const canReply = participantIds.includes(m.id)
            return (
              <option key={m.id} value={m.id}>
                {m.full_name || m.email}
                {m.id === currentUserId ? ' (you)' : ''}
                {m.role === 'team_member' ? ' — approval required' : canReply ? '' : ' — assigned chat access'}
              </option>
            )
          })}
        </select>
        {status && <p role="status" className="mt-2 text-xs text-soft">{status}</p>}
        {isTeamLead && canAssign && <p className="mt-2 text-xs text-soft">Only active members of your team are listed. You remain the responsible team lead.</p>}
        {isTeamLead && !canAssign && <p className="mt-2 text-xs text-warn">This chat is not assigned to your team. Ask the responsible TL or a manager to route it.</p>}
        {projectManaged && <p className="mt-2 text-xs text-soft">Changing primary updates the project and all its linked chats together. {canManageProjects && <Link href="/projects" className="underline">View project ownership</Link>}</p>}

        {assignee && members.find((m) => m.id === assignee)?.role === 'team_member' ? (
          <p className="mt-1.5 rounded bg-warn/10 px-2 py-1 text-xs text-warn">
            This member sees only this assigned client thread. Their replies go to a team lead for
            approval before they are sent.
          </p>
        ) : assignee && !participantIds.includes(assignee) ? (
          <p className="mt-1.5 rounded bg-warn/10 px-2 py-1 text-xs text-warn">
            Reply access follows the assignee’s role and individual chat permissions.
          </p>
        ) : null}
        <div className="mt-4 border-t pt-3">
          <h3 className="text-xs font-semibold">Secondary · view only</h3>
          <p className="mt-1 text-xs text-soft">Multiple people can follow this chat. Its hours count only for the primary, never again for secondary members.</p>
          <ul className="mt-2 space-y-2">
            {observers.map(person => <li key={person.id} className="flex items-center justify-between gap-2 rounded border bg-sunk px-2 py-2 text-xs">
              <span>{person.name}<span className="block text-soft">Secondary · no assigned hours</span></span>
              {canAssign && <button type="button" disabled={pending} onClick={() => changeSecondary(person.id, false)} aria-label={`Remove secondary ${person.name}`} className="underline disabled:opacity-50">Remove</button>}
            </li>)}
          </ul>
          {!observers.length && <p className="mt-2 text-xs text-faint">No secondary members.</p>}
          {canAssign && <div className="mt-2 space-y-2">
            <select aria-label="Add secondary member" value={secondaryChoice} onChange={e => setSecondaryChoice(e.target.value)} disabled={pending || !assignee} className="w-full rounded border bg-sunk px-2 py-1.5 text-sm disabled:opacity-50">
              <option value="">Choose a secondary member</option>
              {members.filter(m => m.id !== assignee && !observers.some(o => o.id === m.id)).map(m => <option key={m.id} value={m.id}>{m.full_name || m.email}</option>)}
            </select>
            <button type="button" onClick={() => changeSecondary(secondaryChoice, true)} disabled={pending || !assignee || !secondaryChoice} className="w-full rounded border px-2 py-1.5 text-sm disabled:opacity-50">Add secondary</button>
          </div>}
          <p className="mt-2 text-xs text-soft">Access applies only to this chat, not the whole profile. Existing independent permissions are unchanged.</p>
        </div>
        <p className="mt-1.5 text-xs text-soft">
          {canAssign
            ? 'Portal-only. The client never sees this assignment.'
            : 'Read-only for your role — a manager or owner routes conversations.'}
        </p>
      </section>

    </aside>
  )
}
