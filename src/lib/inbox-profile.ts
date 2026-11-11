export type RoomProfile = { id: string; label: string }

/** Only use profiles already returned by the access-filtered room view. */
export function selectRoomProfile(profiles: RoomProfile[], requested: string | null): RoomProfile | null {
  return (requested ? profiles.find((profile) => profile.id === requested) : profiles[0]) ?? null
}
