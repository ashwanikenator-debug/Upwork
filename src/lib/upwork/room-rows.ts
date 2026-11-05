import { normalizeContractStatus } from '../contract-status.ts'
import type { UpRoom } from '../database.types'
import type { Room } from './types'

type RoomRow = Partial<UpRoom> & Pick<UpRoom, 'room_id' | 'org_uid'>

/**
 * A room as a database row — with absent fields OMITTED, never nulled.
 *
 * This matters because Upwork drops fields without warning. On 21 Aug 2026 the
 * new list_rooms payload stopped sending `topic` and `lastVisitedDateTime`
 * altogether. Writing the mapped nulls straight into an upsert overwrote every
 * value we already held: 425 conversations lost their project title, and
 * last_visited_at went to zero across the board, which silently killed the
 * `visit_window` direction rule and pushed all inbound attribution onto the
 * turn-taking guess.
 *
 * PostgREST's upsert only updates the columns present in the payload, so leaving
 * a key out preserves what is already stored. An absent field now means "Upwork
 * did not say", not "Upwork said nothing".
 *
 * room_name, counts and the latest-story fields are always sent: those Upwork
 * does still provide, and they genuinely change.
 */

function toRoomRow(room: Room): RoomRow {
  const row: RoomRow = {
    room_id: room.roomId,
    org_uid: room.orgUid,
    room_name: room.roomName,
    num_users: room.numUsers,
    num_unread: room.numUnread,
    latest_story_id: room.latestStoryId,
    latest_story_at: room.latestStoryAt,
    latest_snippet: room.latestSnippet,
    fetched_at: new Date().toISOString(),
  }

  // Only written when Upwork actually sent them.
  if (room.topic !== null && room.topic !== undefined) row.topic = room.topic
  if (room.createdAtUpwork) row.created_at_upwork = room.createdAtUpwork
  if (room.lastVisitedAt) row.last_visited_at = room.lastVisitedAt
  if (room.contractId) row.contract_id = room.contractId
  const contractStatus = normalizeContractStatus(room.contractStatus)
  if (contractStatus) {
    row.contract_status = contractStatus
    row.contract_status_inferred = false
  }

  return row
}

/** PostgREST uses one column set for a bulk upsert. Group by present columns
 * so an omitted field in one room cannot become a null overwrite in another. */
export function roomUpsertBatches(rooms: Room[]): RoomRow[][] {
  const groups = new Map<string, RoomRow[]>()
  for (const room of rooms) {
    const row = toRoomRow(room)
    const key = Object.keys(row).sort().join('\0')
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key,group)
  }
  return [...groups.values()]
}
