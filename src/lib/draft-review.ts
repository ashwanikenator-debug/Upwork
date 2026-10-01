import type { AppRole } from './database.types'
import { canApproveTeamMemberReply } from './approval.ts'
import { MESSAGE_MAX_LENGTH } from './upwork/message-limits.ts'

export function prepareDraftReview(
  user: { id: string; role: AppRole },
  draft: { owner_id: string; status: string; body: string; decided_at: string | null },
  editedBody?: unknown,
  expectedBody?: unknown,
): { body: string; edited: boolean } | { error: string } {
  if (draft.owner_id !== user.id || !canApproveTeamMemberReply(user.role)) {
    return { error: 'Only the selected team lead, manager, or owner can review this draft.' }
  }
  if (draft.status !== 'pending') return { error: `That draft was already ${draft.status}` }
  if (draft.decided_at) return { error: 'This draft is already being sent or needs delivery verification. Check the conversation before taking further action.' }
  if (expectedBody !== undefined && expectedBody !== draft.body) return { error: 'This draft changed. Refresh and review the latest version before sending.' }
  if (editedBody !== undefined && typeof editedBody !== 'string') return { error: 'Enter a valid message.' }
  const body = (typeof editedBody === 'string' ? editedBody : draft.body).trim()
  if (!body) return { error: 'Write a message before approving.' }
  if (body.length > MESSAGE_MAX_LENGTH) return { error: `Message exceeds the ${MESSAGE_MAX_LENGTH.toLocaleString()} character limit.` }
  return { body, edited: body !== draft.body.trim() }
}
