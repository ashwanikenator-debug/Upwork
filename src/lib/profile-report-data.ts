import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import type { AppUser } from '@/lib/database.types'
import { attachProjectProfiles, type ProjectProfile } from '@/lib/project-profiles'
import { attachProjectClients, projectClientLabel } from '@/lib/project-clients'
import { newContractWeek, reportWeeks, verifiedWeekHours, zeroHoursEligible } from '@/lib/profile-report'

export async function canReadProfileReport(user: AppUser) {
  if (!user.is_active) return false
  if (user.role === 'owner') return true
  const db = await createClient()
  const { data, error } = await db.from('profile_report_access').select('user_id').eq('user_id', user.id).maybeSingle()
  return !error && !!data
}

export async function allRows<T>(query: (a: number, b: number) => PromiseLike<{data: T[] | null; error: unknown}>) {
  const rows: T[] = []
  for (let a = 0; ; a += 500) {
    const result = await query(a, a + 499)
    if (result.error) throw new Error('Report data is temporarily unavailable')
    rows.push(...result.data ?? [])
    if ((result.data?.length ?? 0) < 500) return rows
  }
}

/** Server-internal only. Call after report authorization, or from the authenticated sync worker. */
export async function loadProfileReport() {
  const db = createAdminClient(), now = new Date(), weeks = reportWeeks(now)
  const [profileRows, contracts, rooms, links, days, ownership, members, reporting, execution, assignments] = await Promise.all([
    allRows((a,b) => db.from('upwork_profiles').select('id,label,org_uid').is('revoked_at',null).order('id').range(a,b)),
    allRows((a,b) => db.from('up_contracts').select('*').order('contract_id').range(a,b)),
    allRows((a,b) => db.from('up_rooms').select('room_id,room_name,contract_id,contract_status').order('room_id').range(a,b)),
    allRows((a,b) => db.from('room_profiles').select('room_id,profile_id').order('room_id').order('profile_id').range(a,b)),
    allRows((a,b) => db.from('up_profile_weekly_hours_days').select('*').eq('week_start',weeks.last.start).order('profile_id').order('work_date').range(a,b)),
    allRows((a,b) => db.from('project_assignments').select('contract_id,assigned_to,manager_id').order('contract_id').range(a,b)),
    allRows((a,b) => db.from('app_users').select('id,full_name,role,is_active').eq('is_active',true).order('id').range(a,b)),
    allRows((a,b) => db.from('team_workload_settings').select('user_id,lead_id,manager_id').order('user_id').range(a,b)),
    allRows((a,b) => db.from('project_execution').select('contract_id,lead_id').order('contract_id').range(a,b)),
    allRows((a,b) => db.from('assignments').select('target_id,assigned_to').eq('target_type','room').order('id').range(a,b)),
  ])
  const profiles = profileRows as unknown as ProjectProfile[]
  const base = contracts.map((c) => ({ ...c,
    roomIds: rooms.filter((r) => r.contract_id === c.contract_id).map((r) => r.room_id),
    memberIds: ownership.some((o) => o.contract_id === c.contract_id)
      ? ownership.filter((o) => o.contract_id === c.contract_id).map((o) => o.assigned_to)
      : [...new Set(assignments.filter((a) => rooms.some((r) => r.contract_id === c.contract_id && r.room_id === a.target_id)).map((a) => a.assigned_to))],
  }))
  const mapped = attachProjectClients(attachProjectProfiles(base, contracts, links, profiles), rooms)
  const projects = mapped.map((p) => {
    const contract = contracts.find((c) => c.contract_id === p.contract_id)!
    // A shared-profile link does not establish which profile's time report is authoritative.
    const hours = p.profileIds.length === 1 ? verifiedWeekHours(days,p.profileIds[0],p.contract_id,now) : null
    return { ...p, ...contract, clientLabel: projectClientLabel(p), hours,
      newWeek: newContractWeek(contract.started_at,now), zeroHours: zeroHoursEligible(contract,hours,now) }
  })
  return { profiles: profiles.map((p) => ({ ...p, hours: verifiedWeekHours(days,p.id,undefined,now) })),
    projects, members, ownership, reporting, execution, weeks }
}

export type ProfileReportData = Awaited<ReturnType<typeof loadProfileReport>>
