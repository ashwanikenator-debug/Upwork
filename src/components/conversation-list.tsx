import Link from 'next/link'

import { ConversationRow } from '@/components/conversation-row'
import { FilterDrawer } from '@/components/filter-drawer'
import { ProfileSwitcher } from '@/components/profile-switcher'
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
  if (data.loadError) return <div role="alert" className="p-5 text-sm"><p>Conversation list could not be loaded. Your access has not changed.</p><Link href="/inbox" className="mt-3 inline-block underline">Retry inbox</Link></div>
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

      {data.profiles.length > 0 && (
        <ProfileSwitcher filters={data.filters} profiles={data.profiles} />
      )}

      <ConversationTools data={data} />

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

function emptyLine(data: InboxData): string {
  if (data.filters.query) {
    return `No client matches “${data.filters.query}”.`
  }
  if (data.filters.contractStatus === 'ACTIVE') return 'No active conversations match.'
  if (data.filters.contractStatus === 'PAUSED') return 'No paused conversations match.'
  if (activeFilterCount(data.filters) > 0) return 'Nothing matches these filters.'
  if (data.filters.view === 'waiting') return 'Nobody is waiting on a reply.'
  if (data.filters.view === 'unread') return 'Everything has been opened.'
  if (data.filters.view === 'mine') return 'Nothing is assigned to you yet.'
  if (data.filters.profile) return 'No active or paused conversations for this profile.'
  return 'No active or paused conversations.'
}

function ConversationTools({ data }: { data: InboxData }) {
  const { filters, statusCount, rooms } = data
  const statusTotal = statusCount.ACTIVE + statusCount.PAUSED

  return (
    <div className="shrink-0 border-b border-line bg-surface px-2 py-2">
      <form action="/inbox" method="get" className="flex items-center gap-1.5">
        {/* Client search is across the complete active + paused estate, not just
            the default Pending replies tab. Advanced filters remain intact. */}
        <input type="hidden" name="view" value="all" />
        {filters.profile && <input type="hidden" name="profile" value={filters.profile} />}
        {filters.user && <input type="hidden" name="user" value={filters.user} />}
        {filters.wait !== null && <input type="hidden" name="wait" value={filters.wait} />}
        {filters.assignee && <input type="hidden" name="assignee" value={filters.assignee} />}
        {filters.contractStatus && (
          <input type="hidden" name="status" value={filters.contractStatus.toLowerCase()} />
        )}

        <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-[--radius-sm] border border-line-strong bg-sunk px-2.5 py-1.5 focus-within:border-ink">
          <SearchIcon />
          <input
            type="search"
            name="q"
            defaultValue={filters.query ?? ''}
            placeholder="Search client name"
            aria-label="Search conversations by client name"
            className="min-w-0 flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-faint"
          />
        </label>
        <button
          type="submit"
          className="rounded-[--radius-sm] bg-action px-2.5 py-1.5 text-[11.5px] font-semibold text-action-ink transition-opacity hover:opacity-85"
        >
          Search
        </button>
        {filters.query && (
          <Link
            href={inboxHref(filters, { query: null })}
            aria-label="Clear client search"
            title="Clear search"
            className="flex h-[29px] w-[29px] shrink-0 items-center justify-center rounded-[--radius-sm] border border-line text-faint hover:bg-sunk hover:text-ink"
          >
            ×
          </Link>
        )}
      </form>

      <nav aria-label="Filter conversations by contract status" className="mt-2 flex gap-1">
        <StatusOption
          href={inboxHref(filters, { contractStatus: null, view: 'all' })}
          active={filters.contractStatus === null}
          label="All"
          count={statusTotal}
        />
        <StatusOption
          href={inboxHref(filters, { contractStatus: 'ACTIVE', view: 'all' })}
          active={filters.contractStatus === 'ACTIVE'}
          label="Active"
          count={statusCount.ACTIVE}
        />
        <StatusOption
          href={inboxHref(filters, { contractStatus: 'PAUSED', view: 'all' })}
          active={filters.contractStatus === 'PAUSED'}
          label="Paused"
          count={statusCount.PAUSED}
        />
        {filters.query && (
          <span className="tabular ml-auto self-center text-[10.5px] text-faint">
            {rooms.length} found
          </span>
        )}
      </nav>
    </div>
  )
}

function StatusOption({
  href,
  active,
  label,
  count,
}: {
  href: string
  active: boolean
  label: string
  count: number
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={[
        'flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors',
        active
          ? 'border-ink bg-ink text-paper'
          : 'border-line-strong text-soft hover:bg-sunk hover:text-ink',
      ].join(' ')}
    >
      {label}
      <span className={`tabular ${active ? 'text-paper/70' : 'text-faint'}`}>{count}</span>
    </Link>
  )
}

function SearchIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-3.5 w-3.5 shrink-0 fill-none stroke-current text-faint"
      strokeWidth="1.8"
    >
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </svg>
  )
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
