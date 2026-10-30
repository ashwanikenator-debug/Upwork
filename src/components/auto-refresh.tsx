'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'

/**
 * Keeps the page in step with what the background sync has pulled in.
 *
 * The sync container polls Upwork; this only re-reads the portal's own
 * database, so it costs nothing against the Upwork budget however many tabs
 * are open.
 *
 * Pauses when the tab is hidden. A laptop with the portal open on a spare
 * screen all day should not be re-rendering for nobody.
 */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter()
  const [live, setLive] = useState(true)
  const [pending,startTransition]=useTransition()

  useEffect(() => {
    function onVisibility() {
      const visible = document.visibilityState === 'visible'
      setLive(visible)
      // Catch up immediately on return rather than waiting out the interval.
      if (visible && !pending) startTransition(()=>router.refresh())
    }

    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [router, pending])

  useEffect(() => {
    if (!live || pending) return
    // Schedule after the previous render completes, never stack refreshes.
    const id = setTimeout(() => startTransition(()=>router.refresh()), seconds * 1000)
    return () => clearTimeout(id)
  }, [live, pending, seconds, router])

  return null
}
