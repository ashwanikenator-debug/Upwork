import { getCurrentUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { verifyStoredDraftFiles } from '@/lib/draft-attachments'

export async function GET(_request: Request, { params }: { params: Promise<{ draftId: string; fileId: string }> }) {
  const user = await getCurrentUser()
  if (!user?.is_active) return new Response('Sign in to review this attachment.', { status: 401 })
  const { draftId, fileId } = await params
  const viewer = await createClient()
  // Draft RLS plus current conversation access. Old assignments do not retain access.
  const { data: draft } = await viewer.from('outbound_drafts').select('*').eq('id', draftId).maybeSingle()
  if (!draft) return new Response('Attachment unavailable.', { status: 404 })
  const { data: allowed, error } = await viewer.rpc('can_see_target', { p_type: 'room', p_id: draft.room_id })
  const file = draft.attachments?.find(f => f.id === fileId)
  if (error || !allowed || !file) return new Response('Attachment unavailable.', { status: 404 })
  const { data: row, error: fileError } = await createAdminClient().from('outbound_draft_files').select('*').eq('draft_id', draftId).eq('id', fileId).maybeSingle()
  if (fileError || !row) return new Response('Attachment unavailable. Please retry.', { status: 503 })
  try {
    const [verified] = verifyStoredDraftFiles([file], [row])
    return new Response(Buffer.from(verified.base64, 'base64'), { headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(verified.name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}`,
      'Content-Length': String(verified.size),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    } })
  } catch { return new Response('Attachment could not be verified.', { status: 409 }) }
}
