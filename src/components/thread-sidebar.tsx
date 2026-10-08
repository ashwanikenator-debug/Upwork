'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

import { assignRoom, syncThread } from '@/app/inbox/actions'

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
        <h2 className="text-sm font-semibold">Assigned to</h2>
        <select
          aria-label="Assign chat to team member"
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
        {projectManaged && <p className="mt-2 text-xs text-soft">Saving updates the project and all its linked chats together. {canManageProjects && <Link href="/projects" className="underline">View project ownership</Link>}</p>}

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
        <p className="mt-1.5 text-xs text-soft">
          {canAssign
            ? 'Portal-only. The client never sees this assignment.'
            : 'Read-only for your role — a manager or owner routes conversations.'}
        </p>
      </section>

    </aside>
  )
}
