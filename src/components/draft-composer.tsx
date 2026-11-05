'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

import { submitApprovalDraft } from '@/lib/submit-approval-draft'
import { MessageEditor } from '@/components/message-editor'
import { ReplyQuotePreview, useReplyQuote } from '@/components/reply-quote'
import { replyWithQuote } from '@/lib/reply-quote'
import { MESSAGE_MAX_LENGTH } from '@/lib/upwork/types'
import type { ClientMention } from '@/lib/client-mentions'

import { AttachButton, StagedFiles, useAttachments } from '@/components/attachment-picker'

type Approver = { id: string; name: string }

/**
 * Composing a reply for another teammate to review and send.
 *
 * Shown when the signed-in member cannot post to this conversation from their
 * own Upwork account. Only team members use this path; they may address a team
 * lead, manager, or owner who is able to send in the conversation.
 */
export function DraftComposer({
  roomId,
  approvers,
  reason,
  clientMentions,
}: {
  roomId: string
  approvers: Approver[]
  reason: string
  clientMentions?: ClientMention[]
}) {
  const router = useRouter()
  const [body, setBody] = useState('')
  const [note, setNote] = useState('')
  const [ownerId, setOwnerId] = useState(approvers[0]?.id ?? '')
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [pending, startTransition] = useTransition()

  const attachments = useAttachments()
  const quoteState = useReplyQuote()
  const [reading, setReading] = useState(false)
  const readingRef = useRef(false)
  const requestId = useRef<string | null>(null)
  const tooLarge = attachments.files.reduce((n, file) => n + file.size, 0) > 35 * 1024 * 1024
  async function pickFiles(files: FileList | File[] | null) {
    if (pending || readingRef.current) return
    readingRef.current = true
    setReading(true)
    try { await attachments.add(files) }
    catch { attachments.setError('Could not read that file. Please select it again.') }
    finally { readingRef.current = false; setReading(false) }
  }

  const replyBody = replyWithQuote(body, quoteState?.quote ?? null)
  const length = replyBody.trim().length
  const overLimit = length > MESSAGE_MAX_LENGTH

  if (approvers.length === 0) {
    return (
      <div className="rounded-[--radius] border bg-surface p-4 text-sm">
        <p className="font-medium text-stop">No eligible approver yet</p>
        <p className="mt-1 text-soft">
          {reason} A team lead, manager, or owner with permission to send in this conversation must
          be given profile or chat access before a draft can be submitted.
        </p>
      </div>
    )
  }

  if (sent && !quoteState?.quote && !body.trim() && !note.trim() && attachments.files.length === 0) {
    return (
      <div className="rounded-[--radius] border bg-surface p-4 text-sm">
        <p className="font-medium text-ok">Sent for approval</p>
        <p className="mt-1 text-soft">
          {approvers.find((a) => a.id === ownerId)?.name} will see it in their approvals queue. Once
          they approve, it goes to the client from their profile, under their name.
        </p>
        <button
          type="button"
          onClick={() => {
            setSent(false)
            setBody('')
            setNote('')
            attachments.clear()
            requestId.current = null
          }}
          className="mt-3 text-sm text-ink underline underline-offset-2"
        >
          Write another
        </button>
      </div>
    )
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || quoteState?.busy || readingRef.current || tooLarge || overLimit || body.trim().length === 0 || !ownerId) return
    setError(null)
    requestId.current ??= crypto.randomUUID()
    quoteState?.setBusy(true)

    startTransition(async () => {
      try {
        let result
        try { result = await submitApprovalDraft({ roomId, ownerId, body: replyBody, note, requestId: requestId.current!, files: attachments.files.map(({name,type,size,base64}) => ({name,type,size,base64})) }) }
        catch { setError('Could not confirm submission. Your draft and files are still here; retry to check the same submission.'); return }
        if (result?.error) {
          setError(result.error)
          return
        }
        setSent(true)
        setBody('')
        setNote('')
        attachments.clear()
        requestId.current = null
        quoteState?.setQuote(null)
        router.refresh()
      } finally {
        quoteState?.setBusy(false)
      }
    })
  }

  return (
    <form onSubmit={submit} className="rounded-[--radius] border bg-surface p-4" onPaste={(event) => {
      if (event.clipboardData.files.length) { event.preventDefault(); void pickFiles(event.clipboardData.files) }
    }}>
      <p className="text-sm font-medium">Write a reply for approval</p>
      <p className="mt-1 text-xs text-soft">
        {reason} Write it here and it goes to the selected approver. Nothing reaches the client
        until they approve it.
      </p>

      <ReplyQuotePreview editorId={`draft-reply-editor-${roomId}`} />
      <MessageEditor
        id={`draft-reply-editor-${roomId}`}
        clientMentions={clientMentions}
        value={body}
        onChange={setBody}
        disabled={pending}
        maxLength={MESSAGE_MAX_LENGTH}
        aria-label="Reply for approval"
        rows={5}
        placeholder="Write the reply exactly as the client should read it…"
        className="mt-3 w-full resize-y rounded-[--radius-sm] bg-sunk px-3 py-2 text-sm outline-none"
      />

      <div className="mt-3">
        <StagedFiles files={attachments.files} onRemove={attachments.remove} disabled={pending || reading} />
        <div className="flex items-center gap-2"><AttachButton onPick={pickFiles} disabled={pending || reading} /><span className="text-xs text-soft">{reading ? 'Reading files…' : 'Attach files or paste a screenshot · 5 files, 7 MB each, 35 MB total'}</span></div>
        <p className="mt-1 text-xs text-soft">Files are saved with this draft and sent only after approval. For a file larger than 7 MB, explain it in your note; the selected approver can add it using Upwork’s secure upload page before sending.</p>
        {(attachments.error || tooLarge) && <p role="alert" className="mt-1 text-xs text-stop">{tooLarge ? 'Remove files to stay within 35 MB per draft.' : attachments.error}</p>}
      </div>

      <input
        disabled={pending}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Note for the approver (optional, never sent to the client)"
        className="mt-2 w-full rounded-[--radius-sm] bg-sunk px-3 py-2 text-xs outline-none"
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-xs text-soft" htmlFor="approver">
          Approver / send from
        </label>
        <select
          disabled={pending}
          id="approver"
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
          className="rounded-[--radius-sm] border bg-sunk px-2 py-1.5 text-sm outline-none focus:border-line-strong"
        >
          {approvers.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>

        <span className={`tabular ml-auto text-xs ${overLimit ? 'text-stop' : 'text-faint'}`}>
          {length.toLocaleString()} / {MESSAGE_MAX_LENGTH.toLocaleString()}
        </span>

        <button
          type="submit"
          disabled={pending || reading || tooLarge || body.trim().length === 0 || overLimit}
          className="rounded-[--radius-sm] bg-action px-3.5 py-2 text-sm font-medium text-action-ink disabled:opacity-50"
        >
          {pending ? 'Sending…' : 'Send for approval'}
        </button>
      </div>

      {error && <p className="mt-2 text-sm text-stop">{error}</p>}
    </form>
  )
}
