import type { AppRole } from './database.types'

export type ExecutionMember = { id: string; name: string | null; role: AppRole; leadId: string | null; managerId: string | null; capacity: number; unresolved: number }
export type ExecutionProject = { id: string; title: string | null; client: string | null; status: string; billingLimit: number | null; contractType: string | null; workerId: string | null; leadId: string | null; version: number; hours: number | null; instructions: string; confirmed: boolean | null; confirmedAt: string | null; syncedAt: string | null }
export type ExecutionDashboard = { members: ExecutionMember[]; projects: ExecutionProject[] }
export type { PortalNotification } from './notifications'

export function projectExecution(projects: ExecutionProject[]) {
  const active = projects.filter((p) => p.status === 'ACTIVE')
  const confirmed = active.filter((p) => p.confirmed && p.hours != null && p.syncedAt)
  const hours = Math.round(confirmed.reduce((sum, p) => sum + Number(p.hours), 0) * 100) / 100
  const pending = active.length - confirmed.length
  return { active, paused: projects.filter((p) => p.status === 'PAUSED'), hours, pending }
}

export function memberExecution(member: ExecutionMember, projects: ExecutionProject[]) {
  const summary = projectExecution(projects.filter((p) => p.workerId === member.id))
  const { hours, pending } = summary
  const capacity = Math.min(50, Math.max(0, Number(member.capacity ?? 50)))
  return { ...summary, capacity,
    available: pending || member.unresolved > 0 ? null : Math.max(0, capacity - hours) }
}

export function leadProjects(leadId: string, members: ExecutionMember[], projects: ExecutionProject[]) {
  const team = new Set(members.filter((m) => m.role === 'team_member' && m.leadId === leadId).map((m) => m.id))
  return projects.filter((p) => p.leadId === leadId || (p.workerId != null && team.has(p.workerId)))
}
