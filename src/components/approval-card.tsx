'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'

import { approveDraft, declineDraft } from '@/app/inbox/draft-actions'
import { formatDateTime } from '@/lib/format'
import { MESSAGE_MAX_LENGTH } from '@/lib/upwork/types'
import { MessageEditor } from '@/components/message-editor'
import { MessageText } from '@/components/message-text'
import { DraftAttachmentList } from '@/components/draft-attachment-list'
import type { DraftAttachment } from '@/lib/draft-attachments'
import { SecureUpload, useSecureUpload } from '@/components/secure-upload'

export function ApprovalCard({
  draftId,
  roomId,
  body,
  note,
  error,
  createdAt,
  authorName,
  roomName,
  roomTopic,
  roomHref,
  sending = false,
  attachments = [],
}: {
  draftId: string
  roomId: string
  body: string
  note: string | null
  error: string | null
  createdAt: string
  authorName: string
  roomName: string
  roomTopic: string | null
  roomHref: string
  sending?: boolean
  attachments?: DraftAttachment[]
}) {
  const [editing, setEditing] = useState(false)
  const [reviewBody, setReviewBody] = useState(body)
  const [locked, setLocked] = useState(false)
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [pending, startTransition] = useTransition()
  const secureUpload = useSecureUpload()
  const blocked = pending || sending || locked || secureUpload.busy
  const finalBody = editing ? reviewBody : body
  const changed = finalBody.trim() !== body.trim()
  const valid = finalBody.trim().length > 0 && finalBody.trim().length <= MESSAGE_MAX_LENGTH

  useEffect(() => {
    if (!changed || (result && !failed)) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed, result, failed])

  function approve() {
    if (blocked || !valid || !secureUpload.ready) return
    setResult(null)
    startTransition(async () => {
      let response
      try { response = await approveDraft(draftId, finalBody, body, secureUpload.active?secureUpload.selection:undefined) }
      catch {
        setFailed(true)
        setLocked(true)
        setResult('Could not confirm the result. Check the conversation and refresh before trying again. Your edited text remains here.')
        return
      }
      if (response?.error) {
        if ('locked' in response && response.locked) setLocked(true)
        setFailed(true)
        setResult(response.error)
        return
      }
      setFailed(false)
      setResult('Approved and sent to the client.')
    })
  }

  function decline() {
    startTransition(async () => {
      const response = await declineDraft(draftId, reason)
      if (response?.error) {
        setFailed(true)
        setResult(response.error)
        return
      }
      setFailed(false)
      setResult('Declined.')
    })
  }

  if (result && !failed) {
    return (
      <div className="rounded-[--radius] border bg-surface p-4 text-sm text-ok">{result}</div>
    )
  }

  return (
    <article className="min-w-0 rounded-[--radius] border bg-surface p-4">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <Link href={roomHref} className="text-sm font-medium underline-offset-2 hover:underline">
          {roomName}
        </Link>
        {roomTopic && <span className="text-xs text-soft">· {roomTopic}</span>}
        <span className="ml-auto text-xs text-soft">
          {authorName} · <span className="tabular">{formatDateTime(createdAt)}</span>
        </span>
      </div>

      {/* Keep long drafts, original text and previews inside a keyboard-scrollable
          review area. Decision controls deliberately stay outside this viewport. */}
      <div role="region" aria-label="Draft review content" tabIndex={0}
        className="mt-3 max-h-[min(45dvh,24rem)] overflow-y-auto break-words rounded-[--radius-sm] focus-visible:outline-2 focus-visible:outline-action">
      {editing ? <div>
        <label htmlFor={`review-${draftId}`} className="text-sm font-medium">Message to send to the client</label>
        <MessageEditor id={`review-${draftId}`} value={reviewBody} onChange={setReviewBody}
          disabled={blocked} rows={12} maxLength={MESSAGE_MAX_LENGTH}
          className="mt-2 max-h-[30dvh] w-full resize-y rounded border bg-surface p-3 text-sm leading-relaxed outline-none focus:border-action disabled:opacity-60" />
        <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-soft"><span>Edits are sent only when you approve. Original draft stays in history.</span><span>{reviewBody.length.toLocaleString()} / {MESSAGE_MAX_LENGTH.toLocaleString()}</span></div>
        {!valid && <p className="mt-1 text-xs text-stop">Enter a message within the character limit.</p>}
        <details className="mt-2 text-xs"><summary className="cursor-pointer text-soft">View original draft by {authorName}</summary><p className="mt-2 whitespace-pre-wrap break-words rounded bg-sunk p-3">{body}</p></details>
      </div> : <p className="whitespace-pre-wrap break-words rounded-[--radius-sm] bg-sunk p-3 text-sm"><MessageText body={body} /></p>}

      {(sending || locked) && <p role="status" className="mt-2 text-sm text-warn">Sending or awaiting delivery verification. Check the conversation; do not send a duplicate.</p>}

      <DraftAttachmentList draftId={draftId} files={attachments} />
      {note && (
        <p className="mt-2 text-xs text-soft">
          <span className="font-medium">Note from {authorName}:</span> {note}
        </p>
      )}

      {error && (
        <p className="mt-2 rounded bg-stop/10 px-2 py-1 text-xs text-stop">
          Last attempt failed: {error}
        </p>
      )}
      </div>

      <SecureUpload key={secureUpload.generation} roomId={roomId} draftId={draftId} state={secureUpload} disabled={pending || sending || locked}/>

      {declining ? (
        <div className="mt-3">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why? (optional, shown to the author)"
            className="w-full rounded-[--radius-sm] bg-sunk px-3 py-2 text-sm outline-none"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={decline}
              disabled={blocked}
              className="rounded-[--radius-sm] bg-stop px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
            >
              {pending ? '…' : 'Confirm decline'}
            </button>
            <button
              type="button"
              onClick={() => setDeclining(false)}
              disabled={blocked}
              className="rounded-[--radius-sm] border px-3 py-1.5 text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={blocked} onClick={() => {
            if (editing) { setReviewBody(body); setEditing(false) } else setEditing(true)
          }} className="rounded-[--radius-sm] border px-3 py-2 text-sm disabled:opacity-50">{editing ? 'Cancel edits' : 'Edit message'}</button>
          <button
            type="button"
            onClick={approve}
            disabled={blocked || !valid || !secureUpload.ready}
            className="rounded-[--radius-sm] bg-action px-3.5 py-2 text-sm font-medium text-action-ink disabled:opacity-50"
          >
            {pending ? 'Sending…' : changed ? 'Approve & send edited message' : 'Approve & send'}
          </button>
          <button
            type="button"
            onClick={() => setDeclining(true)}
            disabled={blocked}
            className="rounded-[--radius-sm] border px-3 py-2 text-sm text-soft hover:text-stop"
          >
            Decline
          </button>
        </div>
      )}

      {result && failed && <p className="mt-2 text-sm text-stop">{result}</p>}
    </article>
  )
}
