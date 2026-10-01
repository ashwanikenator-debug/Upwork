import type { WorkloadProject } from './workload'

export type ProjectProfile = { id: string; label: string; org_uid: string }
export type ProfiledProject = WorkloadProject & { profileIds: string[] }

/** Exact room links first; a unique contract account also resolves projects without a chat. */
export function attachProjectProfiles(projects: WorkloadProject[], contracts: { contract_id: string; org_uid: string }[],
  roomLinks: { room_id: string; profile_id: string }[], profiles: ProjectProfile[]): ProfiledProject[] {
  const profileIds = new Set(profiles.map((p) => p.id))
  const orgs = new Map(contracts.map((c) => [c.contract_id, c.org_uid]))
  const links = new Map<string, Set<string>>()
  for (const link of roomLinks) {
    if (!profileIds.has(link.profile_id)) continue
    const ids = links.get(link.room_id) ?? new Set<string>()
    ids.add(link.profile_id)
    links.set(link.room_id, ids)
  }
  return projects.map((project) => {
    const ids = new Set(project.roomIds.flatMap((roomId) => [...(links.get(roomId) ?? [])]))
    if (!ids.size) {
      const matches = profiles.filter((p) => p.org_uid === orgs.get(project.contract_id))
      // Shared agency account is not evidence that every freelancer owns every project.
      if (matches.length === 1) ids.add(matches[0].id)
    }
    return { ...project, profileIds: [...ids] }
  })
}
