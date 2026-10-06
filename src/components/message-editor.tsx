'use client'

import { useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from 'react'
import { formatMessageText, insertMessageText, type TextEdit } from '@/lib/message-format'
import { MessageText } from '@/components/message-text'

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string; onChange: (value: string) => void
}
const EMOJI = [['👍', 'Thumbs up'], ['😊', 'Smile'], ['🙏', 'Thank you'], ['✅', 'Check mark'], ['🎉', 'Celebration'], ['👋', 'Wave'], ['🙂', 'Friendly smile'], ['👌', 'OK']] as const
const QUICK_REPLIES = ['Thanks!', 'Got it, thank you.', "I’ll check and update you."]

export function MessageEditor({ value, onChange, disabled, maxLength, ...props }: Props) {
  const input = useRef<HTMLTextAreaElement>(null)
  const selection = useRef<TextEdit | null>(null)
  const [panel, setPanel] = useState<'emoji' | 'quick' | null>(null)
  const [preview, setPreview] = useState(false)
  const [notice, setNotice] = useState('')
  useLayoutEffect(() => {
    if (!selection.current || !input.current) return
    input.current.focus()
    input.current.setSelectionRange(selection.current.start, selection.current.end)
    selection.current = null
  }, [value])
  function edit(text: string, formatting = false) {
    if (disabled) return
    const start = input.current?.selectionStart ?? value.length
    const end = input.current?.selectionEnd ?? value.length
    const next = formatting ? formatMessageText(value, start, end, text as '**' | '*') : insertMessageText(value, start, end, text)
    if (maxLength && next.value.length > maxLength) { setNotice('This would exceed the message character limit. Shorten the text first.'); return }
    setNotice('')
    selection.current = next
    onChange(next.value)
    setPanel(null)
  }
  const button = 'rounded px-2 py-1 text-xs text-soft hover:bg-sunk hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40'
  return <div className="min-w-0">
    <div role="toolbar" aria-label="Message formatting" className="mb-1 flex flex-wrap items-center gap-1 rounded border border-line bg-surface p-1">
      <button type="button" disabled={disabled} aria-label="Bold selected text" title="Bold (Ctrl+B)" className={`${button} font-bold`} onMouseDown={(e) => e.preventDefault()} onClick={() => edit('**', true)}>B</button>
      <button type="button" disabled={disabled} aria-label="Italic selected text" title="Italic (Ctrl+I)" className={`${button} italic`} onMouseDown={(e) => e.preventDefault()} onClick={() => edit('*', true)}>I</button>
      <button type="button" disabled={disabled} className={button} aria-expanded={panel === 'emoji'} onMouseDown={(e) => e.preventDefault()} onClick={() => setPanel(panel === 'emoji' ? null : 'emoji')}>😊 Emoji</button>
      <button type="button" disabled={disabled} className={button} aria-label="Insert thumbs up" onMouseDown={(e) => e.preventDefault()} onClick={() => edit('👍')}>👍</button>
      <button type="button" disabled={disabled} className={button} aria-expanded={panel === 'quick'} onMouseDown={(e) => e.preventDefault()} onClick={() => setPanel(panel === 'quick' ? null : 'quick')}>Quick replies</button>
      <button type="button" className={`${button} ml-auto`} aria-pressed={preview} onClick={() => setPreview(!preview)}>Preview</button>
    </div>
    {panel && <div className="mb-2 flex flex-wrap gap-1 rounded border border-line bg-surface p-2" onKeyDown={(e) => { if (e.key === 'Escape') { setPanel(null); input.current?.focus() } }}>
      {panel === 'emoji' ? EMOJI.map(([emoji, label]) => <button key={label} type="button" disabled={disabled} aria-label={`Insert ${label.toLowerCase()}`} className={`${button} text-lg`} onMouseDown={(e) => e.preventDefault()} onClick={() => edit(emoji)}>{emoji}</button>)
        : QUICK_REPLIES.map((text) => <button key={text} type="button" disabled={disabled} className={`${button} border border-line`} onMouseDown={(e) => e.preventDefault()} onClick={() => edit(text)}>{text}</button>)}
      <p className="w-full text-[10px] text-faint">Inserts into your draft only. Review before sending.</p>
    </div>}
    <textarea {...props} ref={input} disabled={disabled} value={value} onChange={(e) => { setNotice(''); onChange(e.target.value) }} onKeyDown={(e) => {
      props.onKeyDown?.(e)
      if (!e.defaultPrevented && (e.ctrlKey || e.metaKey) && !e.altKey && ['b', 'i'].includes(e.key.toLowerCase())) {
        e.preventDefault(); edit(e.key.toLowerCase() === 'b' ? '**' : '*', true)
      }
    }} />
    {notice && <p role="status" className="text-xs text-stop">{notice}</p>}
    {preview && <div className="mt-2 max-h-40 overflow-y-auto rounded border border-line bg-sunk p-3 text-sm">
      <p className="mb-1 text-[10px] uppercase tracking-wide text-faint">Formatting preview · not sent</p>
      <div className="whitespace-pre-wrap break-words"><MessageText body={value} /></div>
    </div>}
  </div>
}
