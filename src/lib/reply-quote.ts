export type ReplyQuote = {
  storyId: string
  author: string
  body: string
}

export function replyWithQuote(reply: string, quote: ReplyQuote | null): string {
  if (!quote) return reply
  const author = quote.author.replace(/[\r\n]+/g, ' ').trim() || 'Message'
  const lines = quote.body.replace(/\r\n?/g, '\n').split('\n')
  const quoted = [`> ${author} wrote`, ...lines.map(line => `> ${line}`)].join('\n')
  return `${quoted}\n\n${reply}`
}
