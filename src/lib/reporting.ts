import type { WorkloadMember, WorkloadSetting } from './workload'

export function managerTeam(managerId: string, members: WorkloadMember[], reporting: WorkloadSetting[]) {
  const active = members.filter((member) => member.is_active)
  const settings = new Map(reporting.map((row) => [row.user_id, row]))
  const leadIds = new Set(active.filter((m) => m.role === 'team_lead' && settings.get(m.id)?.manager_id === managerId).map((m) => m.id))
  return active.filter((m) => leadIds.has(m.id) || (m.role === 'team_member' && leadIds.has(settings.get(m.id)?.lead_id ?? '')))
}
