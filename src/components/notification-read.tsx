'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
export function NotificationRead({ id, through }: { id?: string; through?: number }) {
  const [pending,start] = useTransition()
  const [error,setError] = useState('')
  const router = useRouter()
  return <div><button disabled={pending} className="text-xs underline disabled:opacity-50" onClick={() => start(async () => {
    setError('')
    try {
      const db=createClient()
      const { error } = id ? await db.rpc('mark_portal_notification_read',{p_id:id}) : await db.rpc('mark_all_portal_notifications_read',{p_through:through ?? 0})
      if (error) setError('Could not mark as read. Try again.')
      else { window.dispatchEvent(new Event('portal-notifications-read')); router.refresh() }
    } catch {setError('Connection failed. Try again.')}
  })}>{pending ? 'Saving…' : id ? 'Mark read' : 'Mark all as read'}</button>{error && <p role="alert" className="text-xs text-stop">{error}</p>}</div>
}
