'use client'

import { useState, useTransition } from 'react'
import { addBiddingPerson } from '@/app/bidding/actions'
import { BIDDING_ROLES, type BiddingPerson, type BiddingRole } from '@/lib/bidding'
import { ACCOUNT_EMAIL_STATUS } from '@/lib/account-email'
import { buttonClass, inputClass } from './ui'

export function AddBiddingPerson({people}:{people:BiddingPerson[]}) {
  const [role,setRole]=useState<BiddingRole>('manager')
  const [parent,setParent]=useState('')
  const [result,setResult]=useState<Awaited<ReturnType<typeof addBiddingPerson>>|null>(null)
  const [uncertain,setUncertain]=useState(false)
  const [pending,startTransition]=useTransition()
  const parents=people.filter(p=>p.active && p.bidding_role===(role==='bidder'?'team_lead':'manager'))
  return <section className="rounded-xl border bg-surface p-5">
    <h2 className="font-semibold">Add bidding people</h2>
    <p className="mt-2 text-sm text-soft">Start with a manager, then add their team leads and bidders. New accounts get bidding access and an individual welcome email. Portal owners already oversee all bidding teams.</p>
    <form className="mt-4 space-y-4" onSubmit={e=>{
      e.preventDefault();const form=new FormData(e.currentTarget);setResult(null)
      startTransition(async()=>{try{setResult(await addBiddingPerson({fullName:String(form.get('name')??''),email:String(form.get('email')??''),phone:String(form.get('phone')??''),role,parentId:role==='manager'?null:parent}))}catch{setUncertain(true)}})
    }}>
      <fieldset disabled={pending || Boolean(result?.ok) || uncertain} className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">Name<input required maxLength={120} name="name" autoComplete="name" className={inputClass('mt-1')} /></label>
        <label className="text-sm">Email<input required type="email" name="email" autoComplete="email" className={inputClass('mt-1')} /><span className="mt-1 block text-xs text-soft">An existing account keeps its password and client-management role.</span></label>
        <label className="text-sm">WhatsApp number (optional)<input name="phone" type="tel" maxLength={80} placeholder="+91" autoComplete="tel" className={inputClass('mt-1')} /><span className="mt-1 block text-xs text-soft">Saved for contact. Automatic WhatsApp sending is not enabled.</span></label>
        <label className="text-sm">Bidding role<select className={inputClass('mt-1')} value={role} onChange={e=>{setRole(e.target.value as BiddingRole);setParent('')}}>{Object.entries(BIDDING_ROLES).map(([r,label])=><option key={r} value={r}>{label}</option>)}</select></label>
        {role!=='manager' && <label className="text-sm">{role==='bidder'?'Team lead':'Manager'}<select required className={inputClass('mt-1')} value={parent} onChange={e=>setParent(e.target.value)}><option value="">Choose {role==='bidder'?'team lead':'manager'}</option>{parents.map(p=><option key={p.user_id} value={p.user_id}>{p.name}{p.parent_id?` · ${people.find(m=>m.user_id===p.parent_id)?.name ?? ''}`:''}</option>)}</select>{!parents.length && <span className="mt-1 block text-xs text-soft">Add a {role==='bidder'?'team lead':'manager'} first.</span>}</label>}
      </fieldset>
      {!result?.ok && !uncertain && <button className={buttonClass('primary')} disabled={pending || (role!=='manager'&&!parent)}>{pending?'Creating account…':`Add ${BIDDING_ROLES[role].toLowerCase()}`}</button>}
      {result?.error && <p role="alert" className="text-sm text-red-700">{result.error}</p>}
      {uncertain && <p role="alert" className="text-sm">The response was interrupted. Refresh and check the bidding team before retrying with the same email; the account may already exist.</p>}
      {result?.ok && <div role="status" className="space-y-2 rounded-lg border p-4 text-sm">
        <p>{result.existing?'Existing account added to bidding. Use its current login details; no new password or welcome email was sent.':'Bidding account created.'}</p>
        {result.emailStatus && <p>{ACCOUNT_EMAIL_STATUS[result.emailStatus]}</p>}
        {result.password && <details><summary className="cursor-pointer">Private login details — share only with this person</summary><p className="mt-2 break-all">Email: {result.email}<br />Password: <code>{result.password}</code></p></details>}
        {result.whatsappUrl && <p><a className="underline" href={result.whatsappUrl} target="_blank" rel="noreferrer">Open WhatsApp invitation</a><span className="block text-xs text-soft">Opens a draft for this number. You must press Send in WhatsApp; no message has been sent automatically.</span></p>}
        <button type="reset" className={buttonClass('quiet','sm')} onClick={()=>{setResult(null);setParent('')}}>Add another person</button>
      </div>}
    </form>
  </section>
}
