import Link from 'next/link'
import { AppShell } from '@/components/app-shell'
import { ProjectAssignments } from '@/components/project-assignments'
import { Notice, PageHead, buttonClass } from '@/components/ui'
import { requireCapability } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { buildWorkloadProjects } from '@/lib/workload'
import { attachProjectProfiles } from '@/lib/project-profiles'
import { attachProjectClients } from '@/lib/project-clients'

async function allRows<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = []
  for (let from = 0; ; from += 500) {
    const result = await query(from, from + 499)
    if (result.error) throw new Error(result.error.message)
    rows.push(...(result.data ?? []))
    if ((result.data?.length ?? 0) < 500) return rows
  }
}

export default async function ProjectsPage() {
  const user = await requireCapability('team:manage')
  const db = await createClient()
  let data
  try {
    data = await Promise.all([
      allRows((a,b) => db.from('up_contracts').select('contract_id, org_uid, title, client_name, status, contract_type, weekly_hours_limit, fetched_at').order('contract_id').range(a,b)),
      allRows((a,b) => db.from('up_rooms').select('room_id, room_name, contract_id, contract_status').order('room_id').range(a,b)),
      allRows((a,b) => db.from('assignments').select('target_id, assigned_to').eq('target_type','room').order('id').range(a,b)),
      allRows((a,b) => db.from('project_assignments').select('*').order('contract_id').range(a,b)),
      allRows((a,b) => db.from('app_users').select('id, full_name, role, is_active').eq('is_active',true).order('id').range(a,b)),
      allRows((a,b) => db.from('v_project_profiles').select('id, label, org_uid').order('id').range(a,b)),
      allRows((a,b) => db.from('room_profiles').select('room_id, profile_id').order('room_id').order('profile_id').range(a,b)),
      allRows((a,b) => db.from('team_workload_settings').select('*').order('user_id').range(a,b)),
    ])
  } catch {
    return <AppShell user={user}><PageHead title="Projects" /><Notice tone="stop">Could not load complete project assignments. Refresh to try again.</Notice></AppShell>
  }
  const [contracts, rooms, chats, ownership, members, profiles, roomLinks, reporting] = data
  const activeIds = new Set(members.map((m) => m.id))
  const { projects } = buildWorkloadProjects(contracts, rooms, chats.filter((a) => activeIds.has(a.assigned_to)), ownership)
  projects.sort((a,b) => (a.title ?? '').localeCompare(b.title ?? ''))
  return <AppShell user={user}>
    <PageHead title="Projects" meta="Assign an active or paused contract once; its linked client chats follow automatically. Changes are recorded in Activity.">
      <Link href="/workload" className={buttonClass()}>Team workload</Link>
    </PageHead>
    <ProjectAssignments projects={attachProjectClients(attachProjectProfiles(projects, contracts, roomLinks, profiles), rooms)} profiles={profiles} members={members.sort((a,b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''))} explicitIds={ownership.map((a) => a.contract_id)} reporting={reporting} viewer={{ id: user.id, role: user.role }} />
  </AppShell>
}
