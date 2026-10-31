'use client'

import {useEffect,useRef,useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import Link from 'next/link'
import {assignBiddingProfile,saveBiddingRecord,saveBiddingProfileUsername} from '@/app/bidding/tracker/actions'
import {BID_SOURCES,BID_STAGES,eligibleRecordHandlers,type BidSource,type BidStage,type BiddingProfileAssignment,type BiddingRecord,type TrackerOptions} from '@/lib/bidding-tracker'
import {indiaDate} from '@/lib/bidding-reports'
import {buttonClass,inputClass} from './ui'

type Props={options:TrackerOptions;assignments:BiddingProfileAssignment[];records:BiddingRecord[];owner:boolean;page:number;more:boolean}
type Draft={occurredOn:string;id:string;expectedUpdatedAt:string|null;profileId:string;handlerId:string;source:BidSource;stage:BidStage;title:string;referenceUrl:string;clientName:string;notes:string}
const blank=():Draft=>({occurredOn:indiaDate(),id:crypto.randomUUID(),expectedUpdatedAt:null,profileId:'',handlerId:'',source:'bid',stage:'draft',title:'',referenceUrl:'',clientName:'',notes:''})

export function BiddingTracker({options,assignments,records,owner,page,more}:Props) {
  const router=useRouter()
  const [assigning,setAssigning]=useState(false)
  const [profile,setProfile]=useState('')
  const [bidder,setBidder]=useState('')
  const [handlers,setHandlers]=useState<string[]>([])
  const [draft,setDraft]=useState<Draft|null>(null)
  const [message,setMessage]=useState('')
  const [identityEdit,setIdentityEdit]=useState<{id:string;value:string}|null>(null)
  const [profileSearch,setProfileSearch]=useState('')
  const [pending,startTransition]=useTransition()
  const recordForm=useRef<HTMLFormElement>(null)
  const assignmentForm=useRef<HTMLFormElement>(null)
  useEffect(()=>{if(draft?.id)recordForm.current?.scrollIntoView({block:'start',behavior:'smooth'})},[draft?.id])
  useEffect(()=>{if(assigning)assignmentForm.current?.scrollIntoView({block:'center',behavior:'smooth'})},[assigning,profile])
  const current=assignments.filter(a=>!a.ends_at)
  const matchingProfiles=options.profiles.filter(p=>`${p.label} ${p.username??''} ${p.profileUrl??''}`.toLocaleLowerCase().includes(profileSearch.trim().toLocaleLowerCase()))
  const name=(id:string)=>options.people.find(p=>p.id===id)?.name ?? 'Bidding member'
  const profileName=(id:string)=>options.profiles.find(p=>p.id===id)?.label ?? 'Profile'
  const profileOption=(p:TrackerOptions['profiles'][number])=>`${p.label}${p.username?` · ${p.username}`:''}`
  const editingRecord=records.find(r=>r.id===draft?.id)
  const selectedAssignment=editingRecord ? assignments.find(a=>a.id===editingRecord.assignment_id) : current.find(a=>a.profile_id===draft?.profileId)
  const recordHandlers=eligibleRecordHandlers(selectedAssignment,options.people,draft?.source ?? 'bid')
  if(editingRecord && !recordHandlers.some(p=>p.id===editingRecord.handler_id)) {
    const previousHandler=options.people.find(p=>p.id===editingRecord.handler_id)
    if(previousHandler)recordHandlers.push(previousHandler)
  }
  function edit(record:BiddingRecord) {
    setMessage('')
    setDraft({occurredOn:record.occurred_on??indiaDate(new Date(record.created_at)),id:record.id,expectedUpdatedAt:record.updated_at,profileId:record.profile_id,handlerId:record.handler_id,source:record.source,stage:record.stage,title:record.title,referenceUrl:record.reference_url,clientName:record.client_name ?? '',notes:record.notes ?? ''})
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
      <Link className={buttonClass()} href="/bidding/reports">Bidding report</Link>{owner && <Link className={buttonClass()} href="/bidding/rankings">Profile visibility</Link>}
    </div>
    {message && <p role="status" className="rounded-lg border bg-surface p-4 text-sm">{message}</p>}
    {options.profiles.length>0 && <section aria-labelledby="awaiting-profiles-title" className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-5 sm:px-6">
        <div>
          <div className="flex items-center gap-2.5"><h2 id="awaiting-profiles-title" className="font-semibold">Upwork profiles</h2><span className="rounded-full bg-accent-tint px-2.5 py-0.5 text-xs font-semibold text-accent">{options.profiles.length}</span></div>
          <p className="mt-1.5 text-sm text-soft">{options.profiles.filter(p=>p.connected).length} connected · {current.length} assigned · {options.profiles.filter(p=>!current.some(a=>a.profile_id===p.id)).length} awaiting assignment{!owner?' · Within your access':''}</p>
        </div>
        <label className="w-full sm:w-60"><span className="sr-only">Search profiles</span><input type="search" value={profileSearch} onChange={e=>setProfileSearch(e.target.value)} placeholder="Search name or profile ID…" className={inputClass('!rounded-lg')} /></label>
      </div>
      <ul className="grid gap-3 bg-paper/50 p-4 sm:grid-cols-2 sm:gap-4 sm:p-5 xl:grid-cols-3">
        {matchingProfiles.map(p=>{const assigned=current.find(a=>a.profile_id===p.id);return <li key={p.id} className="flex min-w-0 flex-col rounded-xl border border-line bg-surface p-4 transition-colors hover:border-line-strong">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-sm font-semibold text-accent">{p.label.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase()}</span>
            <div className="min-w-0"><h3 className="break-words text-sm font-semibold leading-5"><Link className="underline underline-offset-4" href={`/bidding/rankings/${p.id}`}>{p.label}</Link></h3><p className={`mt-1 flex items-center gap-1.5 text-xs ${p.connected?'text-ok':'text-stop'}`}><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />{p.connected?'Connected to Upwork':'Connection removed'}</p></div>
          </div>
          <div className="mt-3 min-w-0 text-xs">
            <p className="text-soft">Username / Profile ID</p>
            {owner && identityEdit?.id===p.id ? <form className="mt-2 space-y-2" onSubmit={e=>{
              e.preventDefault();setMessage('');const edit=identityEdit;startTransition(async()=>{
                try{const result=await saveBiddingProfileUsername({profileId:edit.id,username:edit.value});setMessage(result.error??'Username / Profile ID saved.');if(result.ok){setIdentityEdit(null);router.refresh()}}
                catch{setMessage('Could not confirm the save. Your entry is still here; please retry.')}
              })
            }}>
              <label><span className="sr-only">Username / Profile ID for {p.label}</span><input autoFocus maxLength={100} disabled={pending} className={inputClass('!rounded-lg')} placeholder="Enter username or profile ID" value={identityEdit.value} onChange={e=>setIdentityEdit({...identityEdit,value:e.target.value})}/></label>
              <p className="text-soft">Optional. Leave blank to clear.</p>
              <div className="flex gap-2"><button disabled={pending} className={buttonClass('primary','sm')}>{pending?'Saving…':'Save'}</button><button type="button" disabled={pending} className={buttonClass('quiet','sm')} onClick={()=>setIdentityEdit(null)}>Cancel</button></div>
            </form> : <div className="mt-1 flex flex-wrap items-center gap-2"><span className="break-all font-medium">{p.username||'Not added yet'}</span>{owner && <button type="button" disabled={pending} className="font-medium text-accent underline" aria-label={`${p.username?'Edit':'Add'} username for ${p.label}`} onClick={()=>{setIdentityEdit({id:p.id,value:p.username??''});setMessage('')}}>{p.username?'Edit':'Add username / ID'}</button>}</div>}
            {p.profileUrl && <a href={p.profileUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-accent underline-offset-2 hover:underline">Open Upwork profile <span aria-hidden="true">↗</span><span className="sr-only"> — {p.label}</span></a>}

          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <div className="min-w-0 text-xs"><p className="text-soft">Primary bidder</p><p className={`mt-1 break-words font-medium ${assigned?'text-ink':'text-soft'}`}>{assigned?name(assigned.bidder_id):'Not assigned yet'}</p></div>
            {owner && <button type="button" aria-label={`${assigned?'Reassign':'Assign'} ${p.label}`} disabled={pending || !p.connected} className={`${buttonClass('quiet','sm')} !rounded-lg`} onClick={()=>{changeAssignmentProfile(p.id);setAssigning(true)}}>{assigned?'Reassign':'Assign'} <span aria-hidden="true">→</span></button>}
          </div>
        </li>})}
      </ul>
      {!matchingProfiles.length && <div className="px-5 pb-6 text-sm text-soft">No profiles match “{profileSearch}”. <button type="button" className="font-medium text-ink underline" onClick={()=>setProfileSearch('')}>Clear search</button></div>}
    </section>}
    {owner && assigning && <form ref={assignmentForm} className="space-y-4 rounded-xl border bg-surface p-5" onSubmit={e=>{
      e.preventDefault();setMessage('');startTransition(async()=>{
        try{const result=await assignBiddingProfile({profileId:profile,bidderId:bidder,handlerIds:handlers});setMessage(result.error ?? 'Profile assignment saved. Existing records keep their original primary bidder.');if(result.ok){setAssigning(false);router.refresh()}}
        catch{setMessage('Could not confirm the assignment. Refresh and check the profile before retrying.')}
      })
    }}>
      <h2 className="font-semibold">Assign a bidding profile</h2>
      <p className="text-sm text-soft">One primary bidder handles bids. Other designated people can handle invitations and direct enquiries. Reassignment takes effect now; existing records keep their original attribution.</p>
      <fieldset disabled={pending} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">Connected profile<select required className={inputClass('mt-1')} value={profile} onChange={e=>changeAssignmentProfile(e.target.value)}><option value="">Choose a profile</option>{options.profiles.filter(p=>p.connected).map(p=><option key={p.id} value={p.id}>{profileOption(p)}</option>)}</select></label>
          <label className="text-sm">Primary bidder<select required className={inputClass('mt-1')} value={bidder} onChange={e=>setBidder(e.target.value)}><option value="">Choose a bidder or manager</option>{options.people.filter(p=>p.active && (p.role==='bidder' || p.role==='manager')).map(p=><option key={p.id} value={p.id}>{p.name}{p.role==='manager'?' · Manager':''}</option>)}</select></label>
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
          <label className="text-sm">Profile<select required disabled={Boolean(draft.expectedUpdatedAt)} className={inputClass('mt-1')} value={draft.profileId} onChange={e=>changeRecordProfile(e.target.value)}><option value="">Choose an assigned profile</option>{options.profiles.filter(p=>current.some(a=>a.profile_id===p.id) || p.id===draft.profileId).map(p=><option key={p.id} value={p.id}>{profileOption(p)}{!p.connected?' (disconnected)':''}</option>)}</select></label>
          <label className="text-sm">Record type<select disabled={Boolean(draft.expectedUpdatedAt)} className={inputClass('mt-1')} value={draft.source} onChange={e=>{const source=e.target.value as BidSource;setDraft({...draft,source,stage:source==='bid'?'draft':'received',handlerId:source==='bid'?selectedAssignment?.bidder_id ?? '':''})}}>{Object.entries(BID_SOURCES).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
          <label className="text-sm">Handled by<select required className={inputClass('mt-1')} value={draft.handlerId} onChange={e=>setDraft({...draft,handlerId:e.target.value})}><option value="">Choose who handled it</option>{recordHandlers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="text-sm">Activity date (India time)<input required type="date" min="2000-01-01" max={indiaDate()} className={inputClass('mt-1')} value={draft.occurredOn} onChange={e=>setDraft({...draft,occurredOn:e.target.value})}/></label>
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
    <section className="rounded-xl border bg-surface p-5"><h2 className="font-semibold">Bids, invitations and direct messages</h2>
      <p className="mt-1 text-sm text-soft">Newest records first · Page {page} · {records.length} records on this page</p>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b">{['Activity date','Job / enquiry','Type','Profile','Primary bidder','Handled by','Status',''].map((label,i)=><th key={i} className="p-2">{label}</th>)}</tr></thead><tbody>{records.map(r=><tr key={r.id} className="border-b align-top"><td className="whitespace-nowrap p-2">{r.occurred_on??indiaDate(new Date(r.created_at))}</td><td className="min-w-44 p-2"><a className="underline" href={r.reference_url} target="_blank" rel="noopener noreferrer">{r.title}</a>{r.client_name && <div className="text-soft">{r.client_name}</div>}</td><td className="p-2">{BID_SOURCES[r.source]}</td><td className="p-2">{profileName(r.profile_id)}</td><td className="p-2">{name(r.primary_bidder_id)}</td><td className="p-2">{name(r.handler_id)}</td><td className="p-2">{BID_STAGES[r.stage]}</td><td className="p-2"><button className={buttonClass('quiet','sm')} disabled={pending} onClick={()=>edit(r)}>Edit</button></td></tr>)}</tbody></table></div>
      {!records.length && <p className="py-4 text-sm text-soft">No records on this page. Use Add bidding record to log your work.</p>}
      <div className="mt-4 flex gap-3">{page>1 && <Link className={buttonClass()} href={`/bidding/tracker?page=${page-1}`}>Previous</Link>}{more && <Link className={buttonClass()} href={`/bidding/tracker?page=${page+1}`}>Next</Link>}</div>
    </section>
    <p className="text-sm text-soft">Upwork import, Connects reconciliation and Loomz sync will be added separately. No estimated Connects or conversions are filled automatically.</p>
  </div>
}
