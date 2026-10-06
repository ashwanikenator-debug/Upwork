import type { WorkloadProject, WorkloadRoom } from './workload'

export type ProjectWithClients<T extends WorkloadProject> = T & { clientChats: { roomId: string; label: string }[] }

/** Use only exact contract/chat links from the caller's access-filtered rooms. */
export function attachProjectClients<T extends WorkloadProject>(projects: T[], rooms: WorkloadRoom[]): ProjectWithClients<T>[] {
  const byRoom = new Map(rooms.map((room) => [room.room_id, room]))
  return projects.map((project) => ({
    ...project,
    clientChats: [...new Set(project.roomIds)].flatMap((id) => {
      const room = byRoom.get(id)
      const label = room?.room_name?.trim()
      return label && room?.contract_id === project.contract_id ? [{ roomId: id, label }] : []
    }),
  }))
}

export function projectClientLabel(project: ProjectWithClients<WorkloadProject>): string {
  const labels = new Map(project.clientChats.map((chat) => [chat.label.toLocaleLowerCase(), chat.label]))
  return [...labels.values()].join(' · ') || project.client_name?.trim() || 'Client name unavailable'
}

export function matchesProjectSearch(project: ProjectWithClients<WorkloadProject>, query: string): boolean {
  const searchable = [project.title, project.client_name, project.contract_id, ...project.clientChats.map((chat) => chat.label)].join(' ').toLocaleLowerCase()
  return searchable.includes(query.trim().toLocaleLowerCase())
}
