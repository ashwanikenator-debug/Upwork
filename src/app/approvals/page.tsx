import Link from 'next/link'

import { AppShell } from '@/components/app-shell'
import { ApprovalCard } from '@/components/approval-card'
import { requireUser } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { WORKING_CONTRACT_STATUSES } from '@/lib/contract-status'

/**
 * The queue of replies waiting for this person to review and send.
 *
 * Only the selected approver sees their queue. Team-member drafts may be
 * addressed to a team lead, manager, or owner who can send in the chat.
 */
export default async function ApprovalsPage() {
  const user = await requireUser()
  const supabase = createAdminClient()

  const { data: drafts } = await supabase
    .from('outbound_drafts')
    .select('*')
    .eq('owner_id', user.id)
    .eq('status', 'pending')
    .order('created_at', { ascending: true })

  const list = drafts ?? []

  const [{ data: authors }, { data: rooms }] = await Promise.all([
    supabase.from('app_users').select('id, full_name, email'),
    supabase
      .from('up_rooms')
      .select('room_id, room_name, topic')
      .in('contract_status', [...WORKING_CONTRACT_STATUSES]),
  ])

  const authorName = new Map(
    (authors ?? []).map((a) => [a.id, a.full_name || a.email] as const),
  )
  const roomInfo = new Map(
    (rooms ?? []).map((r) => [r.room_id, { name: r.room_name, topic: r.topic }] as const),
  )
  const workingList = list.filter((draft) => roomInfo.has(draft.room_id))

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-semibold tracking-tight">Approvals</h1>
      <p className="mt-1 max-w-2xl text-sm text-soft">
        Replies your teammates submitted for review. Read the conversation, edit the message if needed, then approve and send
        or decline with feedback. Every decision is recorded in the activity log.
      </p>

      {workingList.length === 0 ? (
        <div className="mt-6 rounded-[--radius] border bg-surface p-6 text-sm text-soft">
          Nothing waiting on you.
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {workingList.map((draft) => {
            const room = roomInfo.get(draft.room_id)
            return (
              <ApprovalCard
                key={draft.id}
                draftId={draft.id}
                roomId={draft.room_id}
                body={draft.body}
                attachments={draft.attachments}
                note={draft.note}
                error={draft.error}
                sending={Boolean(draft.decided_at)}
                createdAt={draft.created_at}
                authorName={authorName.get(draft.author_id) ?? 'A teammate'}
                roomName={room?.name ?? 'Conversation'}
                roomTopic={room?.topic ?? null}
                roomHref={`/inbox/${draft.room_id}`}
              />
            )
          })}
        </div>
      )}

      <p className="mt-6 text-xs text-soft">
        You are the selected approver for these replies. Read the full context before sending:{' '}
        <Link href="/inbox" className="underline underline-offset-2">
          open the conversation
        </Link>{' '}
        for full context.
      </p>
    </AppShell>
  )
}
