'use client'
import { useState } from 'react'
import Link from 'next/link'
import type { ExecutionMember } from '@/lib/execution'
import { filterTeamProjects, type TeamProjectRow } from '@/lib/team-project-overview'
import { inputClass, buttonClass } from './ui'

export function TeamProjectOverview({rows,members,initialLead='',initialMember=''}:{rows:TeamProjectRow[];members:ExecutionMember[];initialLead?:string;initialMember?:string}) {
  const [lead,setLead]=useState(initialLead)
  const [member,setMember]=useState(initialMember)
  const [status,setStatus]=useState('')
  const [query,setQuery]=useState('')
  const visible=filterTeamProjects(rows,{lead,member,status,query})
  const name=(id:string)=>members.find(m=>m.id===id)?.name||'Outside active roster'
  const pending=visible.filter(r=>r.status==='ACTIVE'&&r.pending).length
  return <section className="my-5 rounded border bg-surface p-4" aria-label="Project assignment overview">
    <h2 className="text-lg font-semibold">Who is working on each project?</h2>
    <p className="mt-1 text-sm text-soft">Select a team lead or member to see their projects. Chat assignments are included; each linked contract is counted once.</p>
    <div className="my-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <label className="text-xs text-soft">Team lead<select className={inputClass('mt-1')} value={lead} onChange={e=>{setLead(e.target.value);setMember('')}}><option value="">All team leads</option>{members.filter(m=>m.role==='team_lead').map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label className="text-xs text-soft">Working member<select className={inputClass('mt-1')} value={member} onChange={e=>setMember(e.target.value)}><option value="">All members</option>{members.filter(m=>m.role==='team_member'&&(!lead||m.leadId===lead||rows.some(r=>r.leadIds.includes(lead)&&r.workerIds.includes(m.id)))).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label className="text-xs text-soft">Project status<select className={inputClass('mt-1')} value={status} onChange={e=>setStatus(e.target.value)}><option value="">Active + paused</option><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option></select></label>
      <label className="text-xs text-soft">Client or project<input className={inputClass('mt-1')} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search client or project" /></label>
    </div>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
      <p>{visible.filter(r=>r.contractId&&r.status==='ACTIVE').length} active projects · {visible.filter(r=>r.contractId&&r.status==='PAUSED').length} paused · {visible.filter(r=>!r.contractId).length} chats awaiting contract link</p>
      <button className={buttonClass()} onClick={()=>{setLead('');setMember('');setStatus('');setQuery('')}}>Clear filters</button>
    </div>
    <p className="mb-3 text-xs text-soft">{Math.round(visible.filter(r=>r.status==='ACTIVE').reduce((sum,r)=>sum+(r.hours??0),0)*100)/100} confirmed assigned hours/week{pending?` · ${pending} active rows need planning or sync`:''}. No internal assignment cap.</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="bg-sunk text-xs text-soft"><tr>{['Client / project','Status','Responsible TL / team','Working members','Assigned h/week','Details'].map(h=><th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
      <tbody>{visible.map(r=><tr key={r.key} className="border-t align-top">
        <td className="p-3"><p className="font-medium">{r.client||'Client not synced'}</p><p className="mt-1 text-xs text-soft">{r.title}</p></td>
        <td className="p-3">{r.status==='ACTIVE'?'Active':'Paused'}</td>
        <td className="p-3">{r.leadIds.length?r.leadIds.map(id=><p key={id}>{name(id)}</p>):'TL not assigned'}</td>
        <td className="p-3">{r.workerIds.length?r.workerIds.map(id=><p key={id}>{name(id)}</p>):'Member not assigned'}</td>
        <td className="p-3">{r.status==='PAUSED'?'Paused — excluded':r.hours==null?'Planning pending':r.hours}</td>
        <td className="p-3"><div className="flex flex-col gap-2">{r.contractId&&<Link className="underline" href={`/workload?project=${encodeURIComponent(r.contractId)}#projects`}>Project plan</Link>}{r.roomIds.map((id,i)=><Link key={id} className="underline" href={`/inbox/${encodeURIComponent(id)}`}>{r.roomIds.length>1?`Chat ${i+1}`:'Open chat'}</Link>)}</div></td>
      </tr>)}</tbody>
    </table></div>
    {!visible.length&&<p className="py-6 text-center text-soft">No projects or assigned chats match these filters.</p>}
  </section>
}
