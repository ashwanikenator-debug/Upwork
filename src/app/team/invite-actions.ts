'use server'

import { randomBytes } from 'node:crypto'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { requireCapability, requireUser, can } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { logActivity } from '@/lib/activity'
import type { AppRole } from '@/lib/database.types'
import { normalizeWhatsAppPhone } from '@/lib/phone'

import { inviteSchema } from '@/lib/member-invites'
import { sendAccountWelcome } from '@/lib/account-email-server'

/**
 * Creates a portal account. Self-hosted GoTrue runs with signup disabled, so
 * this admin path is the only way in — which is what we want for an internal
 * tool: no open registration surface on a public hostname.
 *
 * Sends individual credentials after provisioning when welcome email is enabled.
 * Returns credentials to the authorized creator as a manual delivery fallback.
 */
export async function inviteMember(input: { email: string; fullName: string; role: AppRole; whatsappPhone?: string; leadId?: string; managerId?: string }) {
  const actor = await requireCapability('team:manage')

  const parsed = inviteSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid input' }
  }
  const { email, fullName, role } = parsed.data
  let phone: string | null
  try { phone = normalizeWhatsAppPhone(parsed.data.whatsappPhone) }
  catch (error) { return { error: error instanceof Error ? error.message : 'Invalid phone number' } }

  // Only an owner may mint another owner.
  if (role === 'owner' && actor.role !== 'owner') {
    return { error: 'Only an owner can create another owner' }
  }

  // 18 random bytes → 24 base64url chars. No mandatory password reset.
  const tempPassword = randomBytes(18).toString('base64url')

  const supabase = createAdminClient()

  const leadId = role === 'team_member' ? parsed.data.leadId : null
  const managerId = role === 'team_lead' ? parsed.data.managerId : null
  if (managerId) {
    const { data: manager, error: managerError } = await supabase.from('app_users').select('role, is_active').eq('id', managerId).maybeSingle()
    if (managerError || manager?.role !== 'manager' || !manager.is_active) return { error: 'Select an active manager. Refresh the page if the list has changed.' }
  }
  if (leadId) {
    const { data: lead, error: leadError } = await supabase.from('app_users').select('role, is_active').eq('id', leadId).maybeSingle()
    if (leadError || lead?.role !== 'team_lead' || !lead.is_active) return { error: 'Select an active team lead. Refresh the page if the list has changed.' }
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password: tempPassword,
    email_confirm: true, // admin-created accounts do not require a signup confirmation
    user_metadata: { full_name: fullName },
  })

  if (error || !data.user) {
    return { error: error?.message ?? 'Could not create the account' }
  }

  // The on_auth_user_created trigger has already inserted the app_users row as
  // a bidder (or owner, if this is the very first account). Apply the intended
  // role, and the name in case the trigger ran before metadata was readable.
  const { error: roleError } = await supabase.rpc('provision_member', {
    p_user_id: data.user.id, p_full_name: fullName, p_role: role,
    p_whatsapp_phone: phone, p_actor_id: actor.id,
    p_lead_id: leadId || null,
    p_manager_id: managerId || null,
  })

  const emailStatus = await sendAccountWelcome({ email, fullName, password: tempPassword }, !roleError)
  await logActivity({
    actorId: actor.id,
    action: 'team.member_invited',
    targetType: 'user',
    targetId: data.user.id,
    payload: { email, role, leadId, managerId, welcome_email_status: emailStatus },
    succeeded: !roleError,
    error: roleError?.message,
  })

  revalidatePath('/team')
  revalidatePath('/workload')
  // The account already exists: mail failure must not cause another creation attempt.
  return { ok: true, tempPassword, email, emailStatus, notice: roleError ? 'Account created, but role, phone and reporting setup failed. Review these details in Team before sharing login details or granting access.' : undefined }
}

export async function changeTeamLeadManager(userId: string, managerId: string) {
  const actor = await requireCapability('team:manage')
  if (!z.string().uuid().safeParse(userId).success || !z.string().uuid().safeParse(managerId).success) return { error: 'Choose a team lead and manager.' }
  const { error } = await createAdminClient().rpc('set_team_lead_manager', { p_user_id: userId, p_manager_id: managerId, p_actor_id: actor.id })
  if (error) return { error: error.message }
  revalidatePath('/team')
  revalidatePath('/workload')
  revalidatePath('/activity')
  return { ok: true }
}

export async function changeMemberLead(userId: string, leadId: string) {
  const actor = await requireCapability('team:manage')
  if (!z.string().uuid().safeParse(userId).success || !z.string().uuid().safeParse(leadId).success) return { error: 'Choose a member and team lead.' }
  const { error } = await createAdminClient().rpc('set_member_lead', { p_user_id: userId, p_lead_id: leadId, p_actor_id: actor.id })
  if (error) return { error: error.message }
  revalidatePath('/team')
  revalidatePath('/workload')
  revalidatePath('/activity')
  return { ok: true }
}

/**
 * Deactivates a member: blocks sign-in, ends their sessions, and strips every
 * grant and assignment. Reversible — the account and its history remain.
 */
export async function deactivateMember(userId: string) {
  const actor = await requireCapability('team:manage')
  if (userId === actor.id) return { error: 'You cannot deactivate yourself' }

  const supabase = createAdminClient()

  const guard = await guardLastOwner(userId)
  if (guard) return guard

  const { error } = await supabase.from('app_users').update({ is_active: false }).eq('id', userId)
  if (error) return { error: error.message }

  // Revoking is a single transaction in the database — half-removed access
  // would be worse than none.
  await supabase.rpc('revoke_member_access', { p_user_id: userId })
  await supabase.auth.admin.signOut(userId, 'global').catch(() => undefined)

  await logActivity({
    actorId: actor.id,
    action: 'team.member_deactivated',
    targetType: 'user',
    targetId: userId,
    succeeded: true,
  })

  revalidatePath('/team')
  revalidatePath('/profiles')
  return { ok: true }
}

export async function reactivateMember(userId: string) {
  const actor = await requireCapability('team:manage')

  const { error } = await createAdminClient()
    .from('app_users')
    .update({ is_active: true })
    .eq('id', userId)

  if (error) return { error: error.message }

  await logActivity({
    actorId: actor.id,
    action: 'team.member_reactivated',
    targetType: 'user',
    targetId: userId,
  })

  revalidatePath('/team')
  return {
    ok: true,
    notice: 'Reactivated. Their previous profile and chat access was removed — grant it again.',
  }
}

/** Update private contact details. Email remains the sign-in identity. */
export async function updateMember(userId: string, fullName: string, whatsappPhone: string) {
  const actor = await requireCapability('team:manage')

  const name = fullName.trim()
  if (!name) return { error: 'Name cannot be empty' }
  if (name.length > 120) return { error: 'That name is too long' }
  if (!z.string().uuid().safeParse(userId).success) return { error: 'Invalid member.' }
  let phone: string | null
  try { phone = normalizeWhatsAppPhone(whatsappPhone) }
  catch (error) { return { error: error instanceof Error ? error.message : 'Invalid phone number' } }

  const supabase = createAdminClient()

  const { error } = await supabase.rpc('save_member_details', {
    p_user_id: userId, p_full_name: name, p_whatsapp_phone: phone, p_actor_id: actor.id,
  })
  if (error) return { error: error.message }

  // Keep the auth record in step so it survives a re-provision.
  await supabase.auth.admin
    .updateUserById(userId, { user_metadata: { full_name: name } })
    .catch(() => undefined)

  revalidatePath('/team')
  revalidatePath('/workload')
  return { ok: true }
}

/** Phone-only editing: staff manage the roster; team leads can edit only themselves. */
export async function updateMemberPhone(userId: string, whatsappPhone: string) {
  const actor = await requireUser()
  if (!can(actor, 'team:manage') && !(actor.role === 'team_lead' && actor.id === userId)) {
    return { error: 'You can only update your own number.' }
  }
  if (!z.string().uuid().safeParse(userId).success) return { error: 'Invalid member.' }
  let phone: string | null
  try { phone = normalizeWhatsAppPhone(whatsappPhone) }
  catch (error) { return { error: error instanceof Error ? error.message : 'Invalid phone number' } }
  const { error } = await createAdminClient().rpc('save_member_details', {
    p_user_id: userId, p_full_name: null, p_whatsapp_phone: phone, p_actor_id: actor.id,
  })
  if (error) return { error: error.message }
  revalidatePath('/team')
  return { ok: true }
}

/** Issue a new one-time password. Nothing is emailed — hand it over directly. */
export async function resetMemberPassword(userId: string) {
  const actor = await requireCapability('team:manage')

  const tempPassword = randomBytes(18).toString('base64url')
  const supabase = createAdminClient()

  const { error } = await supabase.auth.admin.updateUserById(userId, { password: tempPassword })
  if (error) return { error: error.message }

  // Existing sessions must not outlive a password they no longer know.
  await supabase.auth.admin.signOut(userId, 'global').catch(() => undefined)

  await logActivity({
    actorId: actor.id,
    action: 'team.password_reset',
    targetType: 'user',
    targetId: userId,
  })

  return { ok: true, tempPassword }
}

/**
 * Permanently delete a member. Owner-only, and irreversible: the auth record,
 * the portal row, and everything cascading from it go.
 */
export async function deleteMember(userId: string) {
  const actor = await requireCapability('roles:manage')
  if (userId === actor.id) return { error: 'You cannot delete your own account' }

  const guard = await guardLastOwner(userId)
  if (guard) return guard

  const supabase = createAdminClient()

  await supabase.rpc('revoke_member_access', { p_user_id: userId })

  // Deleting the auth user cascades to app_users, which cascades onward.
  const { error } = await supabase.auth.admin.deleteUser(userId)
  if (error) return { error: error.message }

  await logActivity({
    actorId: actor.id,
    action: 'team.member_deleted',
    targetType: 'user',
    targetId: userId,
  })

  revalidatePath('/team')
  revalidatePath('/profiles')
  return { ok: true }
}

/** An agency with no active owner cannot be administered by anyone. */
async function guardLastOwner(userId: string): Promise<{ error: string } | null> {
  const supabase = createAdminClient()

  const { data: target } = await supabase
    .from('app_users')
    .select('role')
    .eq('id', userId)
    .maybeSingle()

  if (target?.role !== 'owner') return null

  const { count } = await supabase
    .from('app_users')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'owner')
    .eq('is_active', true)

  return (count ?? 0) <= 1
    ? { error: 'That is the last active owner — promote someone else first' }
    : null
}
