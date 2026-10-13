'use client'

import { useState, useTransition } from 'react'

import { correctDirection } from '@/app/inbox/actions'

/**
 * "That was us" / "That was them".
 *
 * Appears only on messages whose side was worked out rather than known, because
 * offering to correct a fact the portal recorded itself would invite someone to
 * make it wrong.
 *
 * Deliberately quiet — it sits in the meta line and only darkens on hover. This
 * is a rare repair, not a control anybody needs to see while reading.
 */
export function CorrectDirection({
  storyId,
  roomId,
  direction,
}: {
  storyId: string
  roomId: string
  direction: 'inbound' | 'outbound' | 'unknown'
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function fix(next: 'inbound' | 'outbound') {
    setError(null)
    startTransition(async () => {
      try {
        const result = await correctDirection(storyId, roomId, next)
        if (result.error) setError(result.error)
      } catch { setError('Could not confirm the sender. Please try again.') }
    })
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
    {(['inbound', 'outbound'] as const).filter(next => next !== direction).map(next => <button
      key={next}
      type="button"
      onClick={() => fix(next)}
      disabled={pending}
      title={
        next === 'inbound'
          ? 'Confirm this was sent by the client. Place it on the left.'
          : 'Mark this as sent by the agency — for replies sent from Upwork rather than the portal.'
      }
      className="text-faint underline decoration-dotted underline-offset-2 hover:text-ink disabled:opacity-50"
    >
      {pending ? 'Saving…' : next === 'inbound' ? 'Client · left' : 'Our team · right'}
    </button>)}
    {error && <span role="alert" className="text-stop">{error}</span>}
    </span>
  )
}
