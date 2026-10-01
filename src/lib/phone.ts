/** India is the portal's explicit default; international prefixes are preserved. */
export function normalizeWhatsAppPhone(value: string): string | null {
  const compact = value.trim().replace(/[\s().-]/g, '')
  if (!compact || compact === '+91') return null
  const phone = compact.startsWith('00') ? `+${compact.slice(2)}` : /^[0-9]{10}$/.test(compact) ? `+91${compact}` : compact
  if (!/^\+[1-9][0-9]{7,14}$/.test(phone) || (phone.startsWith('+91') && phone.length !== 13)) {
    throw new Error('Enter a 10-digit Indian mobile number, or a full international number with country code. Leave blank if unavailable.')
  }
  return phone
}

export function whatsAppHref(phone: string): string {
  const normalized = normalizeWhatsAppPhone(phone)
  if (!normalized) throw new Error('A phone number is required')
  return `https://wa.me/${normalized.slice(1)}`
}
