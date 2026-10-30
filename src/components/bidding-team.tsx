'use client'

import { useState, useTransition } from 'react'
import { saveBiddingMember } from '@/app/bidding/actions'
import { BIDDING_ROLES, biddingTeam, type BiddingPerson, type BiddingRole } from '@/lib/bidding'
import { buttonClass, inputClass } from './ui'
import { AddBiddingPerson } from './add-bidding-person'

export function BiddingTeam({people,accounts,canManage}:{people:BiddingPerson[];accounts:{id:string;name:string;email:string}[];canManage:boolean}) {
  const [manager,setManager]=useState('')
  const [adding,setAdding]=useState(false)
  const [lead,setLead]=useState('')
  const [person,setPerson]=useState('')
  const [role,setRole]=useState<BiddingRole>('manager')
  const [parent,setParent]=useState('')
  const [message,setMessage]=useState('')
  const [pending,startTransition]=useTransition()
  const team=biddingTeam(people,manager,lead)
  const parents=people.filter(p=>p.active && (p.bidding_role==='manager' || (role==='bidder' && p.bidding_role==='team_lead')))
  const nameOf=(id:string|null)=>people.find(p=>p.user_id===id)?.name ?? 'Portal owners'
  function choosePerson(id:string){
    setPerson(id);setMessage('')
    const existing=people.find(p=>p.user_id===id)
    setRole(existing?.bidding_role ?? 'manager');setParent(existing?.parent_id ?? '')
  }
  return <div className="space-y-5">
    {canManage && (adding ? <AddBiddingPerson people={people} onClose={()=>setAdding(false)} /> : <div><button type="button" className={buttonClass('primary')} onClick={()=>setAdding(true)}>+ Add bidding team</button><p className="mt-2 text-sm text-soft">Add a manager or add multiple bidders to their team.</p></div>)}
    <div className="grid gap-3 sm:grid-cols-3">{(['manager','team_lead','bidder'] as const).map(r=><div key={r} className="rounded-xl border bg-surface p-4"><p className="text-sm text-soft">{BIDDING_ROLES[r]}s</p><p className="mt-2 text-2xl font-semibold">{people.filter(p=>p.active && p.bidding_role===r).length}</p><p className="text-xs text-faint">Active · within your access</p></div>)}</div>
    <section className="rounded-xl border bg-surface p-5">
      <h2 className="font-semibold">Explore your bidding team</h2>
      <div className="my-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Manager<select className={inputClass('mt-1')} value={manager} onChange={e=>{setManager(e.target.value);setLead('')}}><option value="">All visible managers</option>{team.managers.map(p=><option key={p.user_id} value={p.user_id}>{p.name}{!p.active?' (inactive)':''}</option>)}</select></label>
        <label className="text-sm">Team lead<select className={inputClass('mt-1')} value={lead} onChange={e=>setLead(e.target.value)}><option value="">All matching team leads</option>{team.leads.map(p=><option key={p.user_id} value={p.user_id}>{p.name}{!p.active?' (inactive)':''}</option>)}</select></label>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="py-2">Bidder</th><th>Team lead</th><th>Manager</th><th>Status</th></tr></thead><tbody>{team.bidders.map(p=><tr key={p.user_id} className="border-b"><td className="py-3 pr-3">{p.name}</td><td className="pr-3">{people.find(l=>l.user_id===p.parent_id)?.bidding_role==='manager'?'Direct to manager':nameOf(p.parent_id)}</td><td className="pr-3">{people.find(l=>l.user_id===p.parent_id)?.bidding_role==='manager'?nameOf(p.parent_id):nameOf(people.find(l=>l.user_id===p.parent_id)?.parent_id ?? null)}</td><td>{p.active?'Active':'Inactive'}</td></tr>)}</tbody></table></div>
      {!team.bidders.length && <p className="py-5 text-sm text-soft">No bidders in this selection. Add bidders directly under a manager or under a team lead.</p>}
    </section>
    {canManage && accounts.length>0 && <section className="rounded-xl border bg-surface p-5"><h2 className="font-semibold">Manage bidding team</h2><p className="mt-2 text-sm text-soft">Only your bidding people are listed here. Change their reporting without changing client-management access.</p>
      <ul className="my-3 space-y-1 text-sm">{people.map(p=><li key={p.user_id}>{p.name} · {BIDDING_ROLES[p.bidding_role]} · {nameOf(p.parent_id)}{!p.active?' · Inactive':''}</li>)}</ul>
      <form className="mt-4 space-y-4" onSubmit={e=>{e.preventDefault();setMessage('');startTransition(async()=>{try{const result=await saveBiddingMember({userId:person,role,parentId:role==='manager'?null:parent});setMessage(result.error ?? 'Bidding reporting saved.')}catch{setMessage('Could not confirm the save. Refresh to check the current assignment before trying again.')}})}}>
        <fieldset disabled={pending} className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">Bidding person<select required className={inputClass('mt-1')} value={person} onChange={e=>choosePerson(e.target.value)}><option value="">Choose a person</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name} · {a.email}</option>)}</select></label>
          <label className="text-sm">Bidding role<select className={inputClass('mt-1')} value={role} onChange={e=>{setRole(e.target.value as BiddingRole);setParent('');setMessage('')}}>{Object.entries(BIDDING_ROLES).map(([r,label])=><option key={r} value={r}>{label}</option>)}</select></label>
          {role!=='manager' && <label className="text-sm">{role==='bidder'?'Reports to manager or team lead':'Reports to manager'}<select required className={inputClass('mt-1')} value={parent} onChange={e=>setParent(e.target.value)}><option value="">Choose reporting person</option>{parents.filter(p=>p.user_id!==person).map(p=><option key={p.user_id} value={p.user_id}>{p.name} · {BIDDING_ROLES[p.bidding_role]}{p.bidding_role==='team_lead'?` · ${nameOf(p.parent_id)}`:''}</option>)}</select></label>}
        </fieldset>
        <button className={buttonClass('primary')} disabled={pending || !person || (role!=='manager' && !parent)}>{pending?'Saving…':'Save bidding role'}</button>
        {message && <p role="status" className="text-sm">{message}</p>}
      </form>
    </section>}
  </div>
}
