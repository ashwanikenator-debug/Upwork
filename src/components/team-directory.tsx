'use client'
import Link from 'next/link'
import { useState } from 'react'
import { MemberActions } from './member-actions'
import { ReportingSelect } from './reporting-select'
import { RoleSelect } from './role-select'
import { ALL_ROLES, ROLE_LABELS } from '@/lib/permissions'
import { filterTeam, needsReporting, type DirectoryMember, type DirectoryFilters } from '@/lib/team-directory'
import { whatsAppHref } from '@/lib/phone'
import { buttonClass, inputClass } from './ui'

const defaultFilters: DirectoryFilters = {query:'',role:'',status:'active',reporting:''}
const columns='xl:grid-cols-[minmax(180px,1.5fr)_112px_minmax(130px,1fr)_140px_110px_80px]'

export function TeamDirectory({ members, viewerId, initialMemberId, canManageRoles, reportingAvailable, accessAvailable }: {
  initialMemberId?: string
  members: DirectoryMember[]; viewerId: string; canManageRoles: boolean; reportingAvailable: boolean; accessAvailable: boolean
}) {
  const [filters,setFilters]=useState(defaultFilters)
  const [limit,setLimit]=useState(20)
  const [selected,setSelected]=useState<string | null>(initialMemberId ?? null)
  const [dirty,setDirty]=useState(false)
  const [detailsProtected,setDetailsProtected]=useState(false)
  const [securityProtected,setSecurityProtected]=useState(false)
  const protectedAction=detailsProtected || securityProtected
  const [confirmClose,setConfirmClose]=useState(false)
  const current=members.find((m)=>m.id===selected)
  const results=filterTeam(members,filters)
  const visible=results.slice(0,limit)
  // A role/status change must not unmount an open panel or erase one-time credentials.
  if (current && !visible.some((m)=>m.id===current.id)) visible.unshift(current)
  const leads=members.filter((m)=>m.is_active && m.role==='team_lead').map((m)=>({id:m.id,name:m.full_name || m.email}))
  const managers=members.filter((m)=>m.is_active && m.role==='manager').map((m)=>({id:m.id,name:m.full_name || m.email}))
  const missing=members.filter((m)=>needsReporting(m,members)).length
  function update(patch: Partial<DirectoryFilters>) { setFilters((v)=>({...v,...patch})); setLimit(20) }
  function close() { setSelected(null); setDirty(false); setConfirmClose(false); setDetailsProtected(false); setSecurityProtected(false) }
  return <section aria-label="Team directory" className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <button disabled={Boolean(current)} onClick={()=>update({status:'active',role:'',reporting:''})} className={`rounded-full border px-4 py-2 text-sm font-medium ${filters.status==='active' && !filters.role && !filters.reporting ? 'border-accent bg-accent-tint text-accent' : 'bg-surface text-soft'}`}>Active team <span className="ml-2 tabular">{members.filter((m)=>m.is_active).length}</span></button>
      <button disabled={Boolean(current)} onClick={()=>update({status:'active',role:'team_lead',reporting:''})} className={`rounded-full border px-4 py-2 text-sm font-medium ${filters.role==='team_lead' ? 'border-accent bg-accent-tint text-accent' : 'bg-surface text-soft'}`}>Team leads <span className="ml-2 tabular">{leads.length}</span></button>
      {reportingAvailable && missing>0 && <button disabled={Boolean(current)} onClick={()=>update({status:'active',role:'',reporting:'missing'})} className={`rounded-full border px-4 py-2 text-sm font-medium ${filters.reporting==='missing' ? 'border-warn bg-warn-tint text-warn' : 'bg-surface text-soft'}`}>{missing} need reporting setup</button>}
    </div>
    <div className="overflow-hidden rounded-2xl border bg-surface shadow-sm">
      <div className="border-b p-4">
        <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1.5fr)_1fr_1.2fr_1fr]">
          <label className="text-xs font-medium text-ink">Find a member<input type="search" value={filters.query} disabled={Boolean(current)} onChange={(e)=>update({query:e.target.value})} placeholder="Name, email or phone…" className={inputClass('mt-1.5 !rounded-lg !py-2.5')} /></label>
          <label className="text-xs font-medium text-ink">Role<select value={filters.role} disabled={Boolean(current)} onChange={(e)=>update({role:e.target.value})} className={inputClass('mt-1.5 !rounded-lg !py-2.5')}><option value="">All roles</option>{ALL_ROLES.map((r)=><option value={r} key={r}>{ROLE_LABELS[r]}</option>)}</select></label>
          <label className="text-xs font-medium text-ink">Reporting team<select value={filters.reporting} disabled={Boolean(current) || !reportingAvailable} onChange={(e)=>update({reporting:e.target.value})} className={inputClass('mt-1.5 !rounded-lg !py-2.5')}><option value="">All teams</option><option value="missing">Needs reporting setup</option><optgroup label="Managers">{managers.map((m)=><option key={m.id} value={m.id}>{m.name}</option>)}</optgroup><optgroup label="Team leads">{leads.map((m)=><option key={m.id} value={m.id}>{m.name}</option>)}</optgroup></select></label>
          <label className="text-xs font-medium text-ink">Status<select value={filters.status} disabled={Boolean(current)} onChange={(e)=>update({status:e.target.value})} className={inputClass('mt-1.5 !rounded-lg !py-2.5')}><option value="active">Active members</option><option value="all">Everyone</option><option value="inactive">Deactivated</option></select></label>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-soft"><p role="status">{results.length} matching member{results.length===1?'':'s'}{current ? ' · Close the member panel to change filters.' : ' · Open Manage to make changes.'}</p><button disabled={Boolean(current)} onClick={()=>{setFilters(defaultFilters);setLimit(20)}} className="font-medium text-accent hover:underline disabled:opacity-50">Reset filters</button></div>
      </div>
      <div aria-hidden="true" className={`hidden gap-4 border-b bg-sunk/60 px-5 py-3 text-xs font-semibold text-soft xl:grid ${columns}`}><span>Member</span><span>Role</span><span>Reports to</span><span>WhatsApp</span><span>Access</span><span className="text-right">Actions</span></div>
      <ul className="divide-y">
        {visible.map((m)=>{
          const expanded=current?.id===m.id
          const parent=members.find((p)=>p.id===m.reportingId)
          const missingParent=needsReporting(m,members)
          const initials=(m.full_name || m.email).split(/\s+/).slice(0,2).map((part)=>part[0]).join('').toUpperCase()
          return <li key={m.id} className={expanded ? 'bg-accent-tint/30' : 'bg-surface hover:bg-sunk/30'}>
            <div className={`grid items-center gap-x-4 gap-y-3 p-4 sm:grid-cols-2 xl:px-5 xl:py-4 ${columns}`}>
              <div className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-sm font-semibold text-accent">{initials}</span><div className="min-w-0"><p className="truncate text-sm font-semibold text-ink" title={m.full_name || m.email}>{m.full_name || 'Member'}{m.id===viewerId && <span className="ml-1 text-xs font-normal text-soft">(you)</span>}</p><p className="truncate text-xs text-soft" title={m.email}>{m.email}</p>{!m.is_active && <span className="text-xs font-medium text-stop">Deactivated</span>}</div></div>
              <div><span className="sr-only">Role: </span><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${m.role==='team_lead' || m.role==='manager' || m.role==='owner' ? 'bg-accent-tint text-accent' : 'bg-sunk text-ink'}`}>{ROLE_LABELS[m.role]}</span></div>
              <div className="min-w-0 text-sm"><span className="mb-0.5 block text-xs text-soft xl:hidden">Reports to</span>{!reportingAvailable ? <span className="text-warn">Unavailable</span> : m.role==='team_member' || m.role==='team_lead' ? <><p className={`truncate ${missingParent ? 'font-medium text-warn' : 'text-ink'}`} title={parent?.full_name || ''}>{missingParent ? 'Not assigned' : parent?.full_name || parent?.email || 'Not assigned'}</p><p className="text-xs text-soft">{m.role==='team_member' ? 'Team lead' : 'Manager'}</p></> : <p className="text-soft">{m.role==='manager' ? 'Manages team leads' : '—'}</p>}</div>
              <div className="text-sm"><span className="mb-0.5 block text-xs text-soft xl:hidden">WhatsApp</span>{m.phone ? <a className="tabular whitespace-nowrap text-ink underline decoration-line-strong underline-offset-4 hover:text-accent" title="Open WhatsApp (does not send a message)" href={whatsAppHref(m.phone)} target="_blank" rel="noopener noreferrer">{m.phone}</a> : <span className="text-soft">Not added</span>}</div>
              <div className="text-sm"><span className="sr-only">Conversation access: </span>{!accessAvailable ? <span className="text-warn">Unavailable</span> : <><p className="font-medium text-ink">{m.assignedCount} chats</p><p className="text-xs text-soft">{m.role==='team_member' ? 'Approval required' : `${m.profiles.length} profiles`}</p></>}</div>
              <div className="xl:text-right"><button type="button" aria-expanded={expanded} aria-controls={`manage-${m.id}`} disabled={Boolean(current) && !expanded} onClick={()=>{if(expanded){if(protectedAction)return;if(dirty)setConfirmClose(true);else close()}else{setSelected(m.id);setDirty(false)}}} className={`${buttonClass(expanded?'primary':'quiet','sm')} !rounded-lg`} aria-label={`Manage ${m.full_name || m.email}`}>{expanded ? 'Close' : 'Manage'}</button></div>
            </div>
            {expanded && <section id={`manage-${m.id}`} aria-label={`Manage ${m.full_name || m.email}`} className="border-t border-accent/20 bg-sunk/40 px-4 py-5 sm:px-5" onChangeCapture={()=>setDirty(true)}>
              <div className="mb-4"><h3 className="font-semibold text-ink">Manage {m.full_name || 'member'}</h3><p className="mt-1 text-xs text-soft">Changes are recorded in Activity. Reporting changes do not move existing projects.</p></div>
              {protectedAction && <p role="status" className="mb-4 rounded-lg border bg-surface p-3 text-sm">Finish the current action and copy any one-time password before closing. Use Done after saving the password.</p>}
              {confirmClose && <div role="alert" className="mb-4 rounded-lg border border-warn bg-surface p-3 text-sm"><p>Close this panel? Unsaved edits will be discarded. Saved changes remain.</p><div className="mt-2 flex gap-2"><button className={buttonClass('danger','sm')} disabled={protectedAction} onClick={close}>Close panel</button><button className={buttonClass('quiet','sm')} onClick={()=>setConfirmClose(false)}>Keep editing</button></div></div>}
              <div className="grid gap-4 xl:grid-cols-2">
                <div className="space-y-4 rounded-xl border bg-surface p-4"><h4 className="text-sm font-semibold">Personal details</h4><MemberActions userId={m.id} fullName={m.full_name} email={m.email} whatsappPhone={m.phone} isActive={m.is_active} canDelete={canManageRoles} isSelf={m.id===viewerId} mode="details" onProtectedChange={setDetailsProtected} /></div>
                <div className="space-y-4 rounded-xl border bg-surface p-4"><h4 className="text-sm font-semibold">Role & reporting</h4><div><p className="mb-1 text-xs text-soft">Portal role</p>{canManageRoles && m.id!==viewerId ? <RoleSelect key={m.role} userId={m.id} role={m.role} /> : <p className="text-sm">{ROLE_LABELS[m.role]}</p>}</div>{reportingAvailable && (m.role==='team_member' || m.role==='team_lead') && <ReportingSelect key={`${m.role}:${m.reportingId}`} userId={m.id} role={m.role} currentId={m.reportingId} options={m.role==='team_member' ? leads : managers} disabled={!m.is_active} />}</div>
                <div className="rounded-xl border bg-surface p-4"><h4 className="mb-2 text-sm font-semibold">Conversation access</h4>{accessAvailable ? <><p className="text-sm">{m.assignedCount} assigned client chats{m.role==='team_member' ? ' · replies require approval' : ''}</p>{m.role!=='team_member' && m.profiles.length>0 && <div className="mt-2 flex flex-wrap gap-2">{m.profiles.map((p)=><span key={p.id} className="rounded-lg bg-sunk px-2 py-1 text-xs">{p.label}{p.canSend?'':' · read only'}</span>)}</div>}<div className="mt-3 flex flex-wrap gap-3 text-xs"><Link href="/projects" className="font-medium text-accent underline">Assign projects</Link><Link href="/profiles" className="font-medium text-accent underline">Manage access</Link></div></> : <p className="text-sm text-warn">Access details unavailable. Refresh before changing grants.</p>}</div>
                <details className="rounded-xl border bg-surface p-4"><summary className="cursor-pointer text-sm font-semibold">Account actions</summary><p className="my-3 text-xs text-soft">Password reset, account status and removal. Deactivating removes access; reactivation does not restore it.</p><MemberActions userId={m.id} fullName={m.full_name} email={m.email} whatsappPhone={m.phone} isActive={m.is_active} canDelete={canManageRoles} isSelf={m.id===viewerId} mode="security" onProtectedChange={setSecurityProtected} /></details>
              </div>
            </section>}
          </li>
        })}
      </ul>
      {results.length===0 && !current && <div className="px-5 py-12 text-center"><p className="font-semibold">No members match</p><p className="mt-1 text-sm text-soft">Try another name or reset the filters.</p></div>}
      <div className="flex items-center justify-between border-t bg-sunk/40 px-5 py-3 text-xs text-soft"><span>Showing {Math.min(limit,results.length)} of {results.length}</span>{results.length>limit && <button disabled={Boolean(current)} className="font-semibold text-accent hover:underline" onClick={()=>setLimit((v)=>v+20)}>Show 20 more</button>}</div>
    </div>
  </section>
}
