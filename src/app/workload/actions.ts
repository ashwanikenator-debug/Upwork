'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireCapability } from '@/lib/auth'
import { logActivity } from '@/lib/activity'
import { createAdminClient } from '@/lib/supabase/admin'

const hours = z.union([z.literal('').transform(() => null), z.coerce.number().min(0).max(168)])
const settingSchema = z.object({
  userId: z.string().uuid(), leadId: z.union([z.string().uuid(), z.literal('')]), capacity: hours,
})
const planSchema = z.object({
  userId: z.string().uuid(), contractId: z.string().min(1).max(200), weeklyHours: hours,
  dueOn: z.union([z.iso.date(), z.literal('')]),
  priority: z.enum(['normal', 'high', 'urgent']), blocker: z.string().trim().max(1000),
})

export async function saveWorkloadSetting(input: unknown) {
  const actor = await requireCapability('team:manage')
  const parsed = settingSchema.safeParse(input)
  if (!parsed.success) return { error: 'Choose a member, lead and a weekly capacity between 0 and 168 hours.' }
  const v = parsed.data
  const db = createAdminClient()
  const { data: member, error: memberError } = await db.from('app_users').select('id, role, is_active').eq('id', v.userId).maybeSingle()
  if (memberError || !member?.is_active) return { error: 'Choose an active member.' }
  if (v.leadId) {
    const { data: lead, error } = await db.from('app_users').select('role, is_active').eq('id', v.leadId).maybeSingle()
    if (error || !lead?.is_active || lead.role !== 'team_lead' || v.leadId === v.userId || member.role === 'team_lead') {
      return { error: 'Choose an active team lead for this member. Leads cannot report to themselves or another lead here.' }
    }
  }
  const { error } = await db.from('team_workload_settings').upsert({
    user_id: v.userId, lead_id: v.leadId || null, weekly_capacity: v.capacity,
    updated_by: actor.id, updated_at: new Date().toISOString(),
  })
  if (error) return { error: error.message }
  await logActivity({ actorId: actor.id, action: 'workload.member_updated', targetType: 'user', targetId: v.userId, payload: { leadId: v.leadId || null, capacity: v.capacity } })
  revalidatePath('/workload')
  return { ok: true }
}

export async function saveProjectWorkload(input: unknown) {
  const actor = await requireCapability('team:manage')
  const parsed = planSchema.safeParse(input)
  if (!parsed.success) return { error: 'Check the hours (0–168), due date, priority and blocker.' }
  const v = parsed.data
  const db = createAdminClient()
  const [{ data: member }, { data: contract }, { data: assignments, error: assignmentError }] = await Promise.all([
    db.from('app_users').select('is_active').eq('id', v.userId).maybeSingle(),
    db.from('up_contracts').select('status').eq('contract_id', v.contractId).maybeSingle(),
    db.from('assignments').select('target_id').eq('target_type', 'room').eq('assigned_to', v.userId),
  ])
  if (!member?.is_active || !['ACTIVE', 'PAUSED'].includes(contract?.status?.toUpperCase() ?? '')) {
    return { error: 'This member or contract is no longer active in the workload view. Refresh the page.' }
  }
  const { data: ownership, error: ownershipError } = await db.from('project_assignments').select('assigned_to').eq('contract_id', v.contractId).maybeSingle()
  if (ownershipError) return { error: 'Could not verify project ownership. Refresh and retry.' }
  if (ownership && ownership.assigned_to !== v.userId) return { error: 'This project has been reassigned. Refresh the page.' }
  if (!ownership && (assignmentError || !assignments?.length)) return { error: 'Assign this project to the member in Projects first.' }
  const { data: rooms, error: roomError } = await db.from('up_rooms').select('room_id').eq('contract_id', v.contractId)
  if (!ownership && (roomError || !rooms?.some((r) => assignments?.some((a) => a.target_id === r.room_id)))) {
    return { error: 'This project is no longer assigned to that member. Refresh the page.' }
  }
  const { error } = await db.from('project_workload_plans').upsert({
    contract_id: v.contractId, user_id: v.userId, weekly_hours: v.weeklyHours,
    due_on: v.dueOn || null, priority: v.priority, blocker: v.blocker,
    updated_by: actor.id, updated_at: new Date().toISOString(),
  })
  if (error) return { error: error.message }
  await logActivity({ actorId: actor.id, action: 'workload.project_updated', targetType: 'contract', targetId: v.contractId, payload: { userId: v.userId, weeklyHours: v.weeklyHours, dueOn: v.dueOn || null, priority: v.priority, blocker: v.blocker } })
  revalidatePath('/workload')
  return { ok: true }
}
