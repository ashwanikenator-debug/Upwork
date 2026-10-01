'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireCapability } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

export async function assignProject(input: unknown) {
  const actor = await requireCapability('team:manage')
  const parsed = z.object({ contractId: z.string().min(1).max(200), userId: z.string().uuid().nullable() }).safeParse(input)
  if (!parsed.success) return { error: 'Choose a project and an active member.' }
  const { data, error } = await createAdminClient().rpc('assign_project', {
    p_contract_id: parsed.data.contractId, p_assigned_to: parsed.data.userId, p_actor_id: actor.id,
  })
  if (error) return { error: error.message }
  for (const path of ['/projects', '/workload', '/team', '/activity', '/inbox', '/']) revalidatePath(path)
  revalidatePath('/inbox/[roomId]', 'page')
  return { ok: true, linkedChats: data ?? 0 }
}

export async function delegateProject(input: unknown) {
  const actor = await requireCapability('team:manage')
  const parsed = z.object({ contractId: z.string().min(1).max(200), memberId: z.string().uuid() }).safeParse(input)
  if (!parsed.success) return { error: 'Choose a project and a team member.' }
  const { data, error } = await createAdminClient().rpc('delegate_project', {
    p_contract_id: parsed.data.contractId, p_member_id: parsed.data.memberId, p_actor_id: actor.id,
  })
  if (error) return { error: error.message }
  for (const path of ['/projects', '/workload', '/team', '/activity', '/inbox', '/']) revalidatePath(path)
  revalidatePath('/inbox/[roomId]', 'page')
  return { ok: true, linkedChats: data ?? 0 }
}
