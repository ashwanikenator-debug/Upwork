'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireCapability, requireUser } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

function refresh() {
  for (const path of ['/workload','/projects','/inbox','/team','/activity','/notifications']) revalidatePath(path)
  revalidatePath('/inbox/[roomId]', 'page')
}
export async function confirmExecution(input: unknown) {
  const actor = await requireUser()
  if (actor.role !== 'team_lead') return { error: 'The responsible team lead must confirm this plan.' }
  const v = z.object({ contract: z.string().min(1).max(200), worker: z.uuid(), hours: z.number().min(0).lt(100000000), instructions: z.string().trim().min(1).max(2000), version: z.number().int().min(0) }).safeParse(input)
  if (!v.success) return { error: 'Select a member, enter valid non-negative hours and add execution instructions.' }
  const { error } = await createAdminClient().rpc('confirm_project_execution', { p_contract: v.data.contract, p_worker: v.data.worker, p_hours: v.data.hours, p_instructions: v.data.instructions, p_version: v.data.version, p_actor: actor.id })
  if (error) return { error: error.message }
  refresh()
  return { ok: true }
}
export async function routeExecution(input: unknown) {
  const actor = await requireCapability('team:manage')
  const v = z.object({ contract: z.string().min(1).max(200), lead: z.uuid() }).safeParse(input)
  if (!v.success) return { error: 'Select a team lead.' }
  const { error } = await createAdminClient().rpc('set_execution_lead', { p_contract: v.data.contract, p_lead: v.data.lead, p_actor: actor.id })
  if (error) return { error: error.message }
  refresh()
  return { ok: true }
}
