import { z } from 'zod'
import { normalizeWhatsAppPhone } from './phone.ts'
import type { AccountEmailStatus } from './account-email.ts'

export const MAX_INVITE_ROWS = 20
export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
  fullName: z.string().trim().min(1, 'Name is required').max(120),
  role: z.enum(['owner', 'manager', 'team_lead', 'team_member', 'bidder']),
  whatsappPhone: z.string().max(80).optional().default(''),
  leadId: z.union([z.string().uuid(), z.literal('')]).optional().default(''),
  managerId: z.union([z.string().uuid(), z.literal('')]).optional().default(''),
}).refine((value) => value.role !== 'team_member' || Boolean(value.leadId), {
  message: 'Choose this team member’s team lead.', path: ['leadId'],
}).refine((value) => value.role !== 'team_lead' || Boolean(value.managerId), {
  message: 'Choose this team lead’s manager.', path: ['managerId'],
})
export type InviteInput = z.input<typeof inviteSchema>
export type InviteResult = { error?: string; ok?: boolean; tempPassword?: string; email?: string; notice?: string; emailStatus?: AccountEmailStatus }
export type RowResult =
  | { kind: 'created'; email: string; tempPassword: string; notice?: string; emailStatus?: AccountEmailStatus }
  | { kind: 'error' | 'uncertain'; error: string }
export type InviteRow = InviteInput & { id: string; result?: RowResult }
export const pendingInviteRows = (rows: InviteRow[]) => rows.filter((r) => !r.result || r.result.kind === 'error')

/** Validate the whole editable batch before creating any accounts. */
export function validateInviteRows(rows: InviteRow[], canCreateOwner: boolean): Record<string, string> {
  if (rows.length > MAX_INVITE_ROWS) return { [rows[0].id]: `Add up to ${MAX_INVITE_ROWS} members per batch.` }
  const errors: Record<string, string> = {}
  const seen = new Map<string, string>()
  for (const row of rows) {
    const email = row.email.trim().toLowerCase()
    if (seen.has(email)) {
      errors[row.id] = 'This email appears more than once in this batch.'
      errors[seen.get(email)!] = errors[row.id]
    }
    seen.set(email, row.id)
    if (row.result?.kind === 'created' || row.result?.kind === 'uncertain') continue
    const parsed = inviteSchema.safeParse(row)
    if (!parsed.success) { errors[row.id] = parsed.error.issues[0]?.message ?? 'Check this member’s details.'; continue }
    if (parsed.data.role === 'owner' && !canCreateOwner) errors[row.id] = 'Only an owner can create another owner.'
    try { normalizeWhatsAppPhone(parsed.data.whatsappPhone) }
    catch (error) { errors[row.id] = error instanceof Error ? error.message : 'Invalid phone number.' }
  }
  return errors
}

/** One authenticated action per row keeps credentials/progress available as each account finishes. */
export async function runInviteRows(rows: InviteRow[], create: (input: InviteInput) => Promise<InviteResult>,
  onResult: (id: string, result: RowResult) => void, onStart: (id: string) => void) {
  for (const row of pendingInviteRows(rows)) {
    onStart(row.id)
    try {
      const result = await create({ email: row.email, fullName: row.fullName, whatsappPhone: row.whatsappPhone, role: row.role, leadId: row.role === 'team_member' ? row.leadId : '', managerId: row.role === 'team_lead' ? row.managerId : '' })
      if (result.ok && result.tempPassword && result.email) {
        onResult(row.id, { kind: 'created', email: result.email, tempPassword: result.tempPassword, notice: result.notice, ...(result.emailStatus ? { emailStatus: result.emailStatus } : {}) })
      } else if (result.error) {
        onResult(row.id, { kind: 'error', error: result.error })
      } else throw new Error('Unconfirmed response')
    } catch {
      onResult(row.id, { kind: 'uncertain', error: 'Connection interrupted; this account may already exist. Check the Team list before adding it again. If it exists, use Reset password. Remaining rows have not been processed.' })
      break
    }
  }
}
