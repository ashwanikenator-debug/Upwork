import assert from 'node:assert/strict'
import test from 'node:test'
import { inviteSchema, pendingInviteRows, runInviteRows, validateInviteRows, type InviteRow, type RowResult } from './member-invites.ts'

const row = (id: string): InviteRow => ({ id, email: `${id}@example.com`, fullName: `Member ${id}`, role: 'team_member', whatsappPhone: '' })

test('batch validates names, phones, owner permissions and case-insensitive duplicate emails', () => {
  assert.deepEqual(validateInviteRows([row('a'), row('b')], false), {})
  assert.equal(inviteSchema.parse({ ...row('a'), email: ' A@Example.com ' }).email, 'a@example.com')
  const duplicate = validateInviteRows([row('a'), { ...row('b'), email: ' A@Example.com ' }], true)
  assert.ok(duplicate.a && duplicate.b)
  assert.ok(validateInviteRows([{ ...row('a'), fullName: ' ' }], true).a)
  assert.ok(validateInviteRows([{ ...row('a'), email: 'invalid' }], true).a)
  assert.ok(validateInviteRows([{ ...row('a'), whatsappPhone: '9876543210' }], true).a)
  assert.ok(validateInviteRows([{ ...row('a'), role: 'owner' }], false).a)
  assert.deepEqual(validateInviteRows([{ ...row('a'), role: 'owner' }], true), {})
  assert.ok(Object.keys(validateInviteRows(Array.from({ length: 21 }, (_, i) => row(String(i))), true)).length)
})

test('partial failures retain successful credentials, warning accounts and skip them on retry', async () => {
  const rows = [row('a'), row('b'), row('c')]
  const starts: string[] = []
  const results = new Map<string, RowResult>()
  await runInviteRows(rows, async (input) => input.email === 'b@example.com'
    ? { error: 'Account already exists' }
    : { ok: true, email: input.email, tempPassword: 'test-only', notice: input.email === 'c@example.com' ? 'Role needs repair' : undefined },
  (id, result) => results.set(id, result), (id) => starts.push(id))
  assert.deepEqual(starts, ['a', 'b', 'c'])
  assert.equal(results.get('a')?.kind, 'created')
  assert.equal(results.get('b')?.kind, 'error')
  assert.deepEqual(results.get('c'), { kind: 'created', email: 'c@example.com', tempPassword: 'test-only', notice: 'Role needs repair' })
  const updated = rows.map((r) => ({ ...r, result: results.get(r.id) }))
  assert.deepEqual(pendingInviteRows(updated).map((r) => r.id), ['b'])
  const retried: string[] = []
  await runInviteRows(updated, async (input) => {
    retried.push(input.email)
    return { ok: true, email: input.email, tempPassword: 'test-only' }
  }, () => {}, () => {})
  assert.deepEqual(retried, ['b@example.com'])
})

test('interrupted request stops the batch and does not automatically retry an uncertain account', async () => {
  const results = new Map<string, RowResult>()
  const starts: string[] = []
  await runInviteRows([row('a'), row('b')], async () => { throw new Error('Network lost') },
    (id, result) => results.set(id, result), (id) => starts.push(id))
  assert.deepEqual(starts, ['a'])
  assert.equal(results.get('a')?.kind, 'uncertain')
  assert.deepEqual(pendingInviteRows([{ ...row('a'), result: results.get('a') }, row('b')]).map((r) => r.id), ['b'])
})
