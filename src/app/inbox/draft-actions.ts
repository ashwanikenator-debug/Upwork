'use server'

import { createHash, randomUUID } from 'node:crypto'

import { revalidatePath } from 'next/cache'

import { requireInboxCapability, requireInboxUser } from '@/lib/auth'
import { logActivity } from '@/lib/activity'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { validateDraftFiles, verifyStoredDraftFiles } from '@/lib/draft-attachments'
import type { PendingUpload, UploadedFile } from '@/lib/upwork/types'
import { countedWaitSeconds, waitLevel } from '@/lib/wait'
import { loadProfile, resolveReplyProfile } from '@/lib/upwork/profiles'
import { mcpTransport } from '@/lib/upwork/transport-mcp'
import { MESSAGE_MAX_LENGTH, UpworkPolicyError } from '@/lib/upwork/types'
import { canApproveTeamMemberReply } from '@/lib/approval'
import { prepareDraftReview } from '@/lib/draft-review'
import type { SecureUploadSelection } from '@/lib/attachment-limits'
import { reviewedSecureUpload, confirmSecureUpload, finishSecureUpload } from '@/lib/secure-uploads'

/**
 * Drafting a reply for someone else's Upwork profile to send.
 *
 * The author writes it; the profile owner approves; the message goes out from
 * the OWNER's account, under the owner's name. The client sees the person they
 * contracted with, and the owner is genuinely the sender — which is what keeps
 * this distinct from operating someone else's account.
 */

function friendly(err: unknown): string {
  if (err instanceof UpworkPolicyError) return err.message
  return err instanceof Error ? err.message : 'Something went wrong talking to Upwork'
}

export async function createDraft(input: {
  roomId: string
  ownerId: string
  body: string
  note?: string
  requestId?: string
  files?: PendingUpload[]
}) {
  const user = await requireInboxCapability('inbox:draft')

  if (user.role !== 'team_member') {
    return { error: 'Your role sends replies directly; approval drafts are only for team members.' }
  }

  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!body) return { error: 'Nothing to send' }
  if (body.length > MESSAGE_MAX_LENGTH) {
    return {
      error: `That is ${body.length.toLocaleString()} characters; Upwork's limit is ${MESSAGE_MAX_LENGTH.toLocaleString()}.`,
    }
  }

  const supabase = createAdminClient()
  const viewer = await createClient()
  const { data: canSee, error: accessError } = await viewer.rpc('can_see_target', { p_type: 'room', p_id: input.roomId })
  if (accessError || !canSee) return { error: 'You no longer have access to this conversation.' }
  const requestId = input.requestId ?? randomUUID()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) return { error: 'Invalid draft request. Refresh and try again.' }
  let files
  try { files = validateDraftFiles(input.files ?? []) }
  catch (err) { return { error: friendly(err) } }

  const { data: approver } = await supabase
    .from('app_users')
    .select('role, is_active')
    .eq('id', input.ownerId)
    .maybeSingle()

  if (!approver || !canApproveTeamMemberReply(approver.role) || !approver.is_active) {
    return {
      error: 'Choose an active team lead, manager, or owner to approve this reply.',
    }
  }

  // The approver must genuinely be able to send there, or the draft can never
  // be delivered and we would be queueing something into a dead end.
  // Resolved through the grant model — room_access was retired by migration 0011.
  const approverAccess = await resolveReplyProfile(input.ownerId, input.roomId, approver.role)

  if (!approverAccess?.canSend) {
    return {
      error:
        'That teammate cannot send in this conversation, so the draft could never be ' +
        'delivered. Pick someone listed as able to reply here.',
    }
  }

  const { error } = await supabase.rpc('store_draft_with_files', {
    p_id: requestId, p_actor: user.id, p_room: input.roomId, p_owner: input.ownerId,
    p_body: body, p_note: input.note?.trim() || null, p_files: files,
  })

  if (error) return { error: error.message }

  await logActivity({
    actorId: user.id,
    action: 'draft.created',
    targetType: 'room',
    targetId: input.roomId,
    payload: { ownerId: input.ownerId },
  })

  revalidatePath(`/inbox/${input.roomId}`)
  revalidatePath('/approvals')
  return { ok: true }
}

/**
 * Approve and send. Only the selected lead, manager, or owner can act on the
 * draft, and they must have permission to send in its conversation.
 */
export async function approveDraft(draftId: string, editedBody?: string, expectedBody?: string, secureSelection?: SecureUploadSelection) {
  const user = await requireInboxUser()
  const supabase = createAdminClient()

  const { data: draft } = await supabase
    .from('outbound_drafts')
    .select('*')
    .eq('id', draftId)
    .maybeSingle()

  if (!draft) return { error: 'That draft no longer exists' }
  const review = prepareDraftReview(user, draft, editedBody, expectedBody)
  if ('error' in review) return review
  let claimed = false
  let sendAttempted = false
  let delivered = false
  let secureClaimed = false

  try {
    // Sends through the profile THIS approver holds for the room — under central
    // profiles they have no personal Upwork connection of their own.
    const acting = await resolveReplyProfile(user.id, draft.room_id, user.role)
    if (!acting?.canSend) {
      return { error: 'You can no longer send in this conversation, so this draft cannot go out.' }
    }

    const profile = await loadProfile(acting.profileId, user.id)
    const secure = await reviewedSecureUpload({selection:secureSelection,actorId:user.id,roomId:draft.room_id,
      profileId:acting.profileId,draftId,profile,inline:draft.attachments??[]})
    const waited = await measureReplyWait(draft.room_id)

    // Claim this exact pending version before any external send. The original
    // body stays immutable; the reviewed text is stored in the audit entry.
    const { data: claim, error: claimError } = await supabase.from('outbound_drafts')
      .update({ decided_by: user.id, decided_at: new Date().toISOString(), error: null })
      .eq('id', draftId).eq('status', 'pending').eq('updated_at', draft.updated_at)
      .is('decided_at', null).select('id').maybeSingle()
    if (claimError) return { error: 'Could not reserve this draft. Nothing was sent; please try again.' }
    if (!claim) return { error: 'This draft changed or is already being processed. Refresh before trying again.' }
    claimed = true

    const { error: auditError } = await supabase.from('activity_log').insert({
      actor_id: user.id, action: 'draft.reviewed', target_type: 'room', target_id: draft.room_id,
      payload: { draftId, writtenBy: draft.author_id, reviewedBy: user.id, edited: review.edited,
        originalBody: draft.body, reviewedBody: review.body, attachments: draft.attachments ?? [],
        ...(secure ? {approverAddedAttachments:secure.files.map(file=>({name:file.fileName,size:file.size}))} : {}) }, succeeded: true,
    })
    if (auditError) throw new Error('Could not save the review history. Nothing was sent; please try again.')

    let uploaded: UploadedFile[] = []
    if (draft.attachments?.length) {
      const { data: rows, error: filesError } = await supabase.from('outbound_draft_files').select('*').eq('draft_id', draftId)
      if (filesError || !rows) throw new Error('Could not load draft attachments. Nothing was sent; please try again.')
      const files = verifyStoredDraftFiles(draft.attachments, rows)
      uploaded = await mcpTransport.uploadAttachments(profile, draft.room_id, files)
      if (uploaded.length !== files.length) throw new Error('Some attachments did not upload. Nothing was sent; please try again.')
    }
    if (secure) {
      await confirmSecureUpload(profile,secure)
      secureClaimed = true
      uploaded.push(...secure.files)
    }
    sendAttempted = true
    await mcpTransport.sendMessage(profile, draft.room_id, review.body, uploaded)
    delivered = true
    if (secure) await finishSecureUpload(secure.session.id,true)

    const { data: saved, error: saveError } = await supabase
      .from('outbound_drafts')
      .update({
        status: 'approved',
        decided_by: user.id,
        decided_at: new Date().toISOString(),
        sent_at: new Date().toISOString(),
        error: null,
      })
      .eq('id', draftId).eq('status', 'pending').eq('decided_by', user.id).select('id').maybeSingle()
    if (saveError || !saved) throw new Error('The client message was sent, but its approval status could not be saved. Do not send it again; contact an owner to reconcile this draft.')

    // Attribution records BOTH people: the client sees the owner, but internally
    // the trail must show who actually wrote it.
    await supabase.from('sent_messages').upsert(
      {
        room_id: draft.room_id,
        author_id: draft.author_id,
        body_sha: createHash('sha256').update(review.body).digest('hex'),
      },
      { onConflict: 'room_id,body_sha' },
    )

    await logActivity({
      actorId: user.id,
      action: 'inbox.replied',
      targetType: 'room',
      targetId: draft.room_id,
      payload: {
        draftId,
        // Both people matter: one wrote it, the other's profile sent it.
        writtenBy: draft.author_id,
        sentBy: user.id,
        viaApproval: true,
        editedBy: review.edited ? user.id : null,
        finalBody: review.body,
        // Same measurement as a direct send, so approved replies are not
        // silently missing from reply-time figures.
        ...waited,
      },
      succeeded: true,
    })

    revalidatePath(`/inbox/${draft.room_id}`)
    revalidatePath('/approvals')
    return { ok: true }
  } catch (err) {
    if (secureClaimed && secureSelection && !delivered) await finishSecureUpload(secureSelection.sessionId,false)
    // Policy refusals are explicitly local: no request reached Upwork.
    if (!delivered && err instanceof UpworkPolicyError) sendAttempted = false
    const message = sendAttempted && !delivered
      ? `Delivery could not be confirmed. Do not retry this draft until an owner checks the client conversation. ${friendly(err)}`
      : friendly(err)

    if (claimed) await supabase.from('outbound_drafts').update({ error: message,
      ...(!sendAttempted ? { decided_at: null, decided_by: null } : {}),
    }).eq('id', draftId).eq('status', 'pending').eq('decided_by', user.id)
    await logActivity({
      actorId: user.id,
      action: 'draft.send_failed',
      targetType: 'room',
      targetId: draft.room_id,
      payload: { draftId, deliveryUncertain: sendAttempted && !delivered, delivered },
      succeeded: false,
      error: message,
    })

    revalidatePath('/approvals')
    revalidatePath(`/inbox/${draft.room_id}`)
    // Unknown delivery remains claimed: blindly retrying could send twice.
    return { error: message, locked: sendAttempted }
  }
}

export async function declineDraft(draftId: string, reason?: string) {
  const user = await requireInboxUser()
  const supabase = createAdminClient()

  const { data: draft } = await supabase
    .from('outbound_drafts')
    .select('id, owner_id, author_id, room_id, status')
    .eq('id', draftId)
    .maybeSingle()

  if (!draft) return { error: 'That draft no longer exists' }
  if (draft.owner_id !== user.id) return { error: 'Only the addressed teammate can decline it' }
  if (draft.status !== 'pending') return { error: `That draft was already ${draft.status}` }

  const { data: author } = await supabase
    .from('app_users')
    .select('role')
    .eq('id', draft.author_id)
    .maybeSingle()
  if (author?.role === 'team_member' && !canApproveTeamMemberReply(user.role)) {
    return { error: 'Only a team lead, manager, or owner can decline a team member’s reply.' }
  }

  const { data: declined, error: declineError } = await supabase
    .from('outbound_drafts')
    .update({
      status: 'declined',
      decline_reason: reason?.trim() || null,
      decided_by: user.id,
      decided_at: new Date().toISOString(),
    })
    .eq('id', draftId).eq('status', 'pending').is('decided_at', null).select('id').maybeSingle()
  if (declineError || !declined) return { error: 'This draft changed or is being sent. Refresh before declining it.' }

  await logActivity({
    actorId: user.id,
    action: 'draft.declined',
    targetType: 'room',
    targetId: draft.room_id,
    payload: { draftId, reason },
  })

  revalidatePath(`/inbox/${draft.room_id}`)
  revalidatePath('/approvals')
  return { ok: true }
}

export async function withdrawDraft(draftId: string) {
  const user = await requireInboxUser()
  const supabase = createAdminClient()

  const { data: draft } = await supabase
    .from('outbound_drafts')
    .select('id, author_id, room_id, status')
    .eq('id', draftId)
    .maybeSingle()

  if (!draft) return { error: 'That draft no longer exists' }
  if (draft.author_id !== user.id) return { error: 'Only the author can withdraw a draft' }
  if (draft.status !== 'pending') return { error: `That draft was already ${draft.status}` }

  const { data: withdrawn, error: withdrawError } = await supabase.from('outbound_drafts').update({ status: 'withdrawn' })
    .eq('id', draftId).eq('status', 'pending').is('decided_at', null).select('id').maybeSingle()
  if (withdrawError || !withdrawn) return { error: 'This draft changed or is being sent. Refresh before withdrawing it.' }

  await logActivity({
    actorId: user.id,
    action: 'draft.withdrawn',
    targetType: 'room',
    targetId: draft.room_id,
    payload: { draftId },
  })

  revalidatePath(`/inbox/${draft.room_id}`)
  revalidatePath('/approvals')
  return { ok: true }
}


/** See measureWait() in ./actions — same reasoning, shared shape. */
async function measureReplyWait(
  roomId: string,
): Promise<{ waitedSeconds?: number; waitLevel?: string }> {
  try {
    const { data } = await createAdminClient()
      .from('room_reply_state')
      .select('awaiting_since')
      .eq('room_id', roomId)
      .maybeSingle()

    if (!data?.awaiting_since) return {}

    const seconds = countedWaitSeconds(data.awaiting_since)
    return { waitedSeconds: seconds, waitLevel: waitLevel(seconds) }
  } catch {
    return {}
  }
}
