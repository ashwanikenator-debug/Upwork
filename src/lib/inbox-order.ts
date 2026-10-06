import type { WorkingContractStatus } from './contract-status.ts'
import type { InboxView } from './inbox-filters.ts'
import { waitSortKey, type WaitState } from './wait.ts'

type Conversation = {
  roomId: string
  latestStoryAt: string | null
  contractStatus: WorkingContractStatus
  wait: WaitState
  unread: number
  mine: boolean
}

function activityTime(value: string | null): number {
  const time = value ? Date.parse(value) : NaN
  return Number.isFinite(time) ? time : -Infinity
}

/** Apply the tab after access, profile, search and contract filters. */
export function conversationsForView<T extends Conversation>(rooms: readonly T[], view: InboxView): T[] {
  return rooms.filter((room) => {
    if (view === 'waiting') return room.wait.awaiting
    if (view === 'unread') return room.unread > 0
    if (view === 'mine') return room.mine
    return true
  }).sort((a, b) => {
    // All is a message timeline, not a triage queue: even a paused or answered
    // conversation belongs first when it has the newest incoming/outgoing message.
    if (view !== 'all') {
      const byContract = Number(a.contractStatus !== 'ACTIVE') - Number(b.contractStatus !== 'ACTIVE')
      if (byContract !== 0) return byContract
      const byWait = waitSortKey(a.wait) - waitSortKey(b.wait)
      if (byWait !== 0) return byWait
    }
    const aTime = activityTime(a.latestStoryAt)
    const bTime = activityTime(b.latestStoryAt)
    if (aTime !== bTime) return aTime > bTime ? -1 : 1
    return a.roomId.localeCompare(b.roomId)
  })
}
