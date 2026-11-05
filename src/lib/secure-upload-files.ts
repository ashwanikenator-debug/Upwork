import { createHash } from 'node:crypto'
import type { UploadedFile } from './upwork/types'
import { ATTACHMENT_MAX_FILES, SECURE_FILE_BYTES, SECURE_TOTAL_BYTES } from './attachment-limits.ts'

export function secureUploadLink(value: unknown): string {
  if (typeof value !== 'string') throw Error('Upwork did not return a secure upload link.')
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !(url.hostname === 'upwork.com' || url.hostname.endsWith('.upwork.com'))) {
    throw Error('Upwork returned an unrecognized upload link. Nothing was sent.')
  }
  return url.href
}

export function secureUploadFiles(payload: unknown): UploadedFile[] {
  const rows = (payload as { files?: unknown[] })?.files
  if (!Array.isArray(rows) || rows.length === 0) throw Error('No files are ready yet. Finish uploading on Upwork, then check again.')
  if (rows.length > ATTACHMENT_MAX_FILES) throw Error('Use no more than five files per reply.')
  const files = rows.map(value => {
    const row = value as Record<string, unknown>
    const size = typeof row.size === 'number' ? row.size : Number(row.size)
    if (row.status !== 'done' || typeof row.file_uid !== 'string' || !row.file_uid ||
        typeof row.name !== 'string' || !row.name || !Number.isSafeInteger(size) || size <= 0 || size > SECURE_FILE_BYTES) {
      throw Error('Every file must finish uploading and be no larger than 50 MB. Remove unfinished or oversized files on Upwork, then check again.')
    }
    return { fileId: row.file_uid, fileName: row.name, size,
      contentType: typeof row.content_type === 'string' ? row.content_type : null,
      imageId: typeof row.image_id === 'string' ? row.image_id : null }
  })
  if (new Set(files.map(file => file.fileId)).size !== files.length) throw Error('Upwork returned duplicate files. Nothing was sent.')
  return files
}

export function uploadFingerprint(files: UploadedFile[]): string {
  return createHash('sha256').update(JSON.stringify([...files].sort((a,b) => a.fileId.localeCompare(b.fileId)))).digest('hex')
}

export function validateCombinedFiles(inline: { size: number | null }[], secure: UploadedFile[]) {
  if (inline.length + secure.length > ATTACHMENT_MAX_FILES ||
      [...inline, ...secure].reduce((total, file) => total + (file.size ?? SECURE_TOTAL_BYTES + 1), 0) > SECURE_TOTAL_BYTES) {
    throw Error('A reply can contain up to five files, 50 MB per file and 250 MB in total.')
  }
}
