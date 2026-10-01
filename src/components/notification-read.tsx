'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
export function NotificationRead({ id }: { id: string }) {
  const [pending,start] = useTransition()
  const [error,setError] = useState('')
  const router = useRouter()
  return <div><button disabled={pending} className="text-xs underline disabled:opacity-50" onClick={() => start(async () => {
    const { error } = await createClient().rpc('mark_portal_notification_read',{p_id:id})
    if (error) setError('Could not mark as read. Try again.')
    else { window.dispatchEvent(new Event('portal-notifications-read')); router.refresh() }
  })}>{pending ? 'Saving…' : 'Mark read'}</button>{error && <p role="alert" className="text-xs text-stop">{error}</p>}</div>
}
