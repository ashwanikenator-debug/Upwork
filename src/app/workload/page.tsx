import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AppShell } from '@/components/app-shell'
import { ExecutionEditor } from '@/components/execution-editor'
import { WorkloadSettingEditor } from '@/components/workload-editors'
import { Badge, Notice, PageHead, buttonClass } from '@/components/ui'
import { requireUser, can } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { leadProjects, memberExecution, projectExecution, type ExecutionDashboard } from '@/lib/execution'
import { formatDateTime } from '@/lib/format'

export default async function WorkloadPage({ searchParams }: { searchParams: Promise<{ lead?: string; member?: string; project?: string; status?: string; review?: string }> }) {
  const user = await requireUser()
  if (!['owner','manager','team_lead','team_member'].includes(user.role)) redirect('/?error=forbidden')
  const filters = await searchParams
  const { data, error } = await (await createClient()).rpc('execution_dashboard')
  if (error || !data) return <AppShell user={user}><PageHead title="Project execution" /><Notice tone="stop">Could not load complete workload data. Refresh before planning work.</Notice></AppShell>
  const { members, projects } = data as ExecutionDashboard
  const staff = can(user, 'team:manage')
  const leads = members.filter((m) => m.role === 'team_lead')
  const workers = members.filter((m) => m.role === 'team_member')
  const byId = new Map(members.map((m) => [m.id,m]))
  const name = (id: string | null) => id ? byId.get(id)?.name || 'Outside current roster' : 'Not assigned'
  const active = projects.filter((p) => p.status === 'ACTIVE')
  const pending = active.filter((p) => !p.confirmed || !p.syncedAt)
  const selectedTeam = filters.lead ? new Set(leadProjects(filters.lead,members,projects).map((p) => p.id)) : null
  const scope = new URLSearchParams()
  if (filters.lead) scope.set('lead',filters.lead)
  if (filters.member) scope.set('member',filters.member)
  const scopeLink = (extra: string) => `/workload?${scope.toString()}${extra}#projects`
  const shownWorkers = workers.filter((m) => (!filters.lead || m.leadId === filters.lead) && (!filters.member || m.id === filters.member))
  const visible = projects.filter((p) => (!filters.project || p.id === filters.project) && (!filters.member || p.workerId === filters.member)
    && (!selectedTeam || selectedTeam.has(p.id)) && (filters.project || p.status === (filters.status === 'PAUSED' ? 'PAUSED' : 'ACTIVE'))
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
    <p className="my-4 text-sm text-soft">Each member has a maximum of 50 work hours/week. Client billing limits are separate. Pending reviews mean available capacity is unknown—not zero work.</p>
    {user.role !== 'team_member' && leads.length > 0 && <section className="my-5"><h2 className="mb-3 font-semibold">Team leads · execution oversight</h2>
      <div className="grid gap-3 sm:grid-cols-2">{leads.map((lead) => {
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
    <section className="my-5"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Working members</h2>{(filters.lead || filters.member) && <Link href="/workload" className="text-xs underline">Show all</Link>}</div>
      <div className="grid gap-3 sm:grid-cols-2">{shownWorkers.map((member) => {
        const s = memberExecution(member,projects)
        return <div key={member.id} className="rounded border bg-surface p-4">
          <Link href={`/workload?member=${member.id}#projects`} className="block"><p className="font-semibold">{member.name}</p>
            <p className="mt-1 text-sm underline">{s.active.length} active projects · {s.paused.length} paused</p>
            <p className="mt-3 text-lg font-semibold">{s.hours} / {s.capacity} hours confirmed</p>
            <p className={`text-sm ${s.available == null ? 'text-warn' : 'text-soft'}`}>{s.available == null ? `Planning pending · ${s.pending} reviews${member.unresolved ? ' · some chat links need sync' : ''}` : `${s.available} hours available`}</p>
          </Link>
          <p className="mt-2 text-xs text-soft">Team lead: {name(member.leadId)}</p>
          {staff && <details className="mt-3 border-t pt-2"><summary className="cursor-pointer text-xs">Adjust capacity for leave / other work</summary>
            <WorkloadSettingEditor member={{id:member.id,full_name:member.name,role:member.role,is_active:true}} setting={{user_id:member.id,lead_id:member.leadId,weekly_capacity:s.capacity}} />
          </details>}
        </div>
      })}</div>
      {!shownWorkers.length && <p className="rounded border p-4 text-sm text-soft">No team members in this view. Set reporting relationships in Team first.</p>}
    </section>
    <section id="projects" className="scroll-mt-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{filters.project ? 'Selected project' : filters.status === 'PAUSED' ? 'Paused projects' : filters.review === '1' ? 'TL review pending' : 'Active projects'} ({visible.length})</h2>
        <div className="flex gap-3 text-xs"><Link className="underline" href={scopeLink('')}>Active</Link><Link className="underline" href={scopeLink('&status=PAUSED')}>Paused</Link><Link className="underline" href={scopeLink('&review=1')}>Pending review</Link></div>
      </div>
      {(filters.lead || filters.member) && <p className="mb-3 text-sm text-soft">Showing projects for {name(filters.member || filters.lead || null)}</p>}
      <div className="space-y-3">{visible.map((p) => <details key={`${p.id}:${p.version}:${p.confirmedAt}:${p.leadId}:${p.workerId}`} open={Boolean(filters.project)} className="rounded border bg-surface p-4">
        <summary className="cursor-pointer"><span className="font-semibold">{p.client || p.title || p.id}</span><span className="ml-3 inline-flex"><Badge tone={p.status === 'PAUSED' ? 'neutral' : p.confirmed && p.syncedAt ? 'ok' : 'warn'}>{p.status === 'PAUSED' ? 'Paused' : p.confirmed && p.syncedAt ? 'TL confirmed' : 'TL review pending'}</Badge></span>
          <p className="mt-1 text-sm text-soft">Member: {name(p.workerId)} · TL: {name(p.leadId)}{p.status === 'ACTIVE' && p.confirmed && p.syncedAt ? ` · ${p.hours} work h/week` : ''}</p>
        </summary>
        <p className="mt-3 text-sm">{p.title}</p><p className="mt-1 text-xs text-soft">Contract {p.id} · {p.contractType || 'Type unknown'} · Client billing limit: {p.billingLimit == null ? 'unavailable' : `${p.billingLimit} h/week`} (not assigned work hours)</p>
        {p.instructions && <div className="mt-3 whitespace-pre-wrap rounded bg-sunk p-3 text-sm"><p className="mb-1 font-medium">{p.confirmed && p.status === 'ACTIVE' ? 'TL instructions' : 'Previous instructions · need review'}</p>{p.instructions}</div>}
        {p.confirmedAt && <p className="mt-2 text-xs text-faint">Last confirmation: {formatDateTime(p.confirmedAt)}</p>}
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
