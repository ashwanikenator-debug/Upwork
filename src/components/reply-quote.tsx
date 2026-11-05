'use client'

import {createContext, useContext, useLayoutEffect, useState} from 'react'
import type {ReplyQuote} from '@/lib/reply-quote'

type QuoteContext = {
  quote: ReplyQuote | null
  setQuote: (quote: ReplyQuote | null) => void
  busy: boolean
  setBusy: (busy: boolean) => void
}
const ReplyQuoteContext = createContext<QuoteContext | null>(null)

export function ReplyQuoteProvider({children, enabled}: {children: React.ReactNode; enabled: boolean}) {
  const [quote, setQuote] = useState<ReplyQuote | null>(null)
  const [busy, setBusy] = useState(false)
  return <ReplyQuoteContext.Provider value={enabled ? {quote, setQuote, busy, setBusy} : null}>
    {children}
  </ReplyQuoteContext.Provider>
}

export function useReplyQuote() {
  return useContext(ReplyQuoteContext)
}

export function QuoteMessageButton({quote}: {quote: ReplyQuote}) {
  const context = useReplyQuote()
  if (!context) return null
  return <button
    type="button"
    disabled={context.busy}
    className="rounded px-1.5 py-0.5 text-xs text-soft underline underline-offset-2 hover:bg-sunk disabled:opacity-40"
    aria-label={`Quote message from ${quote.author}`}
    onClick={() => context.setQuote(quote)}
  >Quote reply</button>
}

export function ReplyQuotePreview({editorId}: {editorId: string}) {
  const context = useReplyQuote()
  const quote = context?.quote
  useLayoutEffect(() => {
    if (quote) document.getElementById(editorId)?.focus()
  }, [quote, editorId])
  if (!quote || !context) return null
  return <div className="my-3 rounded-lg border-l-4 border-accent bg-sunk p-3 text-sm" aria-label="Quoted message">
    <div className="flex items-center justify-between gap-2">
      <strong>Replying to {quote.author}</strong>
      <button type="button" disabled={context.busy} className="text-xs underline" onClick={() => context.setQuote(null)}>Remove quote</button>
    </div>
    <p className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap break-words text-xs text-soft">{quote.body}</p>
    <p className="mt-2 text-xs text-soft">This quoted text will be included with your reply and counts toward its character limit.</p>
  </div>
}
