'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'

import { requireCapability, requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import {connectionAttemptMatches,type ProfileWorkspace} from '@/lib/profile-connect-scope'
import { canReceiveProfileGrant } from '@/lib/permissions'
import { logActivity } from '@/lib/activity'
import { createAdminClient } from '@/lib/supabase/admin'
import { open, safeEqual, seal, randomToken } from '@/lib/crypto'
import { buildAuthorizeUrl, createPkcePair, exchangeCode } from '@/lib/upwork/oauth'
import { saveProfile, saveBiddingProfile, disconnectProfile } from '@/lib/upwork/profiles'
import { callTool } from '@/lib/upwork/mcp-client'

/**
 * Connecting the agency's Upwork profiles into the portal.
 *
 * Each profile is authorized by whoever holds that Upwork account — OAuth has
 * no other way in — but the resulting connection belongs to the PORTAL, so the
 * owner can grant it onward to whoever handles that work.
 */

const PROFILE_OAUTH_COOKIE = 'upwork_profile_oauth'

type SealedCookie = { ciphertext: string; iv: string; tag: string }
type ProfileContext = 'agency' | 'freelancer'
type FlowState = {
  state: string
  verifier: string
  startedBy: string
  label: string
  context: ProfileContext
  workspace?: ProfileWorkspace
}

async function requireProfileConnector(workspace:ProfileWorkspace) {
  if(workspace==='clients')return requireCapability('team:manage')
  if(workspace!=='bidding')throw new Error('Unknown connection workspace')
  const user=await requireUser({allowBidding:true})
  const db=await createClient()
  const {data,error}=await db.rpc('can_connect_bidding_profile',{})
  if(error || !data)throw new Error('Only portal owners and bidding managers can connect bidding profiles.')
  return user
}

export async function beginProfileConnect(label: string, context: ProfileContext = 'agency', workspace:ProfileWorkspace='clients') {
  const user = await requireProfileConnector(workspace)

  const trimmed = label.trim()
  if (!trimmed || trimmed.length>120) return { error: 'Give the profile a name of up to 120 characters.' }
  if(context!=='agency' && context!=='freelancer')return {error:'Choose freelancer or agency.'}

  const state = randomToken(16)
  const { verifier, challenge } = createPkcePair()

  const sealed = seal(
    JSON.stringify({
      state,
      verifier,
      startedBy: user.id,
      label: trimmed,
      context,
      workspace,
    } satisfies FlowState),
  )
  const cookieStore = await cookies()

  cookieStore.set(workspace==='bidding'?`${PROFILE_OAUTH_COOKIE}_bidding`:PROFILE_OAUTH_COOKIE, JSON.stringify(sealed), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 1800,
  })

  try {
    return { authorizeUrl: await buildAuthorizeUrl({ state, challenge }) }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not build the consent URL' }
  }
}

export async function completeProfileConnect(pasted: string, workspace:ProfileWorkspace='clients') {
  const user = await requireProfileConnector(workspace)
  const cookieStore = await cookies()
  const cookieName=workspace==='bidding'?`${PROFILE_OAUTH_COOKIE}_bidding`:PROFILE_OAUTH_COOKIE

  const raw = cookieStore.get(cookieName)?.value
  if (!raw) return { error: 'That attempt expired. Start again.' }

  let stored: FlowState
  try {
    stored = JSON.parse(open(JSON.parse(raw) as SealedCookie)) as FlowState
  } catch {
    return { error: 'The attempt could not be verified. Start again.' }
  }
  if(!connectionAttemptMatches(stored,user.id,workspace))return {error:'Start the connection again from your own account in this workspace.'}

  const { code, state, error: upworkError } = parsePasted(pasted)
  if (upworkError) return { error: `Upwork refused the authorization: ${upworkError}` }
  if (!code) {
    return {
      error:
        'No authorization code found. Paste the whole address bar from the page you landed on.',
    }
  }
  if (state && !safeEqual(stored.state, state)) {
    return { error: 'State mismatch — refusing to complete the connection.' }
  }

  cookieStore.delete(cookieName)

  try {
    const tokens = await exchangeCode(code, stored.verifier)

    const accounts = await callTool<{
      accounts?: { name?: string; org_uid?: string; role?: string }[]
    }>(
      {
        userId: 'pending-profile',
        profileId: null,
        actorId: user.id,
        upworkUserId: '',
        orgUid: '',
        accessToken: tokens.access_token,
      },
      'list_accounts',
      'list',
    )

    const list = accounts.accounts ?? []

    // Which Upwork identity to store. Everyone in the agency shares ONE agency
    // org, so connecting several people as "agency" would collapse them into a
    // single profile. Their individual freelancer orgs are what make 7–8
    // distinct profiles possible.
    const chosen =
      stored.context === 'freelancer'
        ? (list.find((a) => a.role === 'TALENT') ?? list[0])
        : (list.find((a) => a.role === 'FL_AGENCY') ?? list[0])

    if (!chosen?.org_uid) {
      return {
        error:
          stored.context === 'freelancer'
            ? 'That login has no personal freelancer profile — try connecting it as the agency.'
            : 'Upwork returned no accounts for that login.',
      }
    }

    const store=workspace==='bidding'?saveBiddingProfile:saveProfile
    const profileId = await store({
      label: stored.label,
      upworkUserName: chosen.name ?? null,
      upworkUserId: chosen.org_uid,
      orgUid: chosen.org_uid,
      orgName: chosen.name ?? null,
      orgRole: chosen.role ?? null,
      connectedBy: user.id,
      tokens,
    })

    await logActivity({
      actorId: user.id,
      action: 'profile.connected',
      targetType: 'profile',
      targetId: profileId,
      payload: { label: stored.label, orgUid: chosen.org_uid, workspace },
    })

    revalidatePath('/profiles')
    revalidatePath('/bidding/tracker')
    return { ok: true, label: stored.label, accountName: chosen.name ?? null }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Connection failed'
    await logActivity({
      actorId: user.id,
      action: 'profile.connect_failed',
      succeeded: false,
      error: message,
    })
    return { error: message }
  }
}

export async function grantProfile(profileId: string, userId: string, canSend: boolean) {
  const actor = await requireCapability('team:manage')
  const supabase = createAdminClient()

  const { data: target } = await supabase
    .from('app_users')
    .select('role, is_active')
    .eq('id', userId)
    .maybeSingle()
  if (!target?.is_active || !canReceiveProfileGrant(target.role)) {
    return {
      error:
        'Only active owners and managers can receive a whole profile. Assign individual projects or client chats to team leads and members.',
    }
  }

  const { error } = await supabase
    .from('profile_grants')
    .upsert(
      { profile_id: profileId, user_id: userId, can_send: canSend, granted_by: actor.id },
      { onConflict: 'profile_id,user_id' },
    )

  if (error) return { error: error.message }

  await logActivity({
    actorId: actor.id,
    action: 'profile.granted',
    targetType: 'profile',
    targetId: profileId,
    payload: { userId, canSend },
  })

  revalidatePath('/profiles')
  return { ok: true }
}

export async function revokeProfileGrant(profileId: string, userId: string) {
  const actor = await requireCapability('team:manage')

  await createAdminClient()
    .from('profile_grants')
    .delete()
    .eq('profile_id', profileId)
    .eq('user_id', userId)

  await logActivity({
    actorId: actor.id,
    action: 'profile.grant_revoked',
    targetType: 'profile',
    targetId: profileId,
    payload: { userId },
  })

  revalidatePath('/profiles')
  return { ok: true }
}

/** Grant one specific conversation, for members who handle individual chats. */
export async function grantRoom(roomId: string, userId: string, profileId: string, canSend: boolean) {
  const actor = await requireCapability('inbox:assign')
  const supabase = createAdminClient()
  const { data: target } = await supabase
    .from('app_users')
    .select('role, is_active')
    .eq('id', userId)
    .maybeSingle()
  if (!target?.is_active) return { error: 'Choose an active team member.' }

  if (typeof canSend !== 'boolean') return {error:'Choose read/draft access or direct reply access.'}
  const {data:roomProfile,error:profileError} = await supabase.from('room_profiles').select('profile_id')
    .eq('room_id',roomId).eq('profile_id',profileId).maybeSingle()
  if (profileError || !roomProfile) return {error:'Choose a profile connected to this conversation.'}
  // Management explicitly grants direct reply access to this chat only.
  const effectiveCanSend = canSend

  const { error } = await supabase
    .from('room_grants')
    .upsert(
      {
        room_id: roomId,
        user_id: userId,
        profile_id: profileId,
        can_send: effectiveCanSend,
        granted_by: actor.id,
      },
      { onConflict: 'room_id,user_id' },
    )

  if (error) return { error: error.message }

  await logActivity({
    actorId: actor.id,
    action: 'room.granted',
    targetType: 'room',
    targetId: roomId,
    payload: { userId, profileId, canSend: effectiveCanSend },
  })

  revalidatePath(`/inbox/${roomId}`)
  revalidatePath('/inbox')
  return { ok: true }
}

export async function removeProfile(profileId: string) {
  const actor = await requireCapability('roles:manage')
  await disconnectProfile(profileId)

  await logActivity({
    actorId: actor.id,
    action: 'profile.removed',
    targetType: 'profile',
    targetId: profileId,
  })

  revalidatePath('/profiles')
  return { ok: true }
}

function parsePasted(input: string): { code?: string; state?: string; error?: string } {
  const trimmed = input.trim()
  if (!trimmed) return {}

  const queryStart = trimmed.indexOf('?')
  if (queryStart !== -1) {
    const params = new URLSearchParams(trimmed.slice(queryStart + 1))
    return {
      code: params.get('code') ?? undefined,
      state: params.get('state') ?? undefined,
      error: params.get('error_description') ?? params.get('error') ?? undefined,
    }
  }
  if (!/\s/.test(trimmed)) return { code: trimmed }
  return {}
}

/** Remove a per-conversation grant. */
export async function revokeRoomGrant(roomId: string, userId: string) {
  const actor = await requireCapability('inbox:assign')

  await createAdminClient()
    .from('room_grants')
    .delete()
    .eq('room_id', roomId)
    .eq('user_id', userId)

  await logActivity({
    actorId: actor.id,
    action: 'room.grant_revoked',
    targetType: 'room',
    targetId: roomId,
    payload: { userId },
  })

  revalidatePath(`/inbox/${roomId}`)
  revalidatePath('/inbox')
  return { ok: true }
}
