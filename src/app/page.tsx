import Link from 'next/link'

import { AppShell } from '@/components/app-shell'
import { AutoRefresh } from '@/components/auto-refresh'
import { ProfileAvatar } from '@/components/profile-avatar'
import { Empty, PageHead, Panel, buttonClass } from '@/components/ui'
import { requireUser } from '@/lib/auth'
import { formatTime } from '@/lib/format'
import { identityStyle } from '@/lib/identity'
import { can } from '@/lib/permissions'
import { profileCapacity } from '@/lib/profile-capacity'
import { createClient } from '@/lib/supabase/server'
import { WORKING_CONTRACT_STATUSES } from '@/lib/contract-status'

/**
 * The operator's home: what needs attention right now, not a status report.
 *
 * Deliberately short. Anyone who opens this is on their way to the inbox — the
 * job of this screen is to tell them where to go first, and get out of the way.
 */
export default async function HomePage() {
  const user = await requireUser()
  const supabase = await createClient()

  const [
    { data: rooms },
    { data: approvals },
    { data: profiles },
    { data: recent },
    { data: roomProfiles },
    { data: roomContracts },
  ] =
    await Promise.all([
      supabase
        .from('up_rooms')
        .select('room_id, num_unread, fetched_at')
        .in('contract_status', [...WORKING_CONTRACT_STATUSES]),
      supabase
        .from('outbound_drafts')
        .select('id')
        .eq('owner_id', user.id)
        .eq('status', 'pending'),
      supabase.from('v_profile_room_counts').select('*').order('profile_label'),
      supabase
        .from('v_activity')
        .select('id, actor_name, action, room_name, created_at')
        .eq('action', 'inbox.replied')
        .order('created_at', { ascending: false })
        .limit(5),
      supabase.from('v_room_profiles').select('room_id, profile_id'),
      supabase
        .from('v_room_contracts')
        .select('room_id, contract_id, status, contract_type, weekly_hours_limit'),
    ])

  const roomList = rooms ?? []
  const unread = roomList.reduce((sum, r) => sum + (r.num_unread ?? 0), 0)
  const unreadRooms = roomList.filter((r) => (r.num_unread ?? 0) > 0).length
  const waiting = (approvals ?? []).length
  const capacityByProfile = profileCapacity(
    (profiles ?? []).map((profile) => profile.profile_id),
    roomProfiles ?? [],
    roomContracts ?? [],
  )
  const lastSync = roomList.reduce<string | null>(
    (acc, r) => (!acc || r.fetched_at > acc ? r.fetched_at : acc),
    null,
  )

  const firstName = user.full_name?.split(' ')[0]

  return (
    <AppShell user={user}>
      <AutoRefresh seconds={30} />

      <PageHead
        title={`Good to see you${firstName ? `, ${firstName}` : ''}`}
        meta={
          lastSync ? (
            <>
              Conversations synced <span className="tabular">{formatTime(lastSync)}</span> — the
              portal keeps itself up to date.
            </>
          ) : (
            'Nothing synced yet.'
          )
        }
      />

      {(profiles ?? []).length === 0 ? (
        <Empty
          title="No Upwork profiles connected"
          href={can(user, 'team:manage') ? '/profiles' : undefined}
          cta="Connect a profile"
        >
          The portal holds the agency&apos;s Upwork identities centrally. Once one is connected,
          its conversations appear in the inbox.
        </Empty>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Link
              href="/inbox"
              className="group rounded-[--radius] border border-line bg-surface p-4 transition-colors hover:bg-sunk"
            >
              <p className="text-xs uppercase tracking-[0.12em] text-faint">Unread</p>
              <p className="tabular mt-1 text-3xl font-semibold leading-none">{unread}</p>
              <p className="mt-1.5 text-sm text-soft">
                across <span className="tabular">{unreadRooms}</span> conversation
                {unreadRooms === 1 ? '' : 's'}
              </p>
            </Link>

            <Link
              href="/approvals"
              className="group rounded-[--radius] border border-line bg-surface p-4 transition-colors hover:bg-sunk"
            >
              <p className="text-xs uppercase tracking-[0.12em] text-faint">Waiting on you</p>
              <p
                className={`tabular mt-1 text-3xl font-semibold leading-none ${waiting > 0 ? 'text-warn' : ''}`}
              >
                {waiting}
              </p>
              <p className="mt-1.5 text-sm text-soft">
                {waiting === 0
                  ? 'No replies need your approval'
                  : `repl${waiting === 1 ? 'y' : 'ies'} to send from your profile`}
              </p>
            </Link>
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <Panel
              title="Profiles"
              hint="Unique contracts and active hourly capacity. Weekly hours are summed from each contract’s current Upwork limit."
            >
              <div className="mb-2 hidden grid-cols-[minmax(0,1fr)_54px_54px_116px] gap-2 border-b border-line pb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-faint sm:grid">
                <span>Profile</span>
                <span className="text-right">Active</span>
                <span className="text-right">Paused</span>
                <span className="text-right">Weekly capacity</span>
              </div>
              <ul className="divide-y divide-line">
                {(profiles ?? []).map((p) => {
                  const capacity = capacityByProfile.get(p.profile_id)
                  const active = capacity?.activeContracts ?? 0
                  const paused = capacity?.pausedContracts ?? 0
                  const weeklyHours = capacity?.weeklyHoursAvailable ?? 0
                  const hourlyCount = capacity?.activeHourlyContracts ?? 0
                  const limitsFound = capacity?.hourlyContractsWithLimit ?? 0

                  return (
                    <li
                      key={p.profile_id}
                      style={identityStyle(p.profile_id)}
                      className="grid gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_54px_54px_116px] sm:items-center"
                    >
                      <Link
                        href={`/inbox?view=all&profile=${p.profile_id}`}
                        className="flex min-w-0 items-center gap-2.5 text-sm transition-colors hover:text-ink"
                      >
                        <ProfileAvatar profileId={p.profile_id} label={p.profile_label} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{p.profile_label}</span>
                          <span className="tabular block text-[10.5px] text-faint">
                            {p.room_count} open chat{p.room_count === 1 ? '' : 's'}
                          </span>
                        </span>
                        {p.unread_rooms > 0 && (
                          <span className="tabular ml-auto rounded-full bg-[color:var(--identity)] px-1.5 text-[10px] font-medium text-white sm:hidden">
                            {p.unread_rooms}
                          </span>
                        )}
                      </Link>

                      <div className="grid grid-cols-3 gap-2 sm:contents">
                        <Link
                          href={`/inbox?view=all&profile=${p.profile_id}&status=active`}
                          className="rounded-[--radius-sm] bg-ok-tint px-2 py-1 text-right transition-opacity hover:opacity-75 sm:bg-transparent sm:px-0"
                        >
                          <span className="tabular block text-xs font-semibold text-ok">{active}</span>
                          <span className="text-[9.5px] text-faint sm:hidden">active</span>
                        </Link>
                        <Link
                          href={`/inbox?view=all&profile=${p.profile_id}&status=paused`}
                          className="rounded-[--radius-sm] bg-warn-tint px-2 py-1 text-right transition-opacity hover:opacity-75 sm:bg-transparent sm:px-0"
                        >
                          <span className="tabular block text-xs font-semibold text-warn">{paused}</span>
                          <span className="text-[9.5px] text-faint sm:hidden">paused</span>
                        </Link>
                        <span
                          className="text-right"
                          title={`${limitsFound} of ${hourlyCount} active hourly contract limits synced`}
                        >
                          <span className="tabular block text-xs font-semibold text-ink">
                            {weeklyHours.toLocaleString()} h/week
                          </span>
                          <span className="tabular block text-[9.5px] text-faint">
                            {hourlyCount === 0
                              ? 'no hourly contracts'
                              : `${limitsFound}/${hourlyCount} limits synced`}
                          </span>
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </Panel>

            <Panel
              title="Latest replies"
              hint="Who answered a client most recently."
              action={
                <Link href="/activity" className={buttonClass('quiet', 'sm')}>
                  All activity
                </Link>
              }
            >
              {(recent ?? []).length === 0 ? (
                <p className="text-sm text-soft">No replies sent from the portal yet.</p>
              ) : (
                <ul className="space-y-2">
                  {(recent ?? []).map((r) => (
                    <li key={r.id} className="flex items-baseline gap-2 text-sm">
                      <span className="font-medium">{r.actor_name}</span>
                      <span className="text-soft">→</span>
                      <span className="truncate text-soft">{r.room_name ?? 'a conversation'}</span>
                      <span className="tabular ml-auto shrink-0 text-[11px] text-faint">
                        {formatTime(r.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}
    </AppShell>
  )
}
