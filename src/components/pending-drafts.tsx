'use client'

import { useState, useTransition } from 'react'

import { withdrawDraft } from '@/app/inbox/draft-actions'
import { ApprovalCard } from '@/components/approval-card'
import { DraftAttachmentList } from '@/components/draft-attachment-list'
import { MessageText } from '@/components/message-text'
import type { OutboundDraft } from '@/lib/database.types'

/**
 * Replies queued for approval, shown inline in the thread so the
 * conversation reads in order: what the client said, and what is waiting to go
 * back to them.
 */
export function PendingDrafts({
  drafts,
  currentUserId,
  memberNames,
}: {
  drafts: OutboundDraft[]
  currentUserId: string
  memberNames: Record<string, string>
}) {
  const [handled, setHandled] = useState<Record<string, string>>({})
  const [pending, startTransition] = useTransition()

  if (drafts.length === 0) return null

  return (
    <div className="mt-4 space-y-2">
      {drafts.map((draft) => {
        const done = handled[draft.id]
        if (done) {
          return (
            <p key={draft.id} className="text-xs text-ok">
              {done}
            </p>
          )
        }

        const mineToApprove = draft.owner_id === currentUserId
        const mineToWithdraw = draft.author_id === currentUserId

        if (mineToApprove) return <ApprovalCard key={draft.id} draftId={draft.id} roomId={draft.room_id} body={draft.body}
          note={draft.note} attachments={draft.attachments} error={draft.error} sending={Boolean(draft.decided_at)} createdAt={draft.created_at}
          authorName={memberNames[draft.author_id] ?? 'a teammate'} roomName="Reply awaiting your approval"
          roomTopic={null} roomHref={`/inbox/${draft.room_id}`} />

        return (
          <div
            key={draft.id}
            className="ml-auto max-w-[85%] rounded-[--radius] border border-dashed border-line-strong bg-sunk p-3"
          >
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-medium text-ink">Awaiting approval</span>
              <span className="text-[11px] text-soft">
                written by {memberNames[draft.author_id] ?? 'a teammate'} · reviewer{' '}
                {memberNames[draft.owner_id] ?? 'a teammate'}
              </span>
            </div>

            <p className="mt-1 whitespace-pre-wrap text-sm"><MessageText body={draft.body} /></p>

            <DraftAttachmentList draftId={draft.id} files={draft.attachments ?? []} />
            {draft.note && (
              <p className="mt-1 text-[11px] text-soft">Note: {draft.note}</p>
            )}

            {(mineToApprove || mineToWithdraw) && (
              <div className="mt-2 flex gap-2">
                {mineToWithdraw && (
                  <button
                    type="button"
                    disabled={pending || Boolean(draft.decided_at)}
                    onClick={() =>
                      startTransition(async () => {
                        const r = await withdrawDraft(draft.id)
                        setHandled((h) => ({ ...h, [draft.id]: r?.error ?? 'Withdrawn.' }))
                      })
                    }
                    className="rounded-[--radius-sm] border px-3 py-1.5 text-xs text-soft hover:text-stop disabled:opacity-50"
                  >
                    Withdraw
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
