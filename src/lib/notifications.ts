export type NotificationKind = 'activated' | 'review_required' | 'plan_confirmed' | 'project_paused' | 'project_assigned' | 'project_removed' | 'project_review' | 'project_plan' | 'team_reporting' | 'no_hours' | 'client_message' | 'milestone_due' | 'milestone_overdue'
export type PortalNotification = {
  id: string; user_id: string; contract_id: string | null; activation_version: number | null
  room_id?: string | null
  kind: NotificationKind; created_at: string; read_at: string | null; sequence_id: number
  event_key: string | null; actor_id: string | null; title: string | null; body: string | null
  href: string | null; action_required: boolean; needs_action?: boolean
}
export type NotificationFeed = { items: PortalNotification[]; unreadCount: number; actionCount: number; latestSequence: number; hasMore: boolean }
export const EMPTY_FEED: NotificationFeed = {items:[],unreadCount:0,actionCount:0,latestSequence:0,hasMore:false}
export function notificationTitle(n: PortalNotification) {
  return n.title || (n.kind==='activated' ? 'Project is active · TL review needed' : n.kind==='review_required' ? 'Project needs an execution review' : 'Work plan confirmed')
}
export function notificationHref(n: PortalNotification) {
  if (n.kind === 'client_message' && n.room_id) return `/inbox/${encodeURIComponent(n.room_id)}`
  if (n.contract_id) return `/workload?project=${encodeURIComponent(n.contract_id)}#projects`
  return n.href && (n.href==='/notifications' || /^\/team\?member=[0-9a-f-]{36}$/i.test(n.href)) ? n.href : '/workload'
}
export function newUnreadAlerts(feed: NotificationFeed, through: number) {
  return feed.items.filter((n)=>n.sequence_id>through && !n.read_at)
}
export function readWatermark(raw: string | null): number | null {
  if (raw===null || raw.trim()==='') return null
  const n=Number(raw)
  return Number.isSafeInteger(n) && n>=0 ? n : null
}
