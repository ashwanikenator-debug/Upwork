'use client'

import { useEffect, useState } from 'react'

export function InboxLoadingStatus() {
  const [slow,setSlow]=useState(false)
  useEffect(()=>{const timer=setTimeout(()=>setSlow(true),12000);return()=>clearTimeout(timer)},[])
  return <div role="status" className="fixed bottom-5 left-1/2 z-50 w-[min(90vw,420px)] -translate-x-1/2 rounded-lg border bg-surface p-4 text-sm shadow-lg">
    {slow ? <><p>Loading is taking longer than expected. Your connected profiles have not been removed.</p><button onClick={()=>window.location.reload()} className="mt-2 inline-block font-semibold text-accent underline">Try loading the inbox again</button></> : 'Loading your conversations…'}
  </div>
}
