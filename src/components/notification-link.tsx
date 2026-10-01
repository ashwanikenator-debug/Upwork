'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

export function NotificationLink() {
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    const db = createClient()
    let live = true
    async function refresh() {
      if (document.visibilityState === 'hidden') return
      const { count, error } = await db.from('portal_notifications').select('id', { count: 'exact', head: true }).is('read_at',null)
      if (live) setCount(error ? null : count ?? 0)
    }
    void refresh()
    const timer = setInterval(() => { void refresh() },30000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('portal-notifications-read',refresh)
    return () => { live=false; clearInterval(timer); document.removeEventListener('visibilitychange',refresh); window.removeEventListener('portal-notifications-read',refresh) }
  },[])
  return <Link href="/notifications" className="flex items-center justify-between gap-2 rounded px-3 py-2 text-sm hover:bg-sunk">Notifications{count != null && count > 0 && <span aria-label={`${count} unread notifications`} className="rounded-full bg-action px-2 py-0.5 text-xs text-action-ink">{count}</span>}</Link>
}
