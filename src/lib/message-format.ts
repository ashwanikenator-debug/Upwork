export type TextEdit = { value: string; start: number; end: number }
export function insertMessageText(value: string, start: number, end: number, text: string): TextEdit {
  return { value: value.slice(0, start) + text + value.slice(end), start: start + text.length, end: start + text.length }
}
export function formatMessageText(value: string, start: number, end: number, marker: '**' | '*'): TextEdit {
  const selected = value.slice(start, end)
  if (start >= marker.length && value.slice(start - marker.length, start) === marker && value.slice(end, end + marker.length) === marker) {
    return { value: value.slice(0, start - marker.length) + selected + value.slice(end + marker.length), start: start - marker.length, end: end - marker.length }
  }
  const text = selected || (marker === '**' ? 'bold text' : 'italic text')
  return { value: value.slice(0, start) + marker + text + marker + value.slice(end), start: start + marker.length, end: start + marker.length + text.length }
}

export type MessagePart = { kind: 'text' | 'code'; text: string } | { kind: 'strong' | 'em'; children: MessagePart[] }
/** A deliberately small, HTML-free preview for the toolbar's supported formats. */
export function messageParts(value: string): MessagePart[] {
  const frames: { marker: string; start: number; parts: MessagePart[] }[] = [{ marker: '', start: 0, parts: [] }]
  const top = () => frames[frames.length - 1]
  const pattern = /\\[*`\\]|`[^`\n]+`|\*{1,3}/g
  let cursor = 0
  for (const match of value.matchAll(pattern)) {
    if (match.index > cursor) top().parts.push({ kind: 'text', text: value.slice(cursor, match.index) })
    const token = match[0]
    if (token.startsWith('`')) top().parts.push({ kind: 'code', text: token.slice(1, -1) })
    else if (token.startsWith('\\')) top().parts.push({ kind: 'text', text: token.slice(1) })
    else {
      let remaining = token.length
      while (remaining > 0) {
        const current = top()
        if (current.marker && (current.marker.length === remaining || remaining === 3)) {
          frames.pop()
          top().parts.push({ kind: current.marker === '**' ? 'strong' : 'em', children: current.parts })
          remaining -= current.marker.length
        } else {
          const marker = remaining >= 2 ? '**' : '*'
          frames.push({ marker, start: match.index + token.length - remaining, parts: [] })
          remaining -= marker.length
        }
      }
    }
    cursor = match.index + match[0].length
  }
  if (cursor < value.length) top().parts.push({ kind: 'text', text: value.slice(cursor) })
  // Incomplete Markdown stays readable as typed, rather than hiding markers.
  if (frames.length > 1) frames[0].parts.push({ kind: 'text', text: value.slice(frames[1].start) })
  return frames[0].parts
}
