import Link from 'next/link'
import { notFound } from 'next/navigation'

import { AppShell } from '@/components/app-shell'
import { ProfileAvatar } from '@/components/profile-avatar'
import { ProfilePerformanceEditor } from '@/components/profile-performance-editor'
import { Badge, PageHead, Panel, buttonClass } from '@/components/ui'
import { requireCapability } from '@/lib/auth'
import { WORKING_CONTRACT_STATUSES } from '@/lib/contract-status'
import { formatDate, formatDateTime } from '@/lib/format'
import {
  comparisonSnapshots,
  latestFiveAverage,
  numberDelta,
  performanceAlerts,
} from '@/lib/profile-performance'
import { createClient } from '@/lib/supabase/server'
import { waitState } from '@/lib/wait'

export default async function ProfilePerformancePage({
  params,
}: {
  params: Promise<{ profileId: string }>
}) {
  const { profileId } = await params
  const user = await requireCapability('performance:read')
  const supabase = await createClient()
  const [
    { data: profile },
    { data: capacity },
    { data: snapshots },
    { data: feedback },
    { data: roomProfiles },
    { data: waits },
    { data: rooms },
  ] = await Promise.all([
    supabase.from('v_profiles').select('*').eq('id', profileId).maybeSingle(),
    supabase.from('v_profile_contract_capacity').select('*').eq('profile_id', profileId).maybeSingle(),
    supabase.from('profile_performance_snapshots').select('*').eq('profile_id', profileId).order('captured_on', { ascending: false }).limit(365),
    supabase.from('profile_feedback_entries').select('*').eq('profile_id', profileId).order('ended_on', { ascending: false }).limit(20),
    supabase.from('room_profiles').select('room_id').eq('profile_id', profileId),
    supabase.from('v_room_wait').select('*'),
    supabase.from('up_rooms').select('room_id, contract_status').in('contract_status', [...WORKING_CONTRACT_STATUSES]),
  ])
  if (!profile) notFound()

  const history = snapshots ?? []
  const profileFeedback = feedback ?? []
  const { current, previous } = comparisonSnapshots(history)
  const roomIds = new Set((roomProfiles ?? []).map((room) => room.room_id))
  const workingRooms = new Set((rooms ?? []).map((room) => room.room_id))
  const waiting = (waits ?? [])
    .filter((row) => roomIds.has(row.room_id) && workingRooms.has(row.room_id))
    .map((row) => waitState(row))
    .filter((state) => state.awaiting)
  const breached = waiting.filter((state) => state.awaiting && state.level === 'breached').length
  const alerts = performanceAlerts({
    current,
    previous,
    feedback: profileFeedback,
    breachedReplies: breached,
    lastWeekHours: capacity?.last_week_hours ?? null,
    connectionError: profile.connect_error,
  })
  const recentAverage = latestFiveAverage(profileFeedback)

  return (
    <AppShell user={user}>
      <PageHead
        title={<span className="flex items-center gap-2.5"><ProfileAvatar profileId={profile.id} label={profile.label} size="md" />{profile.label}</span>}
        meta={`Profile health history · ${capacity?.active_contracts ?? 0} active and ${capacity?.paused_contracts ?? 0} paused contracts`}
      >
        <Link href="/performance" className={buttonClass('quiet')}>All profiles</Link>
      </PageHead>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Summary label="JSS" value={current?.jss == null ? 'Not recorded' : `${current.jss}%`} delta={numberDelta(current?.jss, previous?.jss)} />
        <Summary label="Public rating" value={current?.public_rating == null ? 'Not recorded' : Number(current.public_rating).toFixed(2)} delta={numberDelta(current?.public_rating, previous?.public_rating)} />
        <Summary label="Latest five feedback" value={recentAverage == null ? 'No entries' : recentAverage.toFixed(2)} />
        <Summary label="Lifetime hours" value={current?.lifetime_hours == null ? 'Not recorded' : Number(current.lifetime_hours).toLocaleString('en-IN')} delta={numberDelta(current?.lifetime_hours, previous?.lifetime_hours)} />
      </div>

      {alerts.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 rounded-[--radius] border border-line bg-surface p-3">
          <span className="mr-1 text-xs font-semibold text-soft">Needs attention</span>
          {alerts.map((alert) => <Badge key={alert.message} tone={alert.severity === 'risk' ? 'stop' : 'warn'}>{alert.message}</Badge>)}
        </div>
      )}

      <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.75fr)]">
        <div className="space-y-3">
          <Panel title="Monthly trend" hint="One row per saved day. The dashboard compares today with the newest row at least 28 days older.">
            {history.length === 0 ? (
              <p className="text-sm text-soft">No history yet. Save the first baseline or pull the available totals from Upwork.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-line text-[10px] uppercase tracking-[0.08em] text-faint"><tr><th className="pb-2">Date</th><th>JSS</th><th>Rating</th><th>Badge</th><th>Lifetime hours</th><th>Jobs</th><th>Committed</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {history.slice(0, 12).map((row) => (
                      <tr key={row.id} className="tabular">
                        <td className="py-2.5 font-medium">{formatDate(`${row.captured_on}T00:00:00Z`)}</td>
                        <td>{row.jss == null ? '—' : `${row.jss}%`}</td>
                        <td>{row.public_rating == null ? '—' : Number(row.public_rating).toFixed(2)}</td>
                        <td>{row.talent_badge ?? '—'}</td>
                        <td>{row.lifetime_hours == null ? '—' : Number(row.lifetime_hours).toLocaleString('en-IN')}</td>
                        <td>{row.total_jobs ?? '—'}</td>
                        <td>{row.committed_hours_per_week == null ? '—' : `${row.committed_hours_per_week} h/week`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel title="Latest contract feedback" hint="The newest five ratings drive the latest-five health signal.">
            {profileFeedback.length === 0 ? <p className="text-sm text-soft">No feedback entries recorded yet.</p> : (
              <ul className="divide-y divide-line">
                {profileFeedback.slice(0, 5).map((entry) => (
                  <li key={entry.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-baseline gap-2"><span className={`font-semibold ${Number(entry.rating) < 4.5 ? 'text-stop' : 'text-ok'}`}>{Number(entry.rating).toFixed(1)}</span><span className="text-sm font-medium">{entry.contract_title}</span><span className="ml-auto text-[11px] text-faint">{formatDate(entry.ended_on)}</span></div>
                    {entry.client_name && <p className="mt-0.5 text-xs text-soft">{entry.client_name}</p>}
                    {entry.feedback_text && <p className="mt-1 text-sm text-soft">{entry.feedback_text}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-3">
          <Panel title="Update performance" hint="Manual fields and API totals merge into today’s dated snapshot.">
            <ProfilePerformanceEditor profileId={profile.id} current={current} />
          </Panel>
          <Panel title="Current workload">
            <dl className="space-y-2 text-sm">
              <Row label="Active contracts" value={capacity?.active_contracts ?? 0} />
              <Row label="Paused contracts" value={capacity?.paused_contracts ?? 0} />
              <Row label="Contract weekly limits" value={`${capacity?.weekly_hours_available ?? 0} h/week`} />
              <Row label="Last week actual" value={capacity?.last_week_hours == null ? 'Still syncing' : `${capacity.last_week_hours} h`} />
              <Row label="Clients waiting" value={waiting.length} />
              <Row label="Over 24 hours" value={breached} danger={breached > 0} />
              <Row label="Upwork earnings" value={current?.total_earnings_label ?? 'Not available'} />
              <Row label="API totals refreshed" value={formatDateTime(current?.api_refreshed_at, 'Not yet')} />
              <Row label="JSS/rating checked" value={formatDateTime(current?.manual_updated_at, 'Not yet')} />
            </dl>
          </Panel>
        </div>
      </div>
    </AppShell>
  )
}

function Summary({ label, value, delta }: { label: string; value: string; delta?: number | null }) {
  return <div className="rounded-[--radius] border border-line bg-surface p-4"><p className="text-xs uppercase tracking-[0.1em] text-faint">{label}</p><p className="tabular mt-1 text-2xl font-semibold">{value}</p>{delta != null && <p className={`mt-1 text-xs ${delta < 0 ? 'text-stop' : delta > 0 ? 'text-ok' : 'text-faint'}`}>{delta > 0 ? '+' : ''}{Math.round(delta * 100) / 100} since prior month</p>}</div>
}

function Row({ label, value, danger = false }: { label: string; value: React.ReactNode; danger?: boolean }) {
  return <div className="flex items-baseline justify-between gap-3"><dt className="text-soft">{label}</dt><dd className={`tabular text-right font-medium ${danger ? 'text-stop' : ''}`}>{value}</dd></div>
}
