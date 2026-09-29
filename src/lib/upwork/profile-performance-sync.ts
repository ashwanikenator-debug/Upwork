import 'server-only'

import type { Database, ProfilePerformanceSnapshot } from '@/lib/database.types'
import { istDateOf } from '@/lib/holidays'
import { createAdminClient, describeDbError } from '@/lib/supabase/admin'

import type { ProfileMetrics } from './profile-metrics'

type SnapshotInsert = Database['public']['Tables']['profile_performance_snapshots']['Insert']

/** Values that remain true until Upwork or a staff review supplies a newer observation. */
export function carriedPerformanceValues(snapshot: ProfilePerformanceSnapshot | null) {
  if (!snapshot) return {}
  return {
    jss: snapshot.jss,
    public_rating: snapshot.public_rating,
    public_review_count: snapshot.public_review_count,
    lifetime_hours: snapshot.lifetime_hours,
    talent_badge: snapshot.talent_badge,
    total_earnings_label: snapshot.total_earnings_label,
    total_feedback: snapshot.total_feedback,
    total_fixed_jobs: snapshot.total_fixed_jobs,
    total_hourly_jobs: snapshot.total_hourly_jobs,
    total_jobs: snapshot.total_jobs,
    active_hourly_contracts: snapshot.active_hourly_contracts,
    committed_hours_per_week: snapshot.committed_hours_per_week,
    availability_label: snapshot.availability_label,
    captured_by: snapshot.captured_by,
    api_refreshed_at: snapshot.api_refreshed_at,
    manual_updated_at: snapshot.manual_updated_at,
  }
}

/** Merge normalized aggregates into today's snapshot without erasing fields a partial API omitted. */
export async function saveProfileMetricsSnapshot(
  profileId: string,
  metrics: ProfileMetrics,
): Promise<string> {
  const supabase = createAdminClient()
  const capturedOn = istDateOf(new Date())
  const { data: existing, error: readError } = await supabase
    .from('profile_performance_snapshots')
    .select('*')
    .eq('profile_id', profileId)
    .order('captured_on', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (readError) throw new Error(`Could not read today's profile snapshot: ${describeDbError(readError)}`)

  const row: SnapshotInsert = {
    ...carriedPerformanceValues(existing),
    profile_id: profileId,
    captured_on: capturedOn,
    api_refreshed_at: new Date().toISOString(),
  }

  if (metrics.talentBadge !== null) row.talent_badge = metrics.talentBadge
  if (metrics.totalEarningsLabel !== null) row.total_earnings_label = metrics.totalEarningsLabel
  if (metrics.totalFeedback !== null) row.total_feedback = metrics.totalFeedback
  if (metrics.totalFixedJobs !== null) row.total_fixed_jobs = metrics.totalFixedJobs
  if (metrics.totalHourlyJobs !== null) row.total_hourly_jobs = metrics.totalHourlyJobs
  if (metrics.totalJobs !== null) row.total_jobs = metrics.totalJobs
  if (metrics.activeHourlyContracts !== null) row.active_hourly_contracts = metrics.activeHourlyContracts
  if (metrics.committedHoursPerWeek !== null) {
    row.committed_hours_per_week = metrics.committedHoursPerWeek
  }
  if (metrics.availabilityLabel !== null) row.availability_label = metrics.availabilityLabel

  const { error } = await supabase
    .from('profile_performance_snapshots')
    .upsert(row, { onConflict: 'profile_id,captured_on' })
  if (error) throw new Error(`Could not save the profile snapshot: ${describeDbError(error)}`)

  await supabase.from('sync_refresh_state').upsert(
    { dataset: 'profile_metrics', org_uid: profileId, fetched_at: new Date().toISOString() },
    { onConflict: 'dataset,org_uid' },
  )

  return capturedOn
}
