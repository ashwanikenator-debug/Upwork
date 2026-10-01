'use client'
import Link from 'next/link'
import { useNotifications } from './notification-provider'

export function NotificationLink() {
  const {count,error,pulse}=useNotifications()
  return <Link href="/notifications" title={error || 'Your notifications'} className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sunk">
    <span className="flex items-center gap-2"><svg className={pulse?'text-accent motion-safe:animate-pulse':''} aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>Notifications</span>
    {count!=null && count>0 && <span aria-label={`${count} unread notifications`} className="rounded-full bg-action px-2 py-0.5 text-xs text-action-ink">{count>99?'99+':count}</span>}
    {error && <span aria-label="Notifications refresh unavailable" className="text-warn">!</span>}
  </Link>
}
