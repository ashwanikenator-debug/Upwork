export type ProfileCapacity = {
  activeContracts: number
  pausedContracts: number
  activeHourlyContracts: number
  hourlyContractsWithLimit: number
  weeklyHoursAvailable: number
}

type RoomProfile = { room_id: string; profile_id: string }
type RoomContract = {
  room_id: string
  contract_id: string
  status: string | null
  contract_type: string | null
  weekly_hours_limit: number | null
}

const EMPTY = (): ProfileCapacity => ({
  activeContracts: 0,
  pausedContracts: 0,
  activeHourlyContracts: 0,
  hourlyContractsWithLimit: 0,
  weeklyHoursAvailable: 0,
})

/**
 * Roll conversation-linked contracts up to each connected profile.
 *
 * One Upwork contract can surface in more than one chat room, so the
 * profile/contract pair is deduplicated before counting or summing. Without
 * that guard, a second room for the same client would invent both a contract
 * and another copy of its weekly capacity.
 */
export function profileCapacity(
  profileIds: string[],
  roomProfiles: RoomProfile[],
  roomContracts: RoomContract[],
): Map<string, ProfileCapacity> {
  const result = new Map(profileIds.map((id) => [id, EMPTY()] as const))
  const profilesByRoom = new Map<string, Set<string>>()

  for (const row of roomProfiles) {
    const set = profilesByRoom.get(row.room_id) ?? new Set<string>()
    set.add(row.profile_id)
    profilesByRoom.set(row.room_id, set)
  }

  const seen = new Set<string>()
  for (const contract of roomContracts) {
    for (const profileId of profilesByRoom.get(contract.room_id) ?? []) {
      const key = `${profileId}:${contract.contract_id}`
      if (seen.has(key)) continue
      seen.add(key)

      const capacity = result.get(profileId) ?? EMPTY()
      result.set(profileId, capacity)

      const status = contract.status?.trim().toUpperCase()
      if (status === 'PAUSED') {
        capacity.pausedContracts++
        continue
      }
      if (status !== 'ACTIVE') continue

      capacity.activeContracts++
      const hourly = contract.contract_type?.toUpperCase().includes('HOURLY') ?? false
      if (!hourly) continue

      capacity.activeHourlyContracts++
      if (contract.weekly_hours_limit !== null) {
        capacity.hourlyContractsWithLimit++
        capacity.weeklyHoursAvailable += contract.weekly_hours_limit
      }
    }
  }

  return result
}
