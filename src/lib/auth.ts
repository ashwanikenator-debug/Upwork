import 'server-only'

import { redirect } from 'next/navigation'

import { createClient } from '@/lib/supabase/server'
import { can, type Capability } from '@/lib/permissions'
import type { AppUser } from '@/lib/database.types'

async function currentUserState(): Promise<{ user: AppUser | null; error?: string }> {
  try {
    const supabase = await createClient()

    // getUser() revalidates against the auth server. Do not trust getSession()
    // for authorization — its payload comes from a cookie the client controls.
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return { user: null }

    const { data, error } = await supabase.from('app_users').select('*').eq('id', user.id).maybeSingle()
    if (error) return { user: null, error: 'account_unavailable' }
    if (!data) return { user: null, error: 'account_missing' }
    return { user: data as AppUser }
  } catch {
    return { user: null, error: 'account_unavailable' }
  }
}

/** The signed-in portal user, or null. Never throws. */
export async function getCurrentUser(): Promise<AppUser | null> {
  return (await currentUserState()).user
}

/** Require a signed-in, active user. Redirects to /login otherwise. */
export async function requireUser(options: { allowBidding?: boolean } = {}): Promise<AppUser> {
  const { user, error } = await currentUserState()
  if (!user) redirect(error ? `/login?error=${error}` : '/login')
  if (!user.is_active) redirect('/login?error=deactivated')
  if (user.role === 'bidding_only' && !options.allowBidding) redirect('/bidding')
  return user
}

/** Inbox-only exception for managers with their own active profile connection. */
export async function requireInboxUser(): Promise<AppUser> {
  const user = await requireUser({allowBidding:true})
  if (user.role !== 'bidding_only') return user
  const db = await createClient()
  const {data,error} = await db.rpc('has_bidding_chat_access',{})
  if (error || !data) redirect('/bidding')
  return {...user,biddingChatAccess:true}
}

export async function requireInboxCapability(capability: 'inbox:send' | 'inbox:draft'): Promise<AppUser> {
  const user=await requireInboxUser()
  if(!can(user,capability)) redirect('/bidding')
  return user
}

/**
 * Require a specific capability. Redirects to the dashboard if the user lacks
 * it. Capability-based rather than rank-based, so that a role can be given more
 * of one thing without inheriting everything below it — see lib/permissions.ts.
 */
export async function requireCapability(capability: Capability): Promise<AppUser> {
  const user = await requireUser()
  if (!can(user, capability)) redirect('/?error=forbidden')
  return user
}

export { can } from '@/lib/permissions'
