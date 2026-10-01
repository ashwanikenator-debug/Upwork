/** Store international numbers only; never guess the member's country. */
export function normalizeWhatsAppPhone(value: string): string | null {
  const compact = value.trim().replace(/[\s().-]/g, '')
  if (!compact) return null
  const phone = compact.startsWith('00') ? `+${compact.slice(2)}` : compact
  if (!/^\+[1-9][0-9]{7,14}$/.test(phone)) {
    throw new Error('Enter a WhatsApp number with country code, e.g. +91 98765 43210. Leave blank if unavailable.')
  }
  return phone
}

export function whatsAppHref(phone: string): string {
  const normalized = normalizeWhatsAppPhone(phone)
  if (!normalized) throw new Error('A phone number is required')
  return `https://wa.me/${normalized.slice(1)}`
}
