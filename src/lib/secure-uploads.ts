import 'server-only'
import { createAdminClient } from './supabase/admin'
import { callTool } from './upwork/mcp-client'
import type { ConnectedUser, UploadedFile } from './upwork/types'
import type { SecureUploadSelection } from './attachment-limits'
import { secureUploadFiles, uploadFingerprint, validateCombinedFiles } from './secure-upload-files'

export type SecureUploadSession = {
  id: string; actor_id: string; room_id: string; profile_id: string; draft_id: string | null
  task_id: string | null; upload_url: string | null; expires_at: string
  status: 'creating' | 'open' | 'claimed' | 'sent' | 'uncertain' | 'failed'
  created_at: string
}

export async function reviewedSecureUpload(input: {
  selection?: SecureUploadSelection; actorId: string; roomId: string; profileId: string
  draftId?: string; profile: ConnectedUser; inline: {size:number|null}[]
}) {
  if (!input.selection) return null
  const {data:session,error} = await createAdminClient().from('outbound_upload_sessions').select('*')
    .eq('id',input.selection.sessionId).eq('actor_id',input.actorId).eq('room_id',input.roomId).eq('profile_id',input.profileId).maybeSingle()
  if (error || !session || session.draft_id !== (input.draftId ?? null) || session.status !== 'open' ||
      !session.task_id || Date.parse(session.expires_at) <= Date.now()) {
    throw Error('This upload session is unavailable, expired or already used. Check the conversation before starting another.')
  }
  const payload = await callTool(input.profile,'get_upload_status','get',{task_id:session.task_id},{priority:'interactive'})
  const files = secureUploadFiles(payload)
  validateCombinedFiles(input.inline,files)
  if (uploadFingerprint(files) !== input.selection.fingerprint) throw Error('Uploaded files changed. Check and review the file list again before sending.')
  return { session, files }
}

// A database compare-and-set prevents double clicks, concurrent approvals and
// lost action responses from reusing a confirmed upload in another message.
export async function confirmSecureUpload(profile: ConnectedUser, upload: {session:SecureUploadSession;files:UploadedFile[]}) {
  const db = createAdminClient()
  const {data:claimed,error} = await db.from('outbound_upload_sessions').update({status:'claimed'})
    .eq('id',upload.session.id).eq('actor_id',upload.session.actor_id).eq('status','open').select('id').maybeSingle()
  if (error || !claimed) throw Error('This upload is already being sent or needs verification. Do not send it again.')
  try {
    await callTool(profile,'confirm_attachment_upload','confirm',{
      task_id:upload.session.task_id,context:'messages',room_id:upload.session.room_id,file_ids:upload.files.map(file => file.fileId),
    },{priority:'interactive'})
  } catch (error) {
    await db.from('outbound_upload_sessions').update({status:'uncertain'}).eq('id',upload.session.id).eq('status','claimed')
    throw error
  }
}

export async function finishSecureUpload(sessionId: string, delivered: boolean) {
  await createAdminClient().from('outbound_upload_sessions').update({status:delivered?'sent':'uncertain'})
    .eq('id',sessionId).eq('status','claimed')
}
