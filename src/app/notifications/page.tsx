import Link from 'next/link'
import { AppShell } from '@/components/app-shell'
import { NotificationRead } from '@/components/notification-read'
import { NotificationSoundControl } from '@/components/notification-provider'
import { AutoRefresh } from '@/components/auto-refresh'
import { PageHead, Notice } from '@/components/ui'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { formatDateTime } from '@/lib/format'
import { EMPTY_FEED, notificationHref, notificationTitle } from '@/lib/notifications'

export default async function NotificationsPage({searchParams}: {searchParams:Promise<{page?:string;filter?:string}>}) {
  const user=await requireUser(), params=await searchParams
  const page=Math.max(0,Math.min(10000,Number.parseInt(params.page || '0') || 0))
  const filter=params.filter==='unread' || params.filter==='action' ? params.filter : 'all'
  const {data,error}=await (await createClient()).rpc('portal_notification_feed',{p_filter:filter,p_page:page,p_limit:30})
  const feed=data ?? EMPTY_FEED
  const href=(nextPage:number,nextFilter=filter)=>`/notifications?filter=${nextFilter}&page=${nextPage}`
  return <AppShell user={user}>
    <AutoRefresh seconds={30} />
    <div className="mb-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]"><PageHead title="Notifications" meta="Team changes, project assignments and work that needs your attention." /><NotificationSoundControl /></div>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Notification filters" className="flex flex-wrap gap-2">
        {([{key:'all',label:'All'},{key:'unread',label:`Unread (${feed.unreadCount})`},{key:'action',label:`Action required (${feed.actionCount} projects)`}] as const).map((tab)=>
          <Link key={tab.key} aria-current={filter===tab.key?'page':undefined} href={href(0,tab.key)} className={`rounded-full border px-4 py-2 text-sm font-medium ${filter===tab.key?'border-accent bg-accent-tint text-accent':'bg-surface text-soft'}`}>{tab.label}</Link>)}
      </nav>
      {!error && feed.unreadCount>0 && <NotificationRead through={feed.latestSequence} />}
    </div>
    <p className="mb-4 text-sm text-soft">Reading an alert does not complete a task. TL review stays pending until the current work plan is confirmed.</p>
    {error ? <Notice tone="stop">Could not load notifications. Refresh to try again.</Notice> : <>
      <div className="space-y-3">{feed.items.map((n)=><article key={n.id} className={`rounded-xl border bg-surface p-4 sm:p-5 ${n.read_at?'':'border-l-4 border-l-accent'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{notificationTitle(n)}</h2>
          <span className="text-xs text-soft">{formatDateTime(n.created_at)}</span></div>
        <p className="mt-2 text-sm leading-relaxed text-soft">{n.body || `Contract ${n.contract_id} · Check your current assignment and execution plan.`}</p>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          {n.needs_action && <span className="rounded-full bg-warn-tint px-2.5 py-1 text-xs font-medium text-warn">Action required</span>}
          <Link href={notificationHref(n)} className="text-sm font-semibold text-accent">{n.needs_action?'Review project →':n.contract_id?'Open project →':'View team details →'}</Link>
          {!n.read_at ? <NotificationRead id={n.id} /> : <span className="text-xs text-soft">Read</span>}
        </div>
      </article>)}</div>
      {!feed.items.length && <div className="rounded-xl border bg-surface p-8 text-center"><h2 className="font-semibold">{filter==='action'?'No actions waiting':filter==='unread'?'You’re all caught up':'No notifications on this page'}</h2><p className="mt-2 text-sm text-soft">New events appear here. Existing assignments are not announced again when this feature is enabled.</p></div>}
      <div className="mt-5 flex gap-4 text-sm">{page>0 && <Link href={href(page-1)} className="underline">Newer</Link>}{feed.hasMore && <Link href={href(page+1)} className="underline">Older</Link>}</div>
    </>}
    <p className="mt-6 text-xs leading-relaxed text-soft">Portal assignment alerts refresh about every 15 seconds while the page is visible. Upwork contract status currently syncs about every 6 hours; pause/active alerts follow detection, not the instant of change. No WhatsApp messages are sent.</p>
  </AppShell>
}
