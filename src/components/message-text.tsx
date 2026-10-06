import { messageParts, type MessagePart } from '@/lib/message-format'

function renderParts(parts: MessagePart[]): React.ReactNode {
  return parts.map((part, i) => part.kind === 'strong' ? <strong key={i}>{renderParts(part.children)}</strong>
    : part.kind === 'em' ? <em key={i}>{renderParts(part.children)}</em>
    : part.kind === 'code' ? <code key={i}>{part.text}</code> : 'text' in part ? part.text : null)
}

/** React escapes all text; message content can never inject HTML or scripts. */
export function MessageText({ body }: { body: string }) {
  return <>{renderParts(messageParts(body))}</>
}
