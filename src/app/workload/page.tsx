import Link from 'next/link'
import { AppShell } from '@/components/app-shell'
import { ProjectWorkloadEditor, WorkloadSettingEditor } from '@/components/workload-editors'
import { Badge, Empty, Notice, PageHead, Panel, buttonClass, inputClass } from '@/components/ui'
import { requireCapability } from '@/lib/auth'
import { formatDateTime } from '@/lib/format'
import { istDateOf } from '@/lib/holidays'
import { ROLE_LABELS } from '@/lib/permissions'
import { createClient } from '@/lib/supabase/server'
import { waitState } from '@/lib/wait'
import { buildWorkloadProjects, summarizeWorkload } from '@/lib/workload'

// Read all pages: a partial assignment list would incorrectly report spare capacity.
async function allRows<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 500) {
    const result = await query(from, from + 499)
    if (result.error) throw new Error(result.error.message)
    rows.push(...(result.data ?? []))
    if ((result.data?.length ?? 0) < 500) return rows
  }
}

export default async function WorkloadPage({ searchParams }: {
  searchParams: Promise<{ lead?: string; member?: string; status?: string }>
}) {
  const user = await requireCapability('team:manage')
  const filters = await searchParams
  const db = await createClient()
  let data
  try {
    data = await Promise.all([
      allRows((a, b) => db.from('app_users').select('id, full_name, role, is_active').order('id').range(a, b)),
      allRows((a, b) => db.from('team_workload_settings').select('*').order('user_id').range(a, b)),
      allRows((a, b) => db.from('project_workload_plans').select('*').order('contract_id').order('user_id').range(a, b)),
      allRows((a, b) => db.from('up_contracts').select('contract_id, title, client_name, status, contract_type, weekly_hours_limit, fetched_at').order('contract_id').range(a, b)),
      allRows((a, b) => db.from('up_rooms').select('room_id, room_name, contract_id, contract_status').order('room_id').range(a, b)),
      allRows((a, b) => db.from('assignments').select('target_id, assigned_to').eq('target_type', 'room').order('id').range(a, b)),
      allRows((a, b) => db.from('v_room_wait').select('*').order('room_id').range(a, b)),
      allRows((a, b) => db.from('project_assignments').select('*').order('contract_id').range(a, b)),
    ])
  } catch {
    return <AppShell user={user}><PageHead title="Team workload" /><Notice tone="stop">Workload data could not be loaded. Refresh to try again; availability cannot be calculated until all assignments and contracts are available.</Notice></AppShell>
  }
  const [roster, settings, plans, contracts, rooms, assignments, waits, ownership] = data
  const members = roster.filter((m) => m.is_active).sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''))
  const leads = members.filter((m) => m.role === 'team_lead')
  const leadIds = new Set(leads.map((l) => l.id))
  const validSettings = settings.map((s) => ({ ...s, lead_id: s.lead_id && leadIds.has(s.lead_id) ? s.lead_id : null }))
  const { projects, unmatchedRooms } = buildWorkloadProjects(contracts, rooms, assignments, ownership)
  const settingsById = new Map(validSettings.map((s) => [s.user_id, s]))
  const assignmentsByRoom = new Map(assignments.map((a) => [a.target_id, a.assigned_to]))
  const mirroredRoomIds = new Set(rooms.map((r) => r.room_id))
  const missingRooms = assignments.filter((a) => !mirroredRoomIds.has(a.target_id))
  const unmatchedAssignees = [
    ...unmatchedRooms.map((r) => assignmentsByRoom.get(r.room_id)).filter((id): id is string => Boolean(id)),
    ...missingRooms.map((a) => a.assigned_to),
  ]
  const waitingByRoom = new Map(waits.map((w) => [w.room_id, waitState(w)]))
  const activeIds = new Set(members.map((m) => m.id))
  const unassigned = projects.filter((p) => !p.memberIds.some((id) => activeIds.has(id)))
  const summaryFor = (ids: string[]) => summarizeWorkload(ids, projects, plans, validSettings, unmatchedAssignees)
  const personal = new Map(members.map((m) => [m.id, summaryFor([m.id])]))
  const spare = members.filter((m) => personal.get(m.id)?.state === 'Capacity available')
  const overloaded = members.filter((m) => personal.get(m.id)?.state === 'Over capacity')
  const needsPlanning = members.filter((m) => personal.get(m.id)?.state === 'Needs planning')
  const visibleMembers = members.filter((m) =>
    (!filters.member || m.id === filters.member) &&
    (!filters.lead || m.id === filters.lead || settingsById.get(m.id)?.lead_id === filters.lead),
  )
  const today = istDateOf(new Date())
  const oldestContractSync = contracts.map((c) => c.fetched_at).sort()[0]

  return <AppShell user={user}>
    <PageHead title="Team workload" meta="Project ownership, weekly plans and available capacity for owners and managers.">
      <Link href="/team" className={buttonClass()}>Manage team</Link>
      <Link href="/projects" className={buttonClass('primary')}>Assign projects</Link>
    </PageHead>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Figure label="Active projects" value={projects.filter((p) => p.status === 'ACTIVE').length} hint={`${projects.filter((p) => p.status === 'PAUSED').length} paused`} />
      <Figure label="People with capacity" value={spare.length} hint="Below 70% planned utilization" />
      <Figure label="Over capacity" value={overloaded.length} hint="Known planned hours exceed capacity" />
      <Figure label="Projects without an active owner" value={unassigned.length} hint={`${needsPlanning.length} people need planning data`} />
    </div>
    <p className="my-3 text-xs text-soft">Planned hours are your weekly work estimates, including milestone work. Contract limits are billing ceilings. Paused hours are shown separately and do not consume active capacity. The 120-hour profile ceiling is separate from each person’s working capacity.</p>
    {needsPlanning.length > 0 && <Notice>Set each person’s available hours and estimate all their active projects before treating them as available for more work. Blank hours mean unknown; enter 0 only when no work is planned.</Notice>}

    <Panel className="mt-4" title="Team leads" hint="Own work is shown separately. Team totals include the lead and their reporting members; shared contracts count once.">
      {leads.length === 0 ? <p className="text-sm text-soft">No active team leads. Set roles in Team first.</p> :
        <div className="grid gap-3 lg:grid-cols-2">{leads.map((lead) => {
          const reports = members.filter((m) => settingsById.get(m.id)?.lead_id === lead.id)
          const total = summaryFor([lead.id, ...reports.map((m) => m.id)])
          const own = personal.get(lead.id)!
          return <Link key={lead.id} href={`/workload?lead=${lead.id}`} className="rounded-[--radius] border border-line p-4 hover:bg-sunk">
            <p className="font-semibold">{lead.full_name ?? 'Team lead'}</p>
            <p className="mt-1 text-xs text-soft">{reports.length} reporting members · own work: {own.active.length} active / {own.paused.length} paused · {hours(own.plannedHours)} planned h/week{own.missingEstimates ? ' + missing estimates' : ''}</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Stat label="Team projects" value={`${total.active.length} active / ${total.paused.length} paused`} />
              <Stat label="Team planned" value={`${hours(total.plannedHours)} h/week${total.missingEstimates ? ' + unknown' : ''}`} />
              <Stat label="Team available" value={total.available == null ? 'Needs planning' : `${hours(total.available)} h/week`} />
            </div>
            <p className="mt-2 text-xs text-soft">Team contract limits: {hours(total.contractLimit)} h/week · paused plan: {hours(total.pausedHours)} h/week.</p>
            <p className="mt-2 text-xs text-faint">{reports.map((m) => m.full_name).join(', ') || 'Choose reporting members in the capacity settings below.'}</p>
          </Link>
        })}</div>}
    </Panel>

    <form className="my-4 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto_auto]">
      <label className="text-xs text-soft">Team lead<select name="lead" defaultValue={filters.lead ?? ''} className={inputClass('mt-1')}><option value="">All teams</option>{leads.map((l) => <option value={l.id} key={l.id}>{l.full_name}</option>)}</select></label>
      <label className="text-xs text-soft">Member<select name="member" defaultValue={filters.member ?? ''} className={inputClass('mt-1')}><option value="">All members</option>{members.map((m) => <option value={m.id} key={m.id}>{m.full_name}</option>)}</select></label>
      <label className="text-xs text-soft">Project detail status<select name="status" defaultValue={filters.status ?? ''} className={inputClass('mt-1')}><option value="">Active + paused</option><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option></select></label>
      <button className={`${buttonClass('primary')} self-end`}>Apply</button><Link href="/workload" className={`${buttonClass()} self-end`}>Clear</Link>
    </form>
    <p className="mb-3 text-xs text-faint">Member summaries always include all their work; the status filter narrows the project details only. Overview figures above cover the whole agency.</p>

    <div className="space-y-3">{visibleMembers.map((member) => {
      const s = personal.get(member.id)!
      const memberSetting = settingsById.get(member.id)
      const lead = leads.find((l) => l.id === memberSetting?.lead_id)
      const memberRooms = new Set(assignments.filter((a) => a.assigned_to === member.id).map((a) => a.target_id))
      const waiting = [...memberRooms].map((id) => waitingByRoom.get(id)).filter((w) => w?.awaiting)
      const breached = waiting.filter((w) => w?.awaiting && w.level === 'breached').length
      const details = s.assigned.filter((p) => !['ACTIVE', 'PAUSED'].includes(filters.status ?? '') || p.status === filters.status)
      return <Panel key={member.id} title={`${member.full_name ?? 'Member'} · ${ROLE_LABELS[member.role]}`} hint={lead ? `Reports to ${lead.full_name}` : member.role === 'team_lead' ? 'Team lead · personal workload below' : 'No team lead set'}
        action={<Badge tone={s.state === 'Over capacity' ? 'stop' : s.state === 'Needs planning' ? 'warn' : s.state === 'Unavailable' ? 'neutral' : 'ok'}>{s.state}</Badge>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
          <Stat label="Projects" value={`${s.active.length} active / ${s.paused.length} paused`} />
          <Stat label="Planned active" value={`${hours(s.plannedHours)} h/week${s.missingEstimates ? ' + unknown' : ''}`} />
          <Stat label="Paused plan" value={`${hours(s.pausedHours)} h/week`} />
          <Stat label="Capacity" value={s.capacity == null ? 'Not set' : `${hours(s.capacity)} h/week`} />
          <Stat label="Available" value={s.available == null ? 'Unknown' : `${hours(s.available)} h/week`} />
          <Stat label="Utilization" value={s.utilization == null ? '—' : `${s.utilization}%`} />
          <Stat label="Replies waiting" value={`${waiting.length} / ${breached} overdue`} />
        </div>
        <p className="mt-3 text-xs text-faint">Active contract limits: {hours(s.contractLimit)} h/week{s.missingLimits > 0 ? ` · ${s.missingLimits} hourly limits unavailable` : ''}. {s.missingEstimates} active project estimates missing. {s.unknownThreads} assigned working chats have no matched contract.</p>
        {member.role === 'manager' && <p className="mt-2 text-sm text-soft">Manager oversight: {projects.filter((p) => p.managerId === member.id && p.status === 'ACTIVE').length} active / {projects.filter((p) => p.managerId === member.id && p.status === 'PAUSED').length} paused projects · {projects.filter((p) => p.managerId === member.id && !p.memberIds.includes(member.id)).length} delegated to the team. Delegated work counts against the working member’s plan, not the manager’s personal hours.</p>}
        <details className="mt-3 border-t border-line pt-3">
          <summary className="cursor-pointer text-sm font-medium">Team and capacity settings</summary>
          <WorkloadSettingEditor member={member} setting={memberSetting} leads={leads} />
        </details>
        <details className="mt-3 border-t border-line pt-3" open={Boolean(filters.member)}>
          <summary className="cursor-pointer text-sm font-medium">Projects and weekly plans ({details.length})</summary>
          {details.length === 0 && <p className="mt-3 text-xs text-soft">No projects match this view.</p>}
          <div className="mt-3 space-y-3">{details.map((p) => {
            const plan = plans.find((plan) => plan.contract_id === p.contract_id && plan.user_id === member.id)
            const roomId = p.roomIds.find((id) => memberRooms.has(id)) ?? p.roomIds[0]
            const overdue = p.status === 'ACTIVE' && plan?.due_on && plan.due_on < today
            const allocated = plans.filter((v) => v.contract_id === p.contract_id && p.memberIds.includes(v.user_id)).reduce((sum, v) => sum + Number(v.weekly_hours ?? 0), 0)
            return <div key={p.contract_id} className="rounded-[--radius-sm] border border-line bg-sunk/30 p-3">
              <div className="flex flex-wrap items-center gap-2"><Link className="text-sm font-semibold underline underline-offset-2" href={roomId ? `/inbox/${encodeURIComponent(roomId)}` : '/projects'}>{p.client_name || p.title || p.contract_id}</Link><Badge tone={p.status === 'ACTIVE' ? 'ok' : 'warn'}>{p.status === 'ACTIVE' ? 'Active' : 'Paused'}</Badge>{overdue && <Badge tone="stop">Delivery overdue</Badge>}{plan?.blocker && <Badge tone="warn">Blocked</Badge>}</div>
              <p className="mt-1 text-xs text-soft">{p.title} · {p.contract_type || 'Type unavailable'}{p.weekly_hours_limit != null ? ` · limit ${p.weekly_hours_limit} h/week` : ''}</p>
              {p.memberIds.length > 1 && <p className="mt-1 text-xs text-warn">Shared across {p.memberIds.length} assignees; enter only this person’s hours. Total plan: {hours(allocated)} h/week.</p>}
              {p.weekly_hours_limit != null && allocated > Number(p.weekly_hours_limit) && <p className="mt-1 text-xs text-stop">Combined planned hours exceed this contract’s weekly limit.</p>}
              <ProjectWorkloadEditor userId={member.id} contractId={p.contract_id} plan={plan} />
            </div>
          })}</div>
          {unmatchedRooms.filter((r) => memberRooms.has(r.room_id)).map((r) => <p className="mt-2 text-xs text-warn" key={r.room_id}><Link href={`/inbox/${encodeURIComponent(r.room_id)}`} className="underline">{r.room_name || r.room_id}</Link> · contract details unavailable; excluded from project totals.</p>)}
          {missingRooms.filter((a) => a.assigned_to === member.id).length > 0 && <p className="mt-2 text-xs text-warn">Some assigned chats are missing from the current sync. Their status is unknown, so available capacity is withheld until they are refreshed.</p>}
        </details>
      </Panel>
    })}</div>
    {visibleMembers.length === 0 && <Empty title="No members match these filters" href="/workload" cta="Show everyone" />}

    <Panel className="mt-4" title="Projects to assign" hint="Agency-wide active or paused contracts with no active member assigned to a linked chat.">
      {unassigned.length === 0 ? <p className="text-sm text-soft">Every synced project has an active owner.</p> : <details><summary className="cursor-pointer text-sm">Show {unassigned.length} projects</summary><ul className="mt-3 divide-y divide-line">{unassigned.map((p) => <li key={p.contract_id} className="py-2 text-sm">
        <span className="font-medium">{p.client_name || p.title || p.contract_id}</span> · {p.title} · {p.status === 'ACTIVE' ? 'Active' : 'Paused'}
        <Link href="/projects" className="ml-2 text-xs underline">Assign project + chats</Link>
      </li>)}</ul></details>}
    </Panel>
    <p className="mt-4 text-xs text-faint">Contract data last refreshed as early as {formatDateTime(oldestContractSync, 'not yet synced')}. Hours are planned effort, not time logged by individual employees. Update capacity for leave and other responsibilities before assigning more work.</p>
  </AppShell>
}

function hours(value: number) { return Number(value.toFixed(2)).toLocaleString('en-IN') }
function Figure({ label, value, hint }: { label: string; value: number; hint: string }) {
  return <div className="rounded-[--radius] border border-line bg-surface p-4"><p className="text-xs text-soft">{label}</p><p className="tabular mt-1 text-3xl font-semibold">{value}</p><p className="mt-1 text-xs text-faint">{hint}</p></div>
}
function Stat({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[10px] uppercase tracking-wide text-faint">{label}</p><p className="tabular mt-1 text-sm font-semibold">{value}</p></div>
}
