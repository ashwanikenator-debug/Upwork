'use server'

import { requireInboxUser } from '@/lib/auth'
import { can } from '@/lib/permissions'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { loadProfile, resolveReplyProfile } from '@/lib/upwork/profiles'
import { callTool } from '@/lib/upwork/mcp-client'
import { prepareDraftReview } from '@/lib/draft-review'
import { canUseRoomSendingGrant } from '@/lib/approval'
import { secureUploadFiles, secureUploadLink, uploadFingerprint } from '@/lib/secure-upload-files'

async function uploadAccess(roomId: string, draftId?: string) {
  const user = await requireInboxUser()
  const viewer = await createClient()
  const {data:context,error:contextError} = await viewer.rpc('chat_assignment_context',{p_room:roomId})
  if (contextError || !context || context.secondaryOnly) throw Error('Conversation sending access could not be verified, or this is view-only secondary access.')
  if (draftId) {
    const {data:draft,error} = await createAdminClient().from('outbound_drafts').select('*').eq('id',draftId).maybeSingle()
    if (error || !draft || draft.room_id !== roomId) throw Error('This draft is unavailable.')
    const review = prepareDraftReview(user,draft)
    if ('error' in review) throw Error(review.error)
  }
  const acting = await resolveReplyProfile(user.id,roomId,user.role)
  if (!acting || !canUseRoomSendingGrant(user.role,can(user,'inbox:send'),acting.canSend)) throw Error('You cannot send in this conversation. Submit your draft to its approver.')
  return {user,acting}
}

/** Creates an upload session only after the sender presses the explicit button. */
export async function beginSecureUpload(roomId: string, requestId: string, draftId?: string) {
  try {
    const {user,acting} = await uploadAccess(roomId,draftId)
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw Error('Refresh and try again.')
    const db = createAdminClient()
    await db.from('outbound_upload_sessions').update({status:'failed'}).eq('actor_id',user.id).eq('room_id',roomId)
      .in('status',['creating','open']).lt('expires_at',new Date().toISOString())
    let query = db.from('outbound_upload_sessions').select('*').eq('actor_id',user.id).eq('room_id',roomId)
      .eq('profile_id',acting.profileId).in('status',['creating','open'])
    query = draftId ? query.eq('draft_id',draftId) : query.is('draft_id',null)
    const {data:existing,error:readError} = await query.maybeSingle()
    if (readError) throw Error('Could not check the upload session. Nothing was sent.')
    if (existing) {
      if (existing.status !== 'open' || !existing.upload_url) throw Error('The upload session is opening. Wait a moment, then try again.')
      return {sessionId:existing.id,url:secureUploadLink(existing.upload_url),expiresAt:existing.expires_at}
    }
    const {data:inserted,error} = await db.from('outbound_upload_sessions').insert({
      id:requestId,actor_id:user.id,room_id:roomId,profile_id:acting.profileId,draft_id:draftId??null,
      status:'creating',expires_at:new Date(Date.now()+30*60_000).toISOString(),
    }).select('id').maybeSingle()
    if (error || !inserted) throw Error('An upload session is already opening, or this request was used. Refresh before trying again.')
    try {
      const profile = await loadProfile(acting.profileId,user.id)
      const started = await callTool(profile,'start_attachment_upload','upload',{
        context:'messages',room_id:roomId,reason:'Files for a CRM reply; sending still requires the sender’s confirmation.',
      },{priority:'interactive'})
      const result = (typeof started === 'string' ? JSON.parse(started) : started) as Record<string,unknown>
      const url = secureUploadLink(result.fallback_url)
      if (typeof result.task_id !== 'string' || !result.task_id || typeof result.expires_at !== 'string') throw Error('Upwork did not return a complete upload session.')
      const expires = Math.min(Date.parse(result.expires_at),Date.now()+30*60_000)
      if (!Number.isFinite(expires) || expires <= Date.now()) throw Error('Upwork returned an expired upload session. Start a new one.')
      const expiresAt = new Date(expires).toISOString()
      const {error:saveError} = await db.from('outbound_upload_sessions').update({status:'open',
        task_id:result.task_id,upload_url:url,expires_at:expiresAt,
      }).eq('id',requestId).eq('actor_id',user.id).eq('status','creating')
      if (saveError) throw Error('Could not save this upload session. Nothing was sent.')
      return {sessionId:requestId,url,expiresAt}
    } catch (error) {
      await db.from('outbound_upload_sessions').update({status:'failed'}).eq('id',requestId).eq('status','creating')
      throw error
    }
  } catch (error) { return {error:error instanceof Error?error.message:'Could not open the upload session.'} }
}

/** Reads only; never confirms an upload or sends a message. */
export async function checkSecureUpload(roomId: string, sessionId: string, draftId?: string) {
  try {
    const {user,acting} = await uploadAccess(roomId,draftId)
    const {data:session,error} = await createAdminClient().from('outbound_upload_sessions').select('*')
      .eq('id',sessionId).eq('actor_id',user.id).eq('room_id',roomId).eq('profile_id',acting.profileId).maybeSingle()
    if (error || !session || session.draft_id !== (draftId??null) || session.status !== 'open' ||
        !session.task_id || Date.parse(session.expires_at) <= Date.now()) throw Error('This upload expired or is no longer available. Start a new upload session.')
    const profile = await loadProfile(acting.profileId,user.id)
    const payload = await callTool(profile,'get_upload_status','get',{task_id:session.task_id},{priority:'interactive'})
    const files = secureUploadFiles(payload)
    return {files:files.map(file=>({name:file.fileName,size:file.size!})),selection:{sessionId,fingerprint:uploadFingerprint(files)}}
  } catch (error) { return {error:error instanceof Error?error.message:'Could not check uploaded files.'} }
}
