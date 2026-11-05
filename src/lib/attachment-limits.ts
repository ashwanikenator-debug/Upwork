// CRM inline uploads use Upwork's 7 MB MCP App path. The secure upload page
// supports larger files; our own limit remains 50 MB each and five per reply.
export const ATTACHMENT_MAX_FILES = 5
export const INLINE_FILE_BYTES = 7 * 1024 * 1024
export const INLINE_TOTAL_BYTES = ATTACHMENT_MAX_FILES * INLINE_FILE_BYTES
export const SECURE_FILE_BYTES = 50 * 1024 * 1024
export const SECURE_TOTAL_BYTES = ATTACHMENT_MAX_FILES * SECURE_FILE_BYTES

export type SecureUploadSelection = { sessionId: string; fingerprint: string }
