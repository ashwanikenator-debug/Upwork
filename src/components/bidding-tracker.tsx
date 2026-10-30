'use client'

import {useEffect,useRef,useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import Link from 'next/link'
import {assignBiddingProfile,saveBiddingRecord} from '@/app/bidding/tracker/actions'
import {BID_SOURCES,BID_STAGES,eligibleRecordHandlers,type BidSource,type BidStage,type BiddingProfileAssignment,type BiddingRecord,type TrackerOptions} from '@/lib/bidding-tracker'
import {buttonClass,inputClass} from './ui'

type Props={options:TrackerOptions;assignments:BiddingProfileAssignment[];records:BiddingRecord[];owner:boolean;page:number;more:boolean}
type Draft={id:string;expectedUpdatedAt:string|null;profileId:string;handlerId:string;source:BidSource;stage:BidStage;title:string;referenceUrl:string;clientName:string;notes:string}
const blank=():Draft=>({id:crypto.randomUUID(),expectedUpdatedAt:null,profileId:'',handlerId:'',source:'bid',stage:'draft',title:'',referenceUrl:'',clientName:'',notes:''})

export function BiddingTracker({options,assignments,records,owner,page,more}:Props) {
  const router=useRouter()
  const [assigning,setAssigning]=useState(false)
  const [profile,setProfile]=useState('')
  const [bidder,setBidder]=useState('')
  const [handlers,setHandlers]=useState<string[]>([])
  const [draft,setDraft]=useState<Draft|null>(null)
  const [message,setMessage]=useState('')
  const [pending,startTransition]=useTransition()
  const recordForm=useRef<HTMLFormElement>(null)
  useEffect(()=>{if(draft?.id)recordForm.current?.scrollIntoView({block:'start',behavior:'smooth'})},[draft?.id])
  const current=assignments.filter(a=>!a.ends_at)
  const name=(id:string)=>options.people.find(p=>p.id===id)?.name ?? 'Bidding member'
  const profileName=(id:string)=>options.profiles.find(p=>p.id===id)?.label ?? 'Profile'
  const editingRecord=records.find(r=>r.id===draft?.id)
  const selectedAssignment=editingRecord ? assignments.find(a=>a.id===editingRecord.assignment_id) : current.find(a=>a.profile_id===draft?.profileId)
  const recordHandlers=eligibleRecordHandlers(selectedAssignment,options.people,draft?.source ?? 'bid')
  if(editingRecord && !recordHandlers.some(p=>p.id===editingRecord.handler_id)) {
    const previousHandler=options.people.find(p=>p.id===editingRecord.handler_id)
    if(previousHandler)recordHandlers.push(previousHandler)
  }
  function edit(record:BiddingRecord) {
    setMessage('')
    setDraft({id:record.id,expectedUpdatedAt:record.updated_at,profileId:record.profile_id,handlerId:record.handler_id,source:record.source,stage:record.stage,title:record.title,referenceUrl:record.reference_url,clientName:record.client_name ?? '',notes:record.notes ?? ''})
  }
  function changeAssignmentProfile(id:string) {
    setProfile(id)
    const existing=current.find(a=>a.profile_id===id)
    setBidder(existing?.bidder_id ?? '')
    setHandlers(existing?.handler_ids ?? [])
    setMessage('')
  }
  function changeRecordProfile(id:string) {
    const assignment=current.find(a=>a.profile_id===id)
    setDraft(d=>d ? {...d,profileId:id,handlerId:d.source==='bid' ? assignment?.bidder_id ?? '' : ''}:null)
  }
  return <div className="space-y-6">
    <div className="flex flex-wrap gap-3">
      <button className={buttonClass('primary')} disabled={pending} onClick={()=>{setDraft(blank());setMessage('')}}>+ Add bidding record</button>
      {owner && <button className={buttonClass()} disabled={pending} onClick={()=>{setAssigning(!assigning);setProfile('');setBidder('');setHandlers([]);setMessage('')}}>{assigning?'Close assignment form':'Assign a profile'}</button>}
      <Link className={buttonClass()} href="/bidding">Manage bidding team</Link>
    </div>
    {message && <p role="status" className="rounded-lg border bg-surface p-4 text-sm">{message}</p>}
    {options.profiles.some(p=>!current.some(a=>a.profile_id===p.id)) && <section className="rounded-xl border bg-surface p-4 text-sm">
      <h2 className="font-semibold">Profiles awaiting bidding assignment</h2>
      <p className="mt-1 text-soft">An owner chooses the primary bidder before work is recorded.</p>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">{options.profiles.filter(p=>!current.some(a=>a.profile_id===p.id)).map(p=><li key={p.id}>{p.label}{!p.connected?' (disconnected)':''}</li>)}</ul>
    </section>}
    {owner && assigning && <form className="space-y-4 rounded-xl border bg-surface p-5" onSubmit={e=>{
      e.preventDefault();setMessage('');startTransition(async()=>{
        try{const result=await assignBiddingProfile({profileId:profile,bidderId:bidder,handlerIds:handlers});setMessage(result.error ?? 'Profile assignment saved. Existing records keep their original primary bidder.');if(result.ok){setAssigning(false);router.refresh()}}
        catch{setMessage('Could not confirm the assignment. Refresh and check the profile before retrying.')}
      })
    }}>
      <h2 className="font-semibold">Assign a bidding profile</h2>
      <p className="text-sm text-soft">One primary bidder handles bids. Other designated people can handle invitations and direct enquiries. Reassignment takes effect now; existing records keep their original attribution.</p>
      <fieldset disabled={pending} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">Connected profile<select required className={inputClass('mt-1')} value={profile} onChange={e=>changeAssignmentProfile(e.target.value)}><option value="">Choose a profile</option>{options.profiles.filter(p=>p.connected).map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
          <label className="text-sm">Primary bidder<select required className={inputClass('mt-1')} value={bidder} onChange={e=>setBidder(e.target.value)}><option value="">Choose a bidder</option>{options.people.filter(p=>p.active && p.role==='bidder').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        </div>
        <fieldset><legend className="mb-2 text-sm font-medium">Other enquiry handlers (optional)</legend><div className="grid max-h-56 gap-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">{options.people.filter(p=>p.active && p.id!==bidder).map(p=><label key={p.id} className="flex gap-2 text-sm"><input type="checkbox" checked={handlers.includes(p.id)} onChange={e=>setHandlers(h=>e.target.checked?[...h,p.id]:h.filter(id=>id!==p.id))} />{p.name} · {p.role.replace('_',' ')}</label>)}</div></fieldset>
        <button className={buttonClass('primary')} disabled={!profile || !bidder}>{pending?'Saving…':'Save profile assignment'}</button>
      </fieldset>
    </form>}
    {draft && <form ref={recordForm} className="space-y-4 rounded-xl border bg-surface p-5" onSubmit={e=>{
      e.preventDefault();setMessage('');startTransition(async()=>{
        try{const {id,expectedUpdatedAt,...record}=draft;const result=await saveBiddingRecord({id,expectedUpdatedAt,record});setMessage(result.error ?? 'Bidding record saved in the portal.');if(result.ok){setDraft(null);router.refresh()}}
        catch{setMessage('Could not confirm the save. Keep this form open and retry; the same record will not be created twice.')}
      })
    }}>
      <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{draft.expectedUpdatedAt?'Edit bidding record':'Add bidding record'}</h2><button type="button" disabled={pending} className={buttonClass()} onClick={()=>setDraft(null)}>Cancel</button></div>
      <p className="text-sm text-soft">Save work already received or prepared. This records it in the portal; it does not send a proposal to Upwork. Statuses are team-reported, not automatically verified.</p>
      <fieldset disabled={pending} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">Profile<select required disabled={Boolean(draft.expectedUpdatedAt)} className={inputClass('mt-1')} value={draft.profileId} onChange={e=>changeRecordProfile(e.target.value)}><option value="">Choose an assigned profile</option>{options.profiles.filter(p=>current.some(a=>a.profile_id===p.id) || p.id===draft.profileId).map(p=><option key={p.id} value={p.id}>{p.label}{!p.connected?' (disconnected)':''}</option>)}</select></label>
          <label className="text-sm">Record type<select disabled={Boolean(draft.expectedUpdatedAt)} className={inputClass('mt-1')} value={draft.source} onChange={e=>{const source=e.target.value as BidSource;setDraft({...draft,source,stage:source==='bid'?'draft':'received',handlerId:source==='bid'?selectedAssignment?.bidder_id ?? '':''})}}>{Object.entries(BID_SOURCES).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
          <label className="text-sm">Handled by<select required className={inputClass('mt-1')} value={draft.handlerId} onChange={e=>setDraft({...draft,handlerId:e.target.value})}><option value="">Choose who handled it</option>{recordHandlers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="text-sm">Status<select className={inputClass('mt-1')} value={draft.stage} onChange={e=>setDraft({...draft,stage:e.target.value as BidStage})}>{Object.entries(BID_STAGES).filter(([id])=>draft.source!=='bid'||id!=='received').map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
          <label className="text-sm sm:col-span-2">Job or enquiry title<input required maxLength={240} className={inputClass('mt-1')} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
          <label className="text-sm sm:col-span-2">Upwork job, proposal or conversation link<input required type="url" maxLength={1500} placeholder="https://www.upwork.com/…" className={inputClass('mt-1')} value={draft.referenceUrl} onChange={e=>setDraft({...draft,referenceUrl:e.target.value})}/></label>
          <label className="text-sm">Client name (optional)<input maxLength={160} className={inputClass('mt-1')} value={draft.clientName} onChange={e=>setDraft({...draft,clientName:e.target.value})}/></label>
        </div>
        {selectedAssignment && <p className="text-sm text-soft">Primary bidder: <strong>{name(selectedAssignment.bidder_id)}</strong>. Recording a different enquiry handler does not change the primary bidder.</p>}
        <label className="block text-sm">Follow-up notes (optional)<textarea rows={3} maxLength={5000} className={inputClass('mt-1')} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})}/></label>
        {!current.length && !draft.expectedUpdatedAt && <p className="text-sm text-soft">An owner must assign a profile before records can be added.</p>}
        <button className={buttonClass('primary')} disabled={!selectedAssignment || !draft.handlerId}>{pending?'Saving…':'Save record'}</button>
      </fieldset>
    </form>}
    <section className="rounded-xl border bg-surface p-5"><h2 className="font-semibold">Current profile assignments</h2>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-2">Profile</th><th className="p-2">Primary bidder</th><th className="p-2">Other enquiry handlers</th><th className="p-2">Since</th></tr></thead><tbody>{current.map(a=><tr key={a.id} className="border-b"><td className="p-2">{profileName(a.profile_id)}</td><td className="p-2">{name(a.bidder_id)}</td><td className="p-2">{a.handler_ids.filter(id=>id!==a.bidder_id).map(name).join(', ') || 'Primary bidder only'}</td><td className="p-2">{new Date(a.starts_at).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}</td></tr>)}</tbody></table></div>
      {!current.length && <p className="py-4 text-sm text-soft">No bidding profiles assigned yet.{owner?' Use Assign a profile to start.':' Ask an owner to assign your bidding profile.'}</p>}
    </section>
    <section className="rounded-xl border bg-surface p-5"><h2 className="font-semibold">Bids, invitations and direct enquiries</h2>
      <p className="mt-1 text-sm text-soft">Newest records first · Page {page} · {records.length} records on this page</p>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b">{['Recorded','Job / enquiry','Type','Profile','Primary bidder','Handled by','Status',''].map((label,i)=><th key={i} className="p-2">{label}</th>)}</tr></thead><tbody>{records.map(r=><tr key={r.id} className="border-b align-top"><td className="whitespace-nowrap p-2">{new Date(r.created_at).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}</td><td className="min-w-44 p-2"><a className="underline" href={r.reference_url} target="_blank" rel="noopener noreferrer">{r.title}</a>{r.client_name && <div className="text-soft">{r.client_name}</div>}</td><td className="p-2">{BID_SOURCES[r.source]}</td><td className="p-2">{profileName(r.profile_id)}</td><td className="p-2">{name(r.primary_bidder_id)}</td><td className="p-2">{name(r.handler_id)}</td><td className="p-2">{BID_STAGES[r.stage]}</td><td className="p-2"><button className={buttonClass('quiet','sm')} disabled={pending} onClick={()=>edit(r)}>Edit</button></td></tr>)}</tbody></table></div>
      {!records.length && <p className="py-4 text-sm text-soft">No records on this page. Use Add bidding record to log your work.</p>}
      <div className="mt-4 flex gap-3">{page>1 && <Link className={buttonClass()} href={`/bidding/tracker?page=${page-1}`}>Previous</Link>}{more && <Link className={buttonClass()} href={`/bidding/tracker?page=${page+1}`}>Next</Link>}</div>
    </section>
    <p className="text-sm text-soft">Upwork import, Connects reconciliation and Loomz sync will be added separately. No estimated Connects or conversions are filled automatically.</p>
  </div>
}
