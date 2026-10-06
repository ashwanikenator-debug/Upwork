'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { assignProject, delegateProject } from '@/app/projects/actions'
import type { WorkloadMember, WorkloadSetting } from '@/lib/workload'
import { managerTeam } from '@/lib/reporting'
import type { ProfiledProject, ProjectProfile } from '@/lib/project-profiles'
import { matchesProjectSearch, projectClientLabel, type ProjectWithClients } from '@/lib/project-clients'
import { ROLE_LABELS } from '@/lib/permissions'
import { Badge, buttonClass, inputClass } from './ui'

export function ProjectAssignments({ projects, members, explicitIds, profiles, reporting, viewer }: {
  projects: ProjectWithClients<ProfiledProject>[]; members: WorkloadMember[]; explicitIds: string[]; profiles: ProjectProfile[]
  reporting: WorkloadSetting[]; viewer: { id: string; role: string }
}) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('ACTIVE')
  const [assignee, setAssignee] = useState('')
  const [profile, setProfile] = useState('')
  const visible = projects.filter((p) => (!status || p.status === status) &&
    (!profile || (profile === 'unlinked' ? p.profileIds.length === 0 : p.profileIds.includes(profile))) &&
    (!assignee || (assignee === 'unassigned' ? p.memberIds.length === 0 : p.memberIds.includes(assignee) || p.managerId === assignee)) &&
    matchesProjectSearch(p, query))
  return <>
    <div className="my-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <label className="text-xs text-soft">Upwork profile<select value={profile} onChange={(e) => setProfile(e.target.value)} className={inputClass('mt-1')}><option value="">All profiles</option>{profiles.map((p) => <option value={p.id} key={p.id}>{p.label} ({projects.filter((project) => project.profileIds.includes(p.id) && (!status || project.status === status)).length})</option>)}<option value="unlinked">Profile not linked</option></select></label>
      <label className="text-xs text-soft">Client or project<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search client, title or contract ID" className={inputClass('mt-1')} /></label>
      <label className="text-xs text-soft">Status<select value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass('mt-1')}><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option><option value="">Active + paused</option></select></label>
      <label className="text-xs text-soft">Assigned to<select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={inputClass('mt-1')}><option value="">Everyone</option><option value="unassigned">Unassigned</option>{members.map((m) => <option key={m.id} value={m.id}>{m.full_name || 'Member'}</option>)}</select></label>
    </div>
    <p className="mb-3 text-xs text-soft">{visible.length} projects · project assignment moves all linked chats together. Existing profile or manual access grants are unchanged. Team members still need reply approval.</p>
    <p className="mb-3 text-xs text-soft">{profile ? `Viewing: ${profiles.find((p) => p.id === profile)?.label ?? 'Profile not linked'}. ` : ''}Profile selection filters the list only; assignment still applies to the whole contract and all its linked chats.</p>
    <div className="space-y-3">{visible.map((p) => <ProjectRow key={`${p.contract_id}:${p.managerId}:${p.memberIds.join(',')}:${explicitIds.includes(p.contract_id)}`} project={p} members={members} profiles={profiles} explicit={explicitIds.includes(p.contract_id)} reporting={reporting} viewer={viewer} />)}</div>
    {visible.length === 0 && <p className="rounded border bg-surface p-6 text-sm text-soft">No projects match these filters.</p>}
  </>
}

function ProjectRow({ project: p, members, explicit, profiles, reporting, viewer }: { project: ProjectWithClients<ProfiledProject>; members: WorkloadMember[]; explicit: boolean; profiles: ProjectProfile[]; reporting: WorkloadSetting[]; viewer: { id: string; role: string } }) {
  const [selected, setSelected] = useState(p.memberIds.length === 1 ? p.memberIds[0] : '')
  const [pending, start] = useTransition()
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [delegateId, setDelegateId] = useState('')
  const team = p.managerId ? managerTeam(p.managerId, members, reporting) : []
  const manager = members.find((m) => m.id === p.managerId)
  const canDelegate = Boolean(manager?.role === 'manager' && (viewer.role === 'owner' || viewer.id === p.managerId))
  return <div className="rounded-[--radius] border bg-surface p-4">
    <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{p.title || p.contract_id}</h2><Badge tone={p.status === 'ACTIVE' ? 'ok' : 'warn'}>{p.status === 'ACTIVE' ? 'Active' : 'Paused'}</Badge></div>
    <p className="mt-2 text-sm" title={p.clientChats.length ? 'Client name as shown in the linked Upwork conversation' : 'Client/company name from the Upwork contract'}><span className="text-soft">Client: </span><span className="font-semibold">{projectClientLabel(p)}</span></p>
    <p className="mt-1 text-xs text-soft">{p.clientChats.length > 0 && p.client_name && <>Contract client/company: {p.client_name} · </>}{p.contract_type || 'Contract'}{p.weekly_hours_limit != null ? ` · ${p.weekly_hours_limit} h/week limit` : ''}</p>
    <p className="mt-1 text-xs text-faint">Contract ID: {p.contract_id}</p>
    <Link href={`/workload?project=${encodeURIComponent(p.contract_id)}#projects`} className="mt-2 inline-block text-xs underline">Execution plan · TL confirmation</Link>
    <p className="mt-1 text-xs text-soft">Profile: {p.profileIds.map((id) => profiles.find((profile) => profile.id === id)?.label).filter(Boolean).join(', ') || 'Not linked yet — no unique profile match'}</p>
    <p className="mt-2 text-xs text-soft">Currently: {p.memberIds.map((id) => members.find((m) => m.id === id)?.full_name || 'Inactive member').join(', ') || 'Unassigned'} · {explicit ? 'Project + chat ownership' : 'Based on existing chat assignments'}</p>
    {p.managerId && <p className="mt-2 text-sm font-medium">Responsible manager: {manager?.full_name || 'Manager unavailable'} · Work / chat assignee: {p.memberIds.map((id) => members.find((m) => m.id === id)?.full_name || 'Member unavailable').join(', ')}</p>}
    <div className="mt-2 flex flex-wrap gap-3 text-xs">{p.roomIds.map((id, i) => <Link key={id} href={`/inbox/${encodeURIComponent(id)}`} className="underline">Open chat {p.roomIds.length > 1 ? i + 1 : ''}</Link>)}</div>
    {canDelegate && <form className="mt-3 flex flex-wrap items-end gap-2 rounded border bg-sunk/40 p-3" onSubmit={(e) => {
      e.preventDefault()
      start(async () => {
        const result = await delegateProject({ contractId: p.contract_id, memberId: delegateId })
        setFailed(Boolean(result.error))
        setMessage(result.error ?? `Work and ${result.linkedChats} linked chats assigned. ${manager?.full_name || 'The manager'} remains responsible.`)
      })
    }}>
      <label className="min-w-60 text-xs text-soft">Delegate work to your team<select required disabled={pending} value={delegateId} onChange={(e) => setDelegateId(e.target.value)} className={inputClass('mt-1')}><option value="">Select team lead or member</option>{team.map((m) => <option key={m.id} value={m.id}>{m.full_name || 'Member'} · {ROLE_LABELS[m.role]}</option>)}</select></label>
      <button disabled={pending || !delegateId} className={buttonClass('primary')}>{pending ? 'Saving…' : 'Assign work + chats'}</button>
      <p className="w-full text-xs text-soft">Manager stays responsible. The selected person gets the work and linked chats; the previous work assignee is replaced.</p>
      {!team.length && <p className="w-full text-xs text-warn">No reporting team set yet. <Link href="/team" className="underline">Set Manager → Team lead → Team member in Team first.</Link></p>}
    </form>}
    <details className="mt-3" open={!p.managerId}><summary className="cursor-pointer text-xs font-medium">{p.managerId ? 'Transfer project ownership (changes manager responsibility)' : 'Assign project ownership'}</summary>
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      start(async () => {
        setMessage('')
        const result = await assignProject({ contractId: p.contract_id, userId: selected || null })
        setFailed(Boolean(result.error))
        setMessage(result.error ?? (selected ? `Project assigned. ${result.linkedChats} linked chats assigned; future linked chats will follow automatically.` : 'Project and linked chat assignments removed.'))
      })
    }}>
      <label className="min-w-60 text-xs text-soft">Assign project to<select disabled={pending} value={selected} onChange={(e) => setSelected(e.target.value)} className={inputClass('mt-1')}><option value="">Unassigned</option>{members.map((m) => <option key={m.id} value={m.id}>{m.full_name || 'Member'} · {ROLE_LABELS[m.role]}</option>)}</select></label>
      <button disabled={pending} className={buttonClass('primary')}>{pending ? 'Saving…' : selected ? 'Assign project + chats' : 'Remove assignment'}</button>
      <p className="w-full text-xs text-warn">{p.roomIds.length ? `Saving replaces the current assignee on all ${p.roomIds.length} linked chat(s).` : 'No linked chat synced yet. Ownership will be saved; chats will be assigned when their contract link syncs.'}</p>
    </form>
    </details>
    {message && <p role="status" className={`mt-2 text-xs ${failed ? 'text-stop' : 'text-ok'}`}>{message}</p>}
  </div>
}
