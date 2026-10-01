import Link from 'next/link'
import { AppShell } from '@/components/app-shell'
import { NotificationRead } from '@/components/notification-read'
import { PageHead, Notice } from '@/components/ui'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatDateTime } from '@/lib/format'

export default async function NotificationsPage({searchParams}: {searchParams:Promise<{page?:string}>}) {
  const user = await requireUser()
  const params=await searchParams
  const page=Math.max(0,Math.min(10000,Number.parseInt(params.page || '0') || 0))
  const { data,error } = await (await createClient()).from('portal_notifications').select('*').order('created_at',{ascending:false}).order('id').range(page*50,page*50+49)
  return <AppShell user={user}><PageHead title="Notifications" meta="Portal alerts only. Contract status currently refreshes about every 6 hours. Activation alerts appear when sync detects the change—not instantly at Upwork." />
    {error ? <Notice tone="stop">Could not load notifications. Refresh to try again.</Notice> : <>
      <div className="space-y-3">{data?.map((n) => <div key={n.id} className={`rounded border p-4 ${n.read_at ? 'bg-surface' : 'border-action bg-sunk'}`}>
        <p className="font-semibold">{n.kind==='activated' ? 'Project is active · TL review required' : n.kind==='review_required' ? 'A project needs your execution review' : 'Your work plan was confirmed by the TL'}</p>
        <p className="mt-1 text-xs text-soft">Contract {n.contract_id} · {formatDateTime(n.created_at)}</p>
        <p className="mt-2 text-sm text-soft">{n.kind==='plan_confirmed' ? 'Check your assignment, weekly hours and execution instructions.' : 'The TL must confirm the working member, actual weekly hours and instructions before work resumes.'}</p>
        <div className="mt-3 flex items-center gap-4"><Link className="text-sm underline" href={`/workload?project=${encodeURIComponent(n.contract_id)}#projects`}>Open project</Link>{!n.read_at && <NotificationRead id={n.id} />}</div>
      </div>)}</div>
      {!data?.length && <p className="rounded border p-5 text-sm text-soft">No notifications on this page. Existing active contracts were not sent as new alerts when this feature was enabled.</p>}
      <div className="mt-4 flex gap-4 text-sm">{page>0 && <Link href={`/notifications?page=${page-1}`} className="underline">Newer</Link>}{data?.length===50 && <Link href={`/notifications?page=${page+1}`} className="underline">Older</Link>}</div>
    </>}
  </AppShell>
}
