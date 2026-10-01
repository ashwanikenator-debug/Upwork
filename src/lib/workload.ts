import type { AppRole } from './database.types'

export type WorkloadMember = { id: string; full_name: string | null; role: AppRole; is_active: boolean }
export type WorkloadSetting = {
  manager_id?: string | null
  user_id: string; lead_id: string | null; weekly_capacity: number | null
  updated_by?: string | null; updated_at?: string
}
export type WorkloadPlan = {
  contract_id: string; user_id: string; weekly_hours: number | null
  due_on: string | null; priority: 'normal' | 'high' | 'urgent'; blocker: string
  updated_by?: string | null; updated_at?: string
}
export type WorkloadContract = {
  contract_id: string; title: string | null; client_name: string | null
  status: string | null; contract_type: string | null; weekly_hours_limit: number | null
  fetched_at: string
}
export type WorkloadRoom = {
  room_id: string; room_name: string | null; contract_id: string | null
  contract_status: string | null
}
export type WorkloadProject = WorkloadContract & {
  managerId?: string | null
  roomIds: string[]; memberIds: string[]
}

/** Count a contract once, even when several chats or profiles reach it. */
export function buildWorkloadProjects(
  contracts: WorkloadContract[], rooms: WorkloadRoom[],
  assignments: { target_id: string; assigned_to: string }[],
  projectAssignments: { contract_id: string; assigned_to: string; manager_id?: string | null }[] = [],
): { projects: WorkloadProject[]; unmatchedRooms: WorkloadRoom[] } {
  const working = (status: string | null) => ['ACTIVE', 'PAUSED'].includes(status?.toUpperCase() ?? '')
  const knownContracts = new Map(contracts.map((c) => [c.contract_id, c]))
  const byId = new Map(contracts.filter((c) => working(c.status)).map((c) => [c.contract_id, {
    ...c, status: c.status!.toUpperCase(), roomIds: [] as string[], memberIds: [] as string[], managerId: null as string | null,
  }]))
  const owners = new Map(assignments.map((a) => [a.target_id, a.assigned_to]))
  const unmatchedRooms: WorkloadRoom[] = []
  for (const room of rooms) {
    const project = room.contract_id ? byId.get(room.contract_id) : undefined
    if (!project) {
      // A stale room status must not make an authoritatively ended contract look unresolved.
      if (room.contract_id && knownContracts.has(room.contract_id)) continue
      if (working(room.contract_status)) unmatchedRooms.push(room)
      continue
    }
    project.roomIds.push(room.room_id)
    const owner = owners.get(room.room_id)
    if (owner && !project.memberIds.includes(owner)) project.memberIds.push(owner)
  }
  for (const assignment of projectAssignments) {
    const project = byId.get(assignment.contract_id)
    if (project) { project.memberIds = [assignment.assigned_to]; project.managerId = assignment.manager_id ?? null }
  }
  return { projects: [...byId.values()], unmatchedRooms }
}

export function summarizeWorkload(
  userIds: string[], projects: WorkloadProject[], plans: WorkloadPlan[],
  settings: WorkloadSetting[], unmatchedAssignees: string[] = [],
) {
  const ids = new Set(userIds)
  const assigned = projects.filter((p) => p.memberIds.some((id) => ids.has(id)))
  const active = assigned.filter((p) => p.status === 'ACTIVE')
  const paused = assigned.filter((p) => p.status === 'PAUSED')
  const planMap = new Map(plans.map((p) => [`${p.contract_id}:${p.user_id}`, p]))
  const settingMap = new Map(settings.map((s) => [s.user_id, s]))
  let plannedHours = 0, pausedHours = 0, missingEstimates = 0
  for (const p of assigned) {
    for (const id of p.memberIds.filter((id) => ids.has(id))) {
      const estimate = planMap.get(`${p.contract_id}:${id}`)?.weekly_hours
      if (p.status === 'ACTIVE') {
        if (estimate == null) missingEstimates++
        else plannedHours += Number(estimate)
      } else if (estimate != null) pausedHours += Number(estimate)
    }
  }
  const unknownThreads = unmatchedAssignees.filter((id) => ids.has(id)).length
  const capacities = userIds.map((id) => settingMap.get(id)?.weekly_capacity)
  const capacity = capacities.every((c) => c != null)
    ? capacities.reduce<number>((sum, c) => sum + Number(c), 0) : null
  const complete = missingEstimates === 0 && unknownThreads === 0 && capacity !== null
  const available = complete ? Math.max(0, capacity! - plannedHours) : null
  const utilization = complete && capacity! > 0 ? Math.round(plannedHours / capacity! * 100) : null
  const state = capacity !== null && plannedHours > capacity ? 'Over capacity'
    : !complete ? 'Needs planning'
    : capacity === 0 ? 'Unavailable'
    : utilization! < 70 ? 'Capacity available' : 'Well allocated'
  return {
    assigned, active, paused, plannedHours, pausedHours, missingEstimates, unknownThreads,
    capacity, available, utilization, state,
    // Billing ceilings belong to contracts, so never multiply by the number of assignees.
    contractLimit: active.reduce((sum, p) => sum + Number(p.weekly_hours_limit ?? 0), 0),
    missingLimits: active.filter((p) => p.contract_type?.toUpperCase().includes('HOURLY') && p.weekly_hours_limit == null).length,
  }
}
