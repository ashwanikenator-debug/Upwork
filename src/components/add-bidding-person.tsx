'use client'

import { useRef, useState, useTransition } from 'react'
import { addBiddingPerson } from '@/app/bidding/actions'
import { BIDDING_ROLES, type BiddingPerson, type BiddingRole } from '@/lib/bidding'
import { MAX_BIDDING_INVITES, pendingBiddingRows, runBiddingInvites, validateBiddingRows, type BiddingInviteRow } from '@/lib/bidding-invites'
import { ACCOUNT_EMAIL_STATUS } from '@/lib/account-email'
import { buttonClass, inputClass } from './ui'

const newRow=(id:string):BiddingInviteRow=>({id,fullName:'',email:'',phone:''})

export function AddBiddingPerson({people,onClose}:{people:BiddingPerson[];onClose:()=>void}) {
  const [role,setRole]=useState<BiddingRole>(people.some(p=>p.active && p.bidding_role==='manager')?'bidder':'manager')
  const [parent,setParent]=useState('')
  const [rows,setRows]=useState<BiddingInviteRow[]>([newRow('first')])
  const [errors,setErrors]=useState<Record<string,string>>({})
  const [current,setCurrent]=useState<string|null>(null)
  const [pending,startTransition]=useTransition()
  const submitting=useRef(false)
  const parents=people.filter(p=>p.active && (p.bidding_role==='manager' || (role==='bidder' && p.bidding_role==='team_lead')))
  const remaining=pendingBiddingRows(rows)
  const completed=rows.filter(r=>r.result?.ok).length
  const started=rows.some(r=>r.result || r.uncertain)
  const uncertain=rows.some(r=>r.uncertain)

  function edit(id:string,patch:Partial<BiddingInviteRow>){
    setRows(items=>items.map(r=>r.id===id?{...r,...patch,result:undefined}:r))
    setErrors({})
  }
  function submit(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(submitting.current || uncertain || !remaining.length)return
    const parentId=role==='manager'?null:parent || null
    const validation=validateBiddingRows(rows,role,parentId)
    setErrors(validation)
    if(Object.keys(validation).length)return
    submitting.current=true
    startTransition(async()=>{
      try {
        await runBiddingInvites(rows,role,parentId,addBiddingPerson,
          (id,result,unconfirmed)=>setRows(items=>items.map(r=>r.id===id?{...r,result,uncertain:unconfirmed}:r)),setCurrent)
      }finally{submitting.current=false;setCurrent(null)}
    })
  }
  return <section className="rounded-xl border bg-surface p-5">
    <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Add bidding team</h2><button type="button" disabled={pending} className={buttonClass('quiet','sm')} onClick={()=>{if(rows.some(r=>r.fullName || r.email || r.phone || r.result) && !window.confirm('Close this form? Unsaved entries and displayed login details will be cleared. Created accounts will remain.'))return;onClose()}}>Close</button></div>
    <p className="mt-2 text-sm text-soft">Add one person or up to {MAX_BIDDING_INVITES} at once. Choose a role and reporting person for this batch. Every new account gets its own welcome email.</p>
    <form className="mt-4 space-y-4" onSubmit={submit}>
      <fieldset disabled={pending || completed>0 || uncertain} className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">Bidding role<select className={inputClass('mt-1')} value={role} onChange={e=>{setRole(e.target.value as BiddingRole);setParent('');setErrors({})}}>{Object.entries(BIDDING_ROLES).map(([r,label])=><option key={r} value={r}>{label}</option>)}</select></label>
        {role!=='manager' && <label className="text-sm">{role==='bidder'?'Reports to: manager or team lead':'Manager for this batch'}<select required className={inputClass('mt-1')} value={parent} onChange={e=>setParent(e.target.value)}><option value="">Choose {role==='bidder'?'manager or team lead':'manager'}</option>{parents.map(p=><option key={p.user_id} value={p.user_id}>{p.name} · {BIDDING_ROLES[p.bidding_role]}{p.parent_id?` · ${people.find(m=>m.user_id===p.parent_id)?.name ?? ''}`:''}</option>)}</select>{!parents.length && <span className="mt-1 block text-xs text-soft">Add a {role==='bidder'?'manager or team lead':'manager'} first.</span>}</label>}
      </fieldset>
      <p className="text-xs text-soft">Existing accounts keep their password and client-management access. WhatsApp numbers are saved; automatic WhatsApp sending is not enabled.</p>
      <div className="space-y-3">{rows.map((row,index)=><div key={row.id} className="rounded-lg border p-3">
        <div className="mb-2 flex items-center justify-between gap-3"><h3 className="text-sm font-medium">Person {index+1}</h3>{rows.length>1 && !row.result?.ok && !row.uncertain && <button type="button" disabled={pending} className="text-xs underline" onClick={()=>{setRows(items=>items.filter(r=>r.id!==row.id));setErrors({})}}>Remove person {index+1}</button>}</div>
        <fieldset disabled={pending || Boolean(row.result?.ok) || row.uncertain} className="grid gap-3 md:grid-cols-3">
          <label className="text-sm">Name<input required maxLength={120} value={row.fullName} onChange={e=>edit(row.id,{fullName:e.target.value})} className={inputClass('mt-1')} /></label>
          <label className="text-sm">Email<input required type="email" value={row.email} onChange={e=>edit(row.id,{email:e.target.value})} className={inputClass('mt-1')} /></label>
          <label className="text-sm">WhatsApp number (optional)<input type="tel" maxLength={80} placeholder="+91" value={row.phone} onChange={e=>edit(row.id,{phone:e.target.value})} className={inputClass('mt-1')} /></label>
        </fieldset>
        {current===row.id && <p role="status" className="mt-2 text-sm">Creating account and checking welcome email…</p>}
        {(errors[row.id] || row.result?.error) && <p role="alert" className="mt-2 text-sm text-red-700">{errors[row.id] || row.result?.error}</p>}
        {row.result?.ok && <div role="status" className="mt-3 space-y-2 text-sm">
          <p>{row.result.existing?'Existing account added to bidding. Current login details still apply; no new password or welcome email was sent.':'Bidding account created.'}</p>
          {row.result.emailStatus && <p>{ACCOUNT_EMAIL_STATUS[row.result.emailStatus]}</p>}
          {row.result.password && <details><summary className="cursor-pointer">Private login details — only for this person</summary><p className="mt-2 break-all">Email: {row.result.email}<br />Password: <code>{row.result.password}</code></p></details>}
          {row.result.whatsappUrl && <p><a className="underline" href={row.result.whatsappUrl} target="_blank" rel="noreferrer">Open WhatsApp invitation</a><span className="block text-xs text-soft">Opens a draft. Press Send in WhatsApp; nothing has been sent automatically.</span></p>}
        </div>}
      </div>)}</div>
      {errors.batch && <p role="alert" className="text-sm text-red-700">{errors.batch}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={buttonClass('quiet')} disabled={pending || uncertain || rows.length>=MAX_BIDDING_INVITES} onClick={()=>setRows(items=>[...items,newRow(crypto.randomUUID())])}>+ Add another row</button>
        <button className={buttonClass('primary')} disabled={pending || uncertain || !remaining.length || (role!=='manager'&&!parent)}>{pending?`Processing ${completed} of ${rows.length} complete…`:`Create ${remaining.length} ${remaining.length===1?'account':'accounts'} & send emails`}</button>
        {started && !pending && <button type="button" className={buttonClass('quiet')} onClick={()=>{if(!window.confirm('Start a new batch? Keep any private login details you still need. Previous results will be cleared; accounts will not be removed.'))return;setRows([newRow(crypto.randomUUID())]);setErrors({});setParent('')}}>Start a new batch</button>}
      </div>
      {started && <p className="text-sm" role="status">{completed} of {rows.length} accounts ready. Successful rows will not be submitted again.{uncertain?' Check the interrupted row before starting another batch.':''}</p>}
    </form>
  </section>
}
