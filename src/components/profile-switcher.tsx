'use client'

import Link from 'next/link'
import { useState } from 'react'

import { ProfileAvatar } from '@/components/profile-avatar'
import { inboxHref, type InboxFilters } from '@/lib/inbox-filters'

type ProfileCount = {
  profile_id: string
  profile_label: string
  room_count: number
}

export function ProfileSwitcher({
  filters,
  profiles,
}: {
  filters: InboxFilters
  profiles: ProfileCount[]
}) {
  const [open, setOpen] = useState(false)
  const selected = profiles.find((profile) => profile.profile_id === filters.profile) ?? null
  const total = profiles.reduce((sum, profile) => sum + profile.room_count, 0)
  const selectedCount = selected?.room_count ?? total

  return (
    <div className="relative shrink-0 border-b border-line bg-sunk p-2">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Choose an Upwork profile"
        className="flex w-full items-center gap-2.5 rounded-[--radius-sm] border border-line-strong bg-surface px-2.5 py-2 text-left transition-colors hover:border-ink"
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
          className={`h-3.5 w-3.5 shrink-0 fill-none stroke-current text-faint transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          strokeWidth="1.8"
        >
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Close profile menu"
            className="fixed inset-0 z-30 cursor-default"
            onClick={() => setOpen(false)}
          />
          <nav
            aria-label="Filter conversations by Upwork profile"
            className="absolute left-2 right-2 top-[calc(100%+4px)] z-40 max-h-[min(360px,55vh)] overflow-y-auto rounded-[--radius] border border-line-strong bg-surface p-1.5 shadow-lg"
          >
            <ProfileOption
              href={inboxHref(filters, { profile: null, view: 'all' })}
              active={!filters.profile}
              label="All profiles"
              count={total}
              onSelect={() => setOpen(false)}
            />
            <div className="my-1 border-t border-line" />
            {profiles.map((profile) => (
              <ProfileOption
                key={profile.profile_id}
                href={inboxHref(filters, { profile: profile.profile_id, view: 'all' })}
                active={filters.profile === profile.profile_id}
                label={profile.profile_label}
                count={profile.room_count}
                avatar={{ id: profile.profile_id, label: profile.profile_label }}
                onSelect={() => setOpen(false)}
              />
            ))}
          </nav>
        </>
      )}
    </div>
  )
}

function ProfileOption({
  href,
  active,
  label,
  count,
  avatar,
  onSelect,
}: {
  href: string
  active: boolean
  label: string
  count: number
  avatar?: { id: string; label: string }
  onSelect: () => void
}) {
  return (
    <Link
      prefetch={false}
      href={href}
      onClick={onSelect}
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
        {count.toLocaleString()} open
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
