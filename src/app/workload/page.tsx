import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AppShell } from '@/components/app-shell'
import { ExecutionEditor } from '@/components/execution-editor'
import { TeamProjectOverview } from '@/components/team-project-overview'
import { teamProjectRows, type OverviewRoom, type OverviewAssignment } from '@/lib/team-project-overview'
import { HourRecommendation } from '@/components/hour-recommendation'
import { Badge, Notice, PageHead, buttonClass } from '@/components/ui'
import { requireUser, can } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { leadProjects, managerProjects, managerTeam, memberExecution, projectExecution, type ExecutionAssignment, type ExecutionDashboard } from '@/lib/execution'
import { formatDateTime } from '@/lib/format'

export default async function WorkloadPage({ searchParams }: { searchParams: Promise<{ manager?: string; lead?: string; member?: string; project?: string; status?: string; review?: string }> }) {
  const user = await requireUser()
  if (!['owner','manager','team_lead','team_member'].includes(user.role)) redirect('/?error=forbidden')
  const filters = await searchParams
  const db = await createClient()
  const { data, error } = await db.rpc('execution_dashboard')
  if (error || !data) return <AppShell user={user}><PageHead title="Project execution" /><Notice tone="stop">Could not load complete workload data. Refresh before planning work.</Notice></AppShell>
  const { members, projects } = data as ExecutionDashboard
  const staff = can(user, 'team:manage')
  const assignments: ExecutionAssignment[] = []
  const overviewRooms: OverviewRoom[] = []
  const overviewAssignments: OverviewAssignment[] = []
  let overviewError = false
  if (staff) {
    for (let from = 0; ; from += 500) {
      const result = await db.from('project_assignments').select('contract_id,manager_id').order('contract_id').range(from,from+499)
      if (result.error || !result.data) return <AppShell user={user}><PageHead title="Team execution" /><Notice tone="stop">Could not load complete manager assignments. Refresh to try again.</Notice></AppShell>
      assignments.push(...result.data)
      if (result.data.length < 500) break
    }
    for (let from=0;;from+=500) {
      const result=await db.from('up_rooms').select('room_id,room_name,contract_id,contract_status').in('contract_status',['ACTIVE','PAUSED']).order('room_id').range(from,from+499)
      if(result.error||!result.data){overviewError=true;break}
      overviewRooms.push(...result.data)
      if(result.data.length<500)break
    }
    for (let from=0;;from+=500) {
      const result=await db.from('assignments').select('target_id,assigned_to,lead_id').eq('target_type','room').order('id').range(from,from+499)
      if(result.error||!result.data){overviewError=true;break}
      overviewAssignments.push(...result.data)
      if(result.data.length<500)break
    }
  }
  const managers = staff ? members.filter((m) => m.role === 'manager') : []
  const managerId = staff ? filters.manager : undefined
  const managerPortfolio = managerId ? managerProjects(managerId,members,projects,assignments) : null
  const managerProjectIds = managerPortfolio ? new Set(managerPortfolio.map((p) => p.id)) : null
  const managerRoster = managerId ? managerTeam(managerId,members) : null
  const managerLeadIds = managerRoster ? new Set([...managerRoster.leads.map((m) => m.id),...(managerPortfolio ?? []).map((p) => p.leadId)]) : null
  const managerWorkerIds = managerRoster ? new Set([...managerRoster.workers.map((m) => m.id),...(managerPortfolio ?? []).map((p) => p.workerId)]) : null
  const leads = members.filter((m) => m.role === 'team_lead')
  const workers = members.filter((m) => m.role === 'team_member')
  const byId = new Map(members.map((m) => [m.id,m]))
  const name = (id: string | null) => id ? byId.get(id)?.name || 'Outside current roster' : 'Not assigned'
  const active = projects.filter((p) => p.status === 'ACTIVE')
  const pending = active.filter((p) => !p.confirmed || !p.syncedAt)
  const selectedTeam = filters.lead ? new Set(leadProjects(filters.lead,members,projects).map((p) => p.id)) : null
  const scope = new URLSearchParams()
  if (managerId) scope.set('manager',managerId)
  if (filters.lead) scope.set('lead',filters.lead)
  if (filters.member) scope.set('member',filters.member)
  const scopeLink = (extra: string) => `/workload?${scope.toString()}${extra}#projects`
  const shownWorkers = workers.filter((m) => (!managerWorkerIds || managerWorkerIds.has(m.id)) && (!filters.lead || m.leadId === filters.lead) && (!filters.member || m.id === filters.member))
  const visible = projects.filter((p) => (!filters.project || p.id === filters.project) && (!filters.member || p.workerId === filters.member)
    && (!managerProjectIds || managerProjectIds.has(p.id)) && (!selectedTeam || selectedTeam.has(p.id)) && (filters.project || p.status === (filters.status === 'PAUSED' ? 'PAUSED' : 'ACTIVE'))
    && (filters.review !== '1' || !p.confirmed || !p.syncedAt))
  return <AppShell user={user}>
    <PageHead title={user.role === 'team_member' ? 'My projects' : 'Team execution'} meta="Members do the work. Team leads confirm hours, give instructions and oversee delivery.">
      <Link href="/notifications" className={buttonClass()}>Notifications</Link>
      {staff && <Link href="/team" className={buttonClass()}>Manage team</Link>}
    </PageHead>
    <div className="grid gap-3 sm:grid-cols-3">
      <Link href="/workload" className="rounded border bg-surface p-4"><p className="text-xs text-soft">Active projects</p><p className="mt-1 text-3xl font-semibold">{active.length}</p><p className="text-xs text-soft">Click to see projects</p></Link>
      <Link href="/workload?review=1" className="rounded border bg-surface p-4"><p className="text-xs text-soft">TL review pending</p><p className="mt-1 text-3xl font-semibold">{pending.length}</p><p className="text-xs text-soft">Confirm member, hours and instructions</p></Link>
      <Link href="/workload?status=PAUSED" className="rounded border bg-surface p-4"><p className="text-xs text-soft">Paused · no active workload</p><p className="mt-1 text-3xl font-semibold">{projects.filter((p) => p.status === 'PAUSED').length}</p><p className="text-xs text-soft">Resume triggers a new TL review</p></Link>
    </div>
    <p className="my-4 text-sm text-soft">Assigned hours are totals, not an assignment limit. Upwork billing limits remain separate. Projects awaiting TL confirmation are shown as planning pending, not zero work.</p>
    {staff && (overviewError ? <Notice tone="stop">Could not load all chat assignments. Refresh before relying on the project overview.</Notice> : <TeamProjectOverview key={`${filters.lead}:${filters.member}`} rows={teamProjectRows(projects,members,overviewRooms,overviewAssignments)} members={members} initialLead={filters.lead} initialMember={filters.member} />)}
    <details open={!staff} className="my-4"><summary className="cursor-pointer font-semibold">Team and member hour summaries</summary>
    {staff && managers.length > 0 && <section className="my-5">
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="font-semibold">Managers · assigned project hours</h2>{managerId && <Link href="/workload" className="text-xs underline">Show all teams</Link>}</div>
      <p className="mb-3 text-xs text-soft">Includes reporting teams and projects where the manager retains responsibility. Each project counts once per manager; shared oversight totals should not be added together.</p>
      <div className="grid gap-3 sm:grid-cols-2">{managers.map((manager) => {
        const team = managerTeam(manager.id,members)
        const summary = projectExecution(managerProjects(manager.id,members,projects,assignments))
        return <Link key={manager.id} href={`/workload?manager=${manager.id}#projects`} className={`rounded border bg-surface p-4 ${managerId === manager.id ? 'border-action' : ''}`}>
          <p className="font-semibold">{manager.name}</p>
          <p className="mt-1 text-sm">{summary.active.length} active projects · {team.leads.length} team leads · {team.workers.length} team members</p>
          <p className="mt-3 text-xs text-soft">Assigned team hours · confirmed active work</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{summary.hours} <span className="text-sm font-normal text-soft">h/week</span></p>
          <p className={`mt-1 text-xs ${summary.pending ? 'text-warn' : 'text-soft'}`}>{summary.pending ? `Planning pending · ${summary.pending} active projects not included in hours` : summary.active.length ? 'All active project hours confirmed' : 'No active projects'} · {summary.paused.length} paused</p>
          <p className="mt-2 text-xs text-soft">View assigned projects. Team total, not personal hours, hours logged on Upwork or client billing limits. Paused work excluded.</p>
        </Link>
      })}</div>
    </section>}
    {user.role !== 'team_member' && leads.length > 0 && <section className="my-5"><h2 className="mb-3 font-semibold">Team leads · execution oversight</h2>
      <div className="grid gap-3 sm:grid-cols-2">{leads.filter((lead) => !managerLeadIds || managerLeadIds.has(lead.id)).map((lead) => {
        const team = leadProjects(lead.id,members,projects)
        const summary = projectExecution(team)
        return <Link key={lead.id} href={`/workload?lead=${lead.id}#projects`} className={`rounded border bg-surface p-4 ${filters.lead === lead.id ? 'border-action' : ''}`}>
          <p className="font-semibold">{lead.name}</p>
          <p className="mt-1 text-sm">{summary.active.length} active projects · {workers.filter((m) => m.leadId === lead.id).length} team members</p>
          <p className="mt-3 text-xs text-soft">Assigned team hours · confirmed active work</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{summary.hours} <span className="text-sm font-normal text-soft">h/week</span></p>
          <p className={`mt-1 text-xs ${summary.pending ? 'text-warn' : 'text-soft'}`}>{summary.pending ? `Planning pending · ${summary.pending} active projects not included in hours` : 'All active project hours confirmed'} · {summary.paused.length} paused</p>
          <p className="mt-2 text-xs text-soft">View team projects and hours. Team total, not the TL’s personal hours or client billing limits. Paused work excluded.</p>
        </Link>
      })}</div>
    </section>}
    <section className="my-5"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Working members</h2>{(managerId || filters.lead || filters.member) && <Link href="/workload" className="text-xs underline">Show all</Link>}</div>
      {managerId && <p className="mb-3 text-xs text-soft">Team lead and member cards show their full workloads. The project list below is limited to this manager’s portfolio.</p>}
      <div className="grid gap-3 sm:grid-cols-2">{shownWorkers.map((member) => {
        const s = memberExecution(member,projects)
        return <div key={member.id} className="rounded border bg-surface p-4">
          <Link href={`/workload?member=${member.id}#projects`} className="block"><p className="font-semibold">{member.name}</p>
            <p className="mt-1 text-sm underline">{s.active.length} active projects · {s.paused.length} paused</p>
            <p className="mt-3 text-lg font-semibold">{s.hours} assigned hours / week</p>
            <p className={`text-sm ${s.pending || member.unresolved ? 'text-warn' : 'text-soft'}`}>{s.pending || member.unresolved ? `Planning pending · ${s.pending} reviews${member.unresolved ? ' · some chat links need sync' : ''}` : 'All active work hours confirmed · no assignment cap'}</p>
          </Link>
          <p className="mt-2 text-xs text-soft">Team lead: {name(member.leadId)}</p>
        </div>
      })}</div>
      {!shownWorkers.length && <p className="rounded border p-4 text-sm text-soft">No team members in this view. Set reporting relationships in Team first.</p>}
    </section>
    </details>
    <section id="projects" className="scroll-mt-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{filters.project ? 'Selected project' : filters.status === 'PAUSED' ? 'Paused projects' : filters.review === '1' ? 'TL review pending' : 'Active projects'} ({visible.length})</h2>
        <div className="flex gap-3 text-xs"><Link className="underline" href={scopeLink('')}>Active</Link><Link className="underline" href={scopeLink('&status=PAUSED')}>Paused</Link><Link className="underline" href={scopeLink('&review=1')}>Pending review</Link></div>
      </div>
      {(managerId || filters.lead || filters.member) && <p className="mb-3 text-sm text-soft">Showing projects for {name(filters.member || filters.lead || managerId || null)}</p>}
      <div className="space-y-3">{visible.map((p) => <details key={`${p.id}:${p.version}:${p.confirmedAt}:${p.leadId}:${p.workerId}`} open={Boolean(filters.project)} className="rounded border bg-surface p-4">
        <summary className="cursor-pointer"><span className="font-semibold">{p.client || p.title || p.id}</span><span className="ml-3 inline-flex"><Badge tone={p.status === 'PAUSED' ? 'neutral' : p.confirmed && p.syncedAt ? 'ok' : 'warn'}>{p.status === 'PAUSED' ? 'Paused' : p.confirmed && p.syncedAt ? 'TL confirmed' : 'TL review pending'}</Badge></span>
          <p className="mt-1 text-sm text-soft">Member: {name(p.workerId)} · TL: {name(p.leadId)}{p.status === 'ACTIVE' && p.confirmed && p.syncedAt ? ` · ${p.hours} work h/week` : ''}</p>
        </summary>
        <p className="mt-3 text-sm">{p.title}</p><p className="mt-1 text-xs text-soft">Contract {p.id} · {p.contractType || 'Type unknown'} · Client billing limit: {p.billingLimit == null ? 'unavailable' : `${p.billingLimit} h/week`} (not assigned work hours)</p>
        {p.instructions && <div className="mt-3 whitespace-pre-wrap rounded bg-sunk p-3 text-sm"><p className="mb-1 font-medium">{p.confirmed && p.status === 'ACTIVE' ? 'TL instructions' : 'Previous instructions · need review'}</p>{p.instructions}</div>}
        {p.confirmedAt && <p className="mt-2 text-xs text-faint">Last confirmation: {formatDateTime(p.confirmedAt)}</p>}
        {user.role === 'team_lead' && p.leadId === user.id && p.status === 'ACTIVE' && /HOURLY/i.test(p.contractType ?? '') && <HourRecommendation contract={p.id} limit={p.billingLimit}/>}
        {!p.syncedAt ? <p className="mt-3 text-sm text-warn">Contract details need syncing. Confirmation is unavailable until refreshed.</p>
          : p.status === 'PAUSED' ? <p className="mt-3 text-sm text-soft">No active work is allocated while paused. When sync detects reactivation, the team receives a portal alert and the TL must confirm a fresh plan.</p>
          : user.role === 'team_lead' && p.leadId === user.id ? <ExecutionEditor project={p} members={workers.filter((m) => m.leadId === user.id)} canConfirm />
          : staff ? <ExecutionEditor project={p} members={leads} canConfirm={false} />
          : <p className="mt-3 text-xs text-soft">{p.confirmed ? 'Follow your TL’s confirmed plan. Contact them for changes.' : 'Wait for the responsible team lead to confirm the plan.'}</p>}
      </details>)}</div>
      {!visible.length && <p className="rounded border p-4 text-sm text-soft">No projects in this view.</p>}
    </section>
  </AppShell>
}
