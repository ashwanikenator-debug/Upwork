'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { assignProject } from '@/app/projects/actions'
import type { WorkloadMember, WorkloadProject } from '@/lib/workload'
import { ROLE_LABELS } from '@/lib/permissions'
import { Badge, buttonClass, inputClass } from './ui'

export function ProjectAssignments({ projects, members, explicitIds }: {
  projects: WorkloadProject[]; members: WorkloadMember[]; explicitIds: string[]
}) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('ACTIVE')
  const [assignee, setAssignee] = useState('')
  const visible = projects.filter((p) => (!status || p.status === status) &&
    (!assignee || (assignee === 'unassigned' ? p.memberIds.length === 0 : p.memberIds.includes(assignee))) &&
    `${p.title ?? ''} ${p.client_name ?? ''} ${p.contract_id}`.toLowerCase().includes(query.toLowerCase().trim()))
  return <>
    <div className="my-4 grid gap-3 sm:grid-cols-3">
      <label className="text-xs text-soft">Client or project<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search client, title or contract ID" className={inputClass('mt-1')} /></label>
      <label className="text-xs text-soft">Status<select value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass('mt-1')}><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option><option value="">Active + paused</option></select></label>
      <label className="text-xs text-soft">Assigned to<select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={inputClass('mt-1')}><option value="">Everyone</option><option value="unassigned">Unassigned</option>{members.map((m) => <option key={m.id} value={m.id}>{m.full_name || 'Member'}</option>)}</select></label>
    </div>
    <p className="mb-3 text-xs text-soft">{visible.length} projects · project assignment moves all linked chats together. Existing profile or manual access grants are unchanged. Team members still need reply approval.</p>
    <div className="space-y-3">{visible.map((p) => <ProjectRow key={`${p.contract_id}:${p.memberIds.join(',')}:${explicitIds.includes(p.contract_id)}`} project={p} members={members} explicit={explicitIds.includes(p.contract_id)} />)}</div>
    {visible.length === 0 && <p className="rounded border bg-surface p-6 text-sm text-soft">No projects match these filters.</p>}
  </>
}

function ProjectRow({ project: p, members, explicit }: { project: WorkloadProject; members: WorkloadMember[]; explicit: boolean }) {
  const [selected, setSelected] = useState(p.memberIds.length === 1 ? p.memberIds[0] : '')
  const [pending, start] = useTransition()
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  return <div className="rounded-[--radius] border bg-surface p-4">
    <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{p.title || p.contract_id}</h2><Badge tone={p.status === 'ACTIVE' ? 'ok' : 'warn'}>{p.status === 'ACTIVE' ? 'Active' : 'Paused'}</Badge></div>
    <p className="mt-1 text-sm text-soft">{p.client_name || 'Client name unavailable'} · {p.contract_type || 'Contract'}{p.weekly_hours_limit != null ? ` · ${p.weekly_hours_limit} h/week limit` : ''}</p>
    <p className="mt-1 text-xs text-faint">Contract ID: {p.contract_id}</p>
    <p className="mt-2 text-xs text-soft">Currently: {p.memberIds.map((id) => members.find((m) => m.id === id)?.full_name || 'Inactive member').join(', ') || 'Unassigned'} · {explicit ? 'Project + chat ownership' : 'Based on existing chat assignments'}</p>
    <div className="mt-2 flex flex-wrap gap-3 text-xs">{p.roomIds.map((id, i) => <Link key={id} href={`/inbox/${encodeURIComponent(id)}`} className="underline">Open chat {p.roomIds.length > 1 ? i + 1 : ''}</Link>)}</div>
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
      {message && <p role="status" className={`w-full text-xs ${failed ? 'text-stop' : 'text-ok'}`}>{message}</p>}
    </form>
  </div>
}
