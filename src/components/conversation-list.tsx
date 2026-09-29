import Link from 'next/link'

import { ConversationRow } from '@/components/conversation-row'
import { FilterDrawer } from '@/components/filter-drawer'
import { ProfileAvatar } from '@/components/profile-avatar'
import { activeFilterCount, inboxHref, INBOX_VIEWS, WAIT_BANDS } from '@/lib/inbox-filters'
import type { InboxData } from '@/lib/inbox-data'

/**
 * The conversation column — the one part of the workspace that never collapses.
 *
 * Same component on both routes, so moving from the triage panel into a thread
 * does not reshuffle the list under the cursor. The selected row is passed in
 * rather than read from the URL because only the page knows its own params.
 */
export function ConversationList({
  data,
  selectedRoomId,
}: {
  data: InboxData
  selectedRoomId?: string
}) {
  const { filters, rooms, tabCount, canRoute } = data
  const chips = activeChips(data)

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      {/* State tabs stay compact. Profile selection gets a separately labelled
          control below, so a person's identity is never confused with whether
          the conversation needs a reply. */}
      <div className="flex shrink-0 items-center gap-1 border-b border-line pl-2 pr-2">
        <div className="flex min-w-0 flex-1 items-center gap-0.5">
          {INBOX_VIEWS.map((v) => {
            const active = v.key === filters.view
            const count = tabCount[v.key]
            return (
              <Link
                key={v.key}
                href={inboxHref(filters, { view: v.key })}
                aria-current={active ? 'page' : undefined}
                className={[
                  'flex items-baseline gap-1 whitespace-nowrap rounded-[--radius-sm] px-2 py-1.5 text-[12.5px]',
                  active ? 'bg-sunk font-semibold text-ink' : 'font-medium text-faint hover:text-soft',
                ].join(' ')}
              >
                {v.label}
                {/* Only where the number means work outstanding, and only when
                    there is any — a row of zeroes is noise. */}
                {v.countable && count > 0 && (
                  <span
                    className={`tabular text-[11px] font-semibold ${
                      v.key === 'waiting' ? 'text-stop' : 'text-faint'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </Link>
            )
          })}
        </div>

        <FilterDrawer data={data} />
      </div>

      {data.profiles.length > 0 && <ProfileSwitcher data={data} />}

      {/* What the drawer is currently doing, kept visible and removable once it
          closes. A filter you cannot see is a filter you forget you set, and then
          the inbox looks like it has lost conversations. */}
      {chips.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line bg-sunk px-3 py-2">
          {chips.map((chip) => (
            <Link
              key={chip.label}
              href={chip.clearHref}
              title={`Remove: ${chip.label}`}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface py-0.5 pl-2.5 pr-1.5 text-[11.5px] font-medium"
            >
              {chip.label}
              <span aria-hidden className="text-[12px] font-bold leading-none text-faint">
                ×
              </span>
            </Link>
          ))}
          <span className="tabular ml-auto shrink-0 pl-2 text-[11px] text-faint">
            {rooms.length} of {data.scoped.length}
          </span>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {rooms.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12.5px] text-faint">
            {emptyLine(data)}
          </p>
        ) : (
          <ul>
            {data.truncated && (
              <li className="border-b border-line bg-warn-tint px-4 py-2 text-[11.5px] text-warn">
                Showing the first {rooms.length.toLocaleString()} conversations. Counts above cover
                only these, so some waits may not be listed.
              </li>
            )}
            {rooms.map((room) => (
              <li key={room.roomId} className="border-b border-line last:border-b-0">
                <ConversationRow
                  href={inboxHref(filters, {}, `/inbox/${room.roomId}`)}
                  name={room.name}
                  topic={room.topic}
                  snippet={room.snippet}
                  unread={room.unread}
                  contractStatus={room.contractStatus}
                  profile={room.profile}
                  wait={room.wait}
                  assignee={room.assignee}
                  showCoverage={canRoute}
                  selected={room.roomId === selectedRoomId}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/**
 * Profiles are a primary inbox dimension, so they stay visible instead of
 * being hidden behind the advanced-filter drawer. The URL remains the source
 * of truth, which keeps Back/Forward navigation and shareable filtered links.
 */
function ProfileSwitcher({ data }: { data: InboxData }) {
  const { filters, profiles } = data
  const selected = profiles.find((profile) => profile.profile_id === filters.profile) ?? null
  const total = profiles.reduce((sum, profile) => sum + profile.room_count, 0)
  const selectedCount = selected?.room_count ?? total

  return (
    <div className="relative shrink-0 border-b border-line bg-sunk p-2">
      <details className="group relative">
        <summary
          aria-label="Choose an Upwork profile"
          className="flex cursor-pointer list-none items-center gap-2.5 rounded-[--radius-sm] border border-line-strong bg-surface px-2.5 py-2 transition-colors hover:border-ink [&::-webkit-details-marker]:hidden"
        >
          {selected ? (
            <ProfileAvatar
              profileId={selected.profile_id}
              label={selected.profile_label}
              size="sm"
            />
          ) : (
            <ProfileGroupIcon />
          )}

          <span className="min-w-0 flex-1">
            <span className="block text-[9px] font-semibold uppercase tracking-[0.12em] text-faint">
              Viewing profile
            </span>
            <span className="block truncate text-[12.5px] font-semibold text-ink">
              {selected?.profile_label ?? 'All profiles'}
            </span>
          </span>

          <span className="shrink-0 text-right">
            <span className="tabular block text-[11px] font-semibold text-soft">
              {selectedCount.toLocaleString()} open chat{selectedCount === 1 ? '' : 's'}
            </span>
            <span className="block text-[9.5px] text-faint">Active + paused</span>
          </span>

          <svg
            aria-hidden
            viewBox="0 0 20 20"
            className="h-3.5 w-3.5 shrink-0 fill-none stroke-current text-faint transition-transform group-open:rotate-180"
            strokeWidth="1.8"
          >
            <path d="m5 7.5 5 5 5-5" />
          </svg>
        </summary>

        <nav
          aria-label="Filter conversations by Upwork profile"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 max-h-[min(360px,55vh)] overflow-y-auto rounded-[--radius] border border-line-strong bg-surface p-1.5 shadow-lg"
        >
          <ProfileOption
            href={inboxHref(filters, { profile: null })}
            active={!filters.profile}
            label="All profiles"
            count={total}
          />
          <div className="my-1 border-t border-line" />
          {profiles.map((profile) => (
            <ProfileOption
              key={profile.profile_id}
              href={inboxHref(filters, { profile: profile.profile_id })}
              active={filters.profile === profile.profile_id}
              label={profile.profile_label}
              count={profile.room_count}
              avatar={{ id: profile.profile_id, label: profile.profile_label }}
            />
          ))}
        </nav>
      </details>
    </div>
  )
}

function ProfileOption({
  href,
  active,
  label,
  count,
  avatar,
}: {
  href: string
  active: boolean
  label: string
  count?: number
  avatar?: { id: string; label: string }
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      title={label}
      className={[
        'flex items-center gap-2.5 rounded-[--radius-sm] px-2.5 py-2 text-[12.5px] transition-colors',
        active
          ? 'bg-accent-tint font-semibold text-ink'
          : 'font-medium text-soft hover:bg-sunk hover:text-ink',
      ].join(' ')}
    >
      {avatar ? (
        <ProfileAvatar profileId={avatar.id} label={avatar.label} size="sm" />
      ) : (
        <ProfileGroupIcon />
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="tabular shrink-0 text-[10.5px] text-faint">
        {count?.toLocaleString() ?? 0} open
      </span>
      <span
        aria-hidden
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
          active ? 'bg-accent text-accent-ink' : 'text-transparent'
        }`}
      >
        ✓
      </span>
    </Link>
  )
}

function ProfileGroupIcon() {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-line-strong bg-sunk text-soft">
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="h-3.5 w-3.5 fill-none stroke-current"
        strokeWidth="1.8"
      >
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 18c.4-3.1 2.2-4.7 5.5-4.7s5.1 1.6 5.5 4.7" />
        <path d="M15.5 5.5a3 3 0 0 1 0 5.8M16 13.5c2.6.3 4.1 1.8 4.5 4.5" />
      </svg>
    </span>
  )
}

function emptyLine(data: InboxData): string {
  if (activeFilterCount(data.filters) > 0) return 'Nothing matches these filters.'
  if (data.filters.profile) return 'No active or paused conversations for this profile.'
  if (data.filters.view === 'waiting') return 'Nobody is waiting on a reply.'
  if (data.filters.view === 'unread') return 'Everything has been opened.'
  if (data.filters.view === 'mine') return 'Nothing is assigned to you yet.'
  return 'No active or paused conversations.'
}



/** One removable chip per active drawer condition. */
function activeChips(data: InboxData): { label: string; clearHref: string }[] {
  const { filters, members } = data
  if (activeFilterCount(filters) === 0) return []

  const chips: { label: string; clearHref: string }[] = []

  if (filters.wait !== null) {
    chips.push({
      label: WAIT_BANDS.find((b) => b.hours === filters.wait)?.label ?? `Over ${filters.wait}h`,
      clearHref: inboxHref(filters, { wait: null }),
    })
  }

  if (filters.assignee) {
    chips.push({
      label:
        filters.assignee === 'none'
          ? 'Nobody granted access'
          : `Assigned to ${members.find((m) => m.id === filters.assignee)?.name ?? 'someone'}`,
      clearHref: inboxHref(filters, { assignee: null }),
    })
  }

  if (filters.user) {
    chips.push({
      label: `Access: ${members.find((m) => m.id === filters.user)?.name ?? 'someone'}`,
      clearHref: inboxHref(filters, { user: null }),
    })
  }

  return chips
}
