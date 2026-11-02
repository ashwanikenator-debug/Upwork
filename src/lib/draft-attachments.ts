import { createHash, randomUUID } from 'node:crypto'
import type { PendingUpload } from './upwork/types'

export const DRAFT_MAX_TOTAL_BYTES = 10 * 1024 * 1024
export type DraftAttachment = { id: string; name: string; type: string; size: number; sha256: string }
export type StoredDraftFile = DraftAttachment & { base64: string }

/** Validate actual bytes, not browser-supplied size or MIME claims. */
export function validateDraftFiles(input: unknown): StoredDraftFile[] {
  if (!Array.isArray(input) || input.length > 5) throw Error('Attach up to 5 files.')
  let total = 0
  return input.map((value: PendingUpload) => {
    if (!value || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 200 || /[\x00-\x1f\x7f/\\]/.test(value.name)) throw Error('Choose a file with a valid filename.')
    if (typeof value.type !== 'string' || value.type.length > 120 || !/^[\w.+-]+\/[\w.+-]+$/.test(value.type)) throw Error('Invalid file type.')
    if (!Number.isInteger(value.size) || value.size <= 0 || value.size > 7 * 1024 * 1024) throw Error('Each file must be non-empty and no larger than 7 MB.')
    if (typeof value.base64 !== 'string' || value.base64.length > Math.ceil(7 * 1024 * 1024 / 3) * 4 || /[^A-Za-z0-9+/=]/.test(value.base64)) throw Error('The file could not be read. Please select it again.')
    const bytes = Buffer.from(value.base64, 'base64')
    if (bytes.length !== value.size || bytes.toString('base64') !== value.base64) throw Error('File size does not match its contents. Please select it again.')
    total += bytes.length
    if (total > DRAFT_MAX_TOTAL_BYTES) throw Error('Attachments together must be no larger than 10 MB per draft.')
    return { id: randomUUID(), name: value.name.trim(), type: value.type, size: bytes.length, base64: value.base64, sha256: createHash('sha256').update(bytes).digest('hex') }
  })
}

export function verifyStoredDraftFiles(manifest: DraftAttachment[], rows: StoredDraftFile[]): PendingUpload[] {
  if (manifest.length !== rows.length) throw Error('Draft attachments are incomplete. Nothing was sent.')
  validateDraftFiles(rows)
  return manifest.map((file) => {
    const row = rows.find(r => r.id === file.id)
    if (!row || row.name !== file.name || row.type !== file.type || row.size !== file.size || row.sha256 !== file.sha256) throw Error('Draft attachments changed. Refresh and review again.')
    const verified = validateDraftFiles([row])[0]
    if (verified.sha256 !== file.sha256) throw Error('Draft file could not be verified. Nothing was sent.')
    return { name: row.name, type: row.type, size: row.size, base64: row.base64 }
  })
}
