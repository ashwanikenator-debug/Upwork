'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireCapability } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export async function saveBiddingMember(input: { userId: string; role: string; parentId: string | null }) {
  await requireCapability('roles:manage')
  const parsed = z.object({userId:z.uuid(),role:z.enum(['manager','team_lead','bidder']),parentId:z.uuid().nullable()}).safeParse(input)
  if (!parsed.success) return {error:'Choose an account, bidding role and reporting person.'}
  const db = await createClient()
  const {error} = await db.rpc('set_bidding_member',{p_user_id:parsed.data.userId,p_role:parsed.data.role,p_parent_id:parsed.data.parentId})
  if (error) return {error:error.message || 'Could not save bidding reporting.'}
  revalidatePath('/bidding')
  return {ok:true}
}
