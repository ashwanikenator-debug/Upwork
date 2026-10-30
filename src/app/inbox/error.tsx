'use client'

import { buttonClass } from '@/components/ui'
import { useRouter } from 'next/navigation'

export default function InboxError({reset}: {reset:()=>void}) {
  const router = useRouter()
  return <main className="mx-auto max-w-xl space-y-4 p-8" role="alert">
    <h1 className="text-xl font-semibold">Conversations could not be loaded</h1>
    <p>The data service did not finish the request. This does not mean your Upwork profiles were disconnected.</p>
    <button className={buttonClass('primary')} onClick={reset}>Try again</button>
    <button className="ml-4 underline" onClick={()=>router.push('/inbox')}>Open inbox</button>
  </main>
}
