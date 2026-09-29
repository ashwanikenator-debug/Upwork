import Link from 'next/link'

import { AppShell } from '@/components/app-shell'
import { ProfileAvatar } from '@/components/profile-avatar'
import { Badge, Empty, PageHead, Panel, buttonClass } from '@/components/ui'
import { requireCapability } from '@/lib/auth'
import { WORKING_CONTRACT_STATUSES } from '@/lib/contract-status'
import { formatDate } from '@/lib/format'
import {
  comparisonSnapshots,
  latestFiveAverage,
  numberDelta,
  performanceAlerts,
} from '@/lib/profile-performance'
import { createClient } from '@/lib/supabase/server'
import { waitState } from '@/lib/wait'

export default async function PerformancePage() {
  const user = await requireCapability('performance:read')
  const supabase = await createClient()
  const [
    { data: profiles },
    { data: capacity },
    { data: snapshots },
    { data: feedback },
    { data: roomProfiles },
    { data: waits },
    { data: rooms },
  ] = await Promise.all([
    supabase.from('v_profiles').select('*').order('label'),
    supabase.from('v_profile_contract_capacity').select('*'),
    supabase.from('profile_performance_snapshots').select('*').order('captured_on', { ascending: false }),
    supabase.from('profile_feedback_entries').select('*').order('ended_on', { ascending: false }),
    supabase.from('room_profiles').select('room_id, profile_id'),
    supabase.from('v_room_wait').select('*'),
    supabase.from('up_rooms').select('room_id, contract_status').in('contract_status', [...WORKING_CONTRACT_STATUSES]),
  ])

  const capacityByProfile = new Map((capacity ?? []).map((row) => [row.profile_id, row]))
  const snapshotsByProfile = groupBy(snapshots ?? [], (row) => row.profile_id)
  const feedbackByProfile = groupBy(feedback ?? [], (row) => row.profile_id)
  const workingRooms = new Set((rooms ?? []).map((room) => room.room_id))
  const waitByRoom = new Map((waits ?? []).map((wait) => [wait.room_id, wait]))
  const roomsByProfile = groupBy(
    (roomProfiles ?? []).filter((row) => workingRooms.has(row.room_id)),
    (row) => row.profile_id,
  )

  const summaries = (profiles ?? []).map((profile) => {
    const history = snapshotsByProfile.get(profile.id) ?? []
    const profileFeedback = feedbackByProfile.get(profile.id) ?? []
    const { current, previous } = comparisonSnapshots(history)
    const waiting = (roomsByProfile.get(profile.id) ?? [])
      .map((room) => waitState(waitByRoom.get(room.room_id)))
      .filter((state) => state.awaiting)
    const breached = waiting.filter((state) => state.awaiting && state.level === 'breached').length
    const profileCapacity = capacityByProfile.get(profile.id)
    const alerts = performanceAlerts({
      current,
      previous,
      feedback: profileFeedback,
      breachedReplies: breached,
      lastWeekHours: profileCapacity?.last_week_hours ?? null,
      connectionError: profile.connect_error,
    })
    return { profile, current, previous, profileFeedback, profileCapacity, waiting, breached, alerts }
  })

  const riskProfiles = summaries.filter((summary) => summary.alerts.some((alert) => alert.severity === 'risk')).length
  const manualBaselinesMissing = summaries.filter((summary) => summary.current?.jss == null).length

  return (
    <AppShell user={user}>
      <PageHead
        title="Profile performance"
        meta="Owners and managers only · daily history makes rating, JSS, badge and workload changes visible over time."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="Profiles needing attention" value={riskProfiles} tone={riskProfiles ? 'stop' : 'ok'} />
        <Metric label="Missing JSS baseline" value={manualBaselinesMissing} tone={manualBaselinesMissing ? 'warn' : 'ok'} />
        <Metric label="Saved daily snapshots" value={(snapshots ?? []).length} />
      </div>

      <Panel
        className="mt-3"
        title="Profiles"
        hint="Month comparison uses the newest saved observation at least 28 days older than the current one."
      >
        {(profiles ?? []).length === 0 ? (
          <Empty title="No profiles connected">Connect an Upwork profile before tracking its performance.</Empty>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {summaries.map(({ profile, current, previous, profileFeedback, profileCapacity, waiting, breached, alerts }) => {
              const jssDelta = numberDelta(current?.jss, previous?.jss)
              const rating = current?.public_rating == null ? null : Number(current.public_rating)
              const recentAverage = latestFiveAverage(profileFeedback)
              const hours = profileCapacity?.last_week_hours
              return (
                <article key={profile.id} className="rounded-[--radius] border border-line bg-surface p-4">
                  <div className="flex items-start gap-3">
                    <ProfileAvatar profileId={profile.id} label={profile.label} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-semibold">{profile.label}</h2>
                        {current?.talent_badge && <Badge tone="ok">{current.talent_badge}</Badge>}
                        {alerts.length === 0 && <Badge tone="ok">On track</Badge>}
                      </div>
                      <p className="mt-0.5 text-xs text-faint">
                        {current ? `Snapshot ${formatDate(`${current.captured_on}T00:00:00Z`)}` : 'No snapshot yet'}
                        {current?.api_refreshed_at ? ' · Upwork totals connected' : ''}
                      </p>
                    </div>
                    <Link href={`/performance/${profile.id}`} className={buttonClass('quiet', 'sm')}>Details</Link>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                    <SmallMetric label="JSS" value={current?.jss == null ? 'Not recorded' : `${current.jss}%`} delta={jssDelta} />
                    <SmallMetric label="Rating" value={rating == null ? 'Not recorded' : rating.toFixed(2)} />
                    <SmallMetric label="Latest 5" value={recentAverage == null ? 'No entries' : recentAverage.toFixed(2)} />
                    <SmallMetric label="Lifetime hours" value={current?.lifetime_hours == null ? 'Not recorded' : Number(current.lifetime_hours).toLocaleString('en-IN')} />
                    <SmallMetric label="Contracts" value={`${profileCapacity?.active_contracts ?? 0} active · ${profileCapacity?.paused_contracts ?? 0} paused`} />
                    <SmallMetric label="Last week" value={hours == null ? 'Still syncing' : `${Number(hours).toLocaleString('en-IN')} h`} />
                    <SmallMetric label="Waiting" value={`${waiting.length} client${waiting.length === 1 ? '' : 's'}`} />
                    <SmallMetric label="Over 24 h" value={String(breached)} danger={breached > 0} />
                  </div>

                  {alerts.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {alerts.slice(0, 3).map((alert) => (
                        <Badge key={alert.message} tone={alert.severity === 'risk' ? 'stop' : 'warn'}>{alert.message}</Badge>
                      ))}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </Panel>
    </AppShell>
  )
}

function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const grouped = new Map<K, T[]>()
  for (const row of rows) grouped.set(key(row), [...(grouped.get(key(row)) ?? []), row])
  return grouped
}

function Metric({ label, value, tone }: { label: string; value: number; tone?: 'ok' | 'warn' | 'stop' }) {
  const toneClass = tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : tone === 'stop' ? 'text-stop' : ''
  return <div className="rounded-[--radius] border border-line bg-surface p-4"><p className="text-xs uppercase tracking-[0.1em] text-faint">{label}</p><p className={`tabular mt-1 text-3xl font-semibold ${toneClass}`}>{value}</p></div>
}

function SmallMetric({ label, value, delta, danger = false }: { label: string; value: string; delta?: number | null; danger?: boolean }) {
  return <div><p className="text-[10px] uppercase tracking-[0.08em] text-faint">{label}</p><p className={`mt-0.5 text-sm font-semibold ${danger ? 'text-stop' : ''}`}>{value}</p>{delta != null && <p className={`text-[10px] ${delta < 0 ? 'text-stop' : delta > 0 ? 'text-ok' : 'text-faint'}`}>{delta > 0 ? '+' : ''}{delta} vs month</p>}</div>
}
