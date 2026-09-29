'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { logActivity } from '@/lib/activity'
import { requireCapability } from '@/lib/auth'
import { istDateOf } from '@/lib/holidays'
import { createAdminClient, describeDbError } from '@/lib/supabase/admin'
import {
  carriedPerformanceValues,
  saveProfileMetricsSnapshot,
} from '@/lib/upwork/profile-performance-sync'
import { loadProfile } from '@/lib/upwork/profiles'
import { mcpTransport } from '@/lib/upwork/transport-mcp'

const nullableNumber = (minimum: number, maximum?: number) =>
  z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? null : Number(value)),
    maximum === undefined
      ? z.number().min(minimum).nullable()
      : z.number().min(minimum).max(maximum).nullable(),
  )

const snapshotSchema = z.object({
  profileId: z.string().uuid(),
  jss: nullableNumber(0, 100),
  publicRating: nullableNumber(0, 5),
  publicReviewCount: nullableNumber(0),
  lifetimeHours: nullableNumber(0),
  talentBadge: z.string().trim().max(80).optional().default(''),
})

const feedbackSchema = z.object({
  profileId: z.string().uuid(),
  clientName: z.string().trim().max(200).optional().default(''),
  contractTitle: z.string().trim().min(1).max(300),
  rating: z.coerce.number().min(1).max(5),
  feedbackText: z.string().trim().max(4000).optional().default(''),
  endedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')),
})

function revalidatePerformance(profileId: string) {
  revalidatePath('/')
  revalidatePath('/performance')
  revalidatePath(`/performance/${profileId}`)
}

export async function saveReputationSnapshot(input: unknown) {
  const user = await requireCapability('performance:edit')
  const parsed = snapshotSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the values.' }

  const values = parsed.data
  try {
    await loadProfile(values.profileId, user.id)
    const supabase = createAdminClient()
    const capturedOn = istDateOf(new Date())
    const { data: existing, error: readError } = await supabase
      .from('profile_performance_snapshots')
      .select('*')
      .eq('profile_id', values.profileId)
      .order('captured_on', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (readError) throw new Error(describeDbError(readError))

    const { error } = await supabase.from('profile_performance_snapshots').upsert(
      {
        ...carriedPerformanceValues(existing),
        profile_id: values.profileId,
        captured_on: capturedOn,
        jss: values.jss,
        public_rating: values.publicRating,
        public_review_count:
          values.publicReviewCount === null ? null : Math.round(values.publicReviewCount),
        lifetime_hours: values.lifetimeHours,
        talent_badge: values.talentBadge || null,
        captured_by: user.id,
        manual_updated_at: new Date().toISOString(),
      },
      { onConflict: 'profile_id,captured_on' },
    )
    if (error) throw new Error(describeDbError(error))

    await logActivity({
      actorId: user.id,
      action: 'profile.performance_updated',
      targetType: 'profile',
      targetId: values.profileId,
      payload: { capturedOn },
    })
    revalidatePerformance(values.profileId)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not save the snapshot.' }
  }
}

export async function addProfileFeedback(input: unknown) {
  const user = await requireCapability('performance:edit')
  const parsed = feedbackSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the feedback.' }

  const values = parsed.data
  try {
    await loadProfile(values.profileId, user.id)
    const { error } = await createAdminClient().from('profile_feedback_entries').insert({
      profile_id: values.profileId,
      client_name: values.clientName || null,
      contract_title: values.contractTitle,
      rating: values.rating,
      feedback_text: values.feedbackText || null,
      ended_on: values.endedOn || null,
      recorded_by: user.id,
    })
    if (error) throw new Error(describeDbError(error))

    await logActivity({
      actorId: user.id,
      action: 'profile.feedback_recorded',
      targetType: 'profile',
      targetId: values.profileId,
      payload: { rating: values.rating, contractTitle: values.contractTitle },
    })
    revalidatePerformance(values.profileId)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not save the feedback.' }
  }
}

export async function refreshProfilePerformance(profileId: string) {
  const user = await requireCapability('performance:edit')
  const validId = z.string().uuid().safeParse(profileId)
  if (!validId.success) return { error: 'Invalid profile.' }

  try {
    const acting = await loadProfile(profileId, user.id)
    const metrics = await mcpTransport.getProfileMetrics(acting, { priority: 'interactive' })
    await saveProfileMetricsSnapshot(profileId, metrics)
    await logActivity({
      actorId: user.id,
      action: 'profile.performance_refreshed',
      targetType: 'profile',
      targetId: profileId,
    })
    revalidatePerformance(profileId)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Upwork metrics could not be refreshed.' }
  }
}
