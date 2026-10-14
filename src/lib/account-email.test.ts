import assert from 'node:assert/strict'
import test from 'node:test'
import { accountEmailConfig, deliverWelcomeEmail, welcomeMessage } from './account-email.ts'
import { runInviteRows, pendingInviteRows, type InviteRow, type RowResult } from './member-invites.ts'

const env = { ACCOUNT_EMAIL_ENABLED: 'true', ACCOUNT_SMTP_HOST: 'smtp.example.com', ACCOUNT_SMTP_PORT: '465', ACCOUNT_SMTP_USER: 'sender@example.com', ACCOUNT_SMTP_PASS: 'test-secret', ACCOUNT_SMTP_FROM: 'sender@example.com', NEXT_PUBLIC_APP_URL: 'https://crm.example.com' }
const account = { email: 'member@example.com', fullName: 'Test Member', password: 'unique-test-password' }

test('welcome configuration requires explicit opt-in, TLS ports and a safe HTTPS login origin', () => {
  assert.equal(accountEmailConfig({ ...env, ACCOUNT_EMAIL_ENABLED: 'false' }), null)
  for (const key of ['ACCOUNT_SMTP_HOST', 'ACCOUNT_SMTP_USER', 'ACCOUNT_SMTP_PASS', 'ACCOUNT_SMTP_FROM', 'NEXT_PUBLIC_APP_URL']) assert.equal(accountEmailConfig({ ...env, [key]: '' }), null)
  assert.equal(accountEmailConfig({ ...env, ACCOUNT_SMTP_PORT: '25' }), null)
  assert.equal(accountEmailConfig({ ...env, ACCOUNT_SMTP_FROM: 'a@example.com\r\nBcc: b@example.com' }), null)
  for (const url of ['http://crm.example.com', 'https://user:pass@crm.example.com', 'https://crm.example.com/?redirect=elsewhere', 'https://crm.example.com/#foo', 'https://crm.example.com/path']) assert.equal(accountEmailConfig({ ...env, NEXT_PUBLIC_APP_URL: url }), null)
  assert.equal(accountEmailConfig(env)?.loginUrl, 'https://crm.example.com/login')
  assert.equal(accountEmailConfig({ ...env, ACCOUNT_SMTP_PORT: '587' })?.port, 587)
})

test('welcome message is private to one recipient and contains credentials without mandatory reset', () => {
  const message = welcomeMessage(account, accountEmailConfig(env)!)
  assert.equal(message.to, account.email)
  assert.deepEqual(Object.keys(message).sort(), ['from', 'subject', 'text', 'to'])
  assert.ok(message.text.includes(account.password))
  assert.ok(message.text.includes('https://crm.example.com/login'))
  assert.ok(message.text.includes('not required on first login'))
  assert.throws(() => welcomeMessage({ ...account, email: 'x@example.com, y@example.com' }, accountEmailConfig(env)!))
})

test('provisioning failure or disabled/incomplete email settings never invoke SMTP', async () => {
  let calls = 0
  const send = async () => { calls++; return true }
  assert.equal(await deliverWelcomeEmail(account, false, env, send), 'skipped')
  assert.equal(await deliverWelcomeEmail(account, true, { ...env, ACCOUNT_EMAIL_ENABLED: 'false' }, send), 'disabled')
  assert.equal(await deliverWelcomeEmail(account, true, { ...env, ACCOUNT_SMTP_PASS: '' }, send), 'not_configured')
  assert.equal(calls, 0)
})

test('SMTP outcomes are sanitized and timeout is unknown without retry', async () => {
  assert.equal(await deliverWelcomeEmail(account, true, env, async () => true), 'accepted')
  assert.equal(await deliverWelcomeEmail(account, true, env, async () => false), 'failed')
  let calls = 0
  assert.equal(await deliverWelcomeEmail(account, true, env, async () => { calls++; throw new Error(`SMTP ${account.password}`) }), 'unknown')
  assert.equal(calls, 1)
})

test('bulk welcomes isolate recipients/passwords for every role; mail failures do not retry account creation', async () => {
  const roles = ['owner', 'manager', 'team_lead', 'team_member', 'bidder'] as const
  const rows: InviteRow[] = roles.map((role) => ({ id: role, role, fullName: role, email: `${role}@example.com` }))
  const results = new Map<string, RowResult>()
  const messages: { to: string; text: string }[] = []
  await runInviteRows(rows, async (input) => {
    const password = `test-only-${input.role}-password`
    const emailStatus = await deliverWelcomeEmail({ email: input.email, fullName: input.fullName, password }, true, env, async (message) => { messages.push(message); return input.role !== 'manager' })
    return { ok: true, email: input.email, tempPassword: password, emailStatus }
  }, (id, result) => results.set(id, result), () => {})
  assert.equal(messages.length, 5)
  for (const role of roles) {
    const message = messages.find((m) => m.to === `${role}@example.com`)!
    assert.ok(message.text.includes(`test-only-${role}-password`))
    for (const other of roles.filter((r) => r !== role)) assert.ok(!message.text.includes(`test-only-${other}-password`))
  }
  assert.equal(results.get('manager')?.kind, 'created')
  assert.equal(pendingInviteRows(rows.map((row) => ({ ...row, result: results.get(row.id) }))).length, 0)
})
