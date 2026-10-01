import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeWhatsAppPhone, whatsAppHref } from './phone.ts'

test('defaults local 10-digit phones to India while preserving international prefixes', () => {
  assert.equal(normalizeWhatsAppPhone('+91 (98765) 43210'), '+919876543210')
  assert.equal(normalizeWhatsAppPhone('0091-98765-43210'), '+919876543210')
  assert.equal(normalizeWhatsAppPhone('+1 212 555 0123'), '+12125550123')
  assert.equal(normalizeWhatsAppPhone('  '), null)
  assert.equal(normalizeWhatsAppPhone('98765 43210'), '+919876543210')
  assert.equal(normalizeWhatsAppPhone('+91 '), null)
  for (const value of ['987654321', '+91987654321', '+91919876543210', '+0123456789', '+123', '+1234567890123456', '+919876543210 ext 12', '+91abc12345']) {
    assert.throws(() => normalizeWhatsAppPhone(value))
  }
})

test('WhatsApp link contains only normalized digits, no message or automatic send', () => {
  assert.equal(whatsAppHref('+91 98765 43210'), 'https://wa.me/919876543210')
  assert.throws(() => whatsAppHref(''))
})
