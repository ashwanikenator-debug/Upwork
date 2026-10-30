import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AppShell } from '@/components/app-shell'
import { InviteMember } from '@/components/invite-member'
import { MemberPhone } from '@/components/member-phone'
import { TeamDirectory } from '@/components/team-directory'
import { Notice, PageHead, buttonClass } from '@/components/ui'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/permissions'
import { createClient } from '@/lib/supabase/server'
import type { DirectoryMember } from '@/lib/team-directory'
import { accountMailReady } from '@/lib/account-email-server'

async function allRows<T>(query: (from:number,to:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>) {
  const rows:T[]=[]
  for(let from=0;;from+=500){
    const result=await query(from,from+499)
    if(result.error)return {data:null,error:result.error}
    rows.push(...(result.data ?? []))
    if((result.data?.length ?? 0)<500)return {data:rows,error:null}
  }
}

export default async function TeamPage({searchParams}:{searchParams:Promise<{member?:string}>}) {
  const {member:initialMemberId}=await searchParams
  const user=await requireUser()
  if(!can(user,'team:manage') && user.role!=='team_lead')redirect('/?error=forbidden')
  const db=await createClient()
  if(user.role==='team_lead'){
    const {data:contact,error}=await db.from('member_contacts').select('whatsapp_phone').eq('user_id',user.id).maybeSingle()
    return <AppShell user={user}><PageHead title="My contact number" meta="Your contact details. All changes are recorded in Activity." />
      {error ? <Notice tone="stop">Could not load your number. Refresh before editing.</Notice> : <div className="max-w-md rounded-xl border bg-surface p-5"><h2 className="mb-3 font-semibold">{user.full_name || user.email}</h2><MemberPhone userId={user.id} phone={contact?.whatsapp_phone ?? null} /></div>}
    </AppShell>
  }
  const [roster,grants,profiles,assignments,contacts,reporting]=await Promise.all([
    allRows((a,b)=>db.from('app_users').select('id,email,full_name,role,is_active').neq('role','bidding_only').order('id').range(a,b)),
    allRows((a,b)=>db.from('profile_grants').select('user_id,profile_id,can_send').order('user_id').order('profile_id').range(a,b)),
    allRows((a,b)=>db.from('v_profiles').select('id,label').order('id').range(a,b)),
    allRows((a,b)=>db.from('assignments').select('assigned_to,target_id').eq('target_type','room').order('id').range(a,b)),
    allRows((a,b)=>db.from('member_contacts').select('user_id,whatsapp_phone').order('user_id').range(a,b)),
    allRows((a,b)=>db.from('team_workload_settings').select('user_id,lead_id,manager_id').order('user_id').range(a,b)),
  ])
  if(roster.error || contacts.error)return <AppShell user={user}><PageHead title="Team" /><Notice tone="stop">Could not load the complete team details. Refresh before editing members.</Notice></AppShell>
  const reportingById=new Map((reporting.data ?? []).map((r)=>[r.user_id,r]))
  const phoneById=new Map((contacts.data ?? []).map((c)=>[c.user_id,c.whatsapp_phone]))
  const labelById=new Map((profiles.data ?? []).map((p)=>[p.id,p.label]))
  const members:DirectoryMember[]=(roster.data ?? []).map((m)=>({...m,phone:phoneById.get(m.id) ?? null,
    reportingId:(m.role==='team_member' ? reportingById.get(m.id)?.lead_id : m.role==='team_lead' ? reportingById.get(m.id)?.manager_id : null) ?? null,
    assignedCount:(assignments.data ?? []).filter((a)=>a.assigned_to===m.id).length,
    profiles:(grants.data ?? []).filter((g)=>g.user_id===m.id).map((g)=>({id:g.profile_id,label:labelById.get(g.profile_id) ?? 'Profile',canSend:g.can_send})),
  }))
  const leads=members.filter((m)=>m.is_active && m.role==='team_lead').map((m)=>({id:m.id,name:m.full_name || m.email}))
  const managers=members.filter((m)=>m.is_active && m.role==='manager').map((m)=>({id:m.id,name:m.full_name || m.email}))
  return <AppShell user={user}>
    <PageHead title="Team" meta="Your people, reporting lines and access. Everything in one place." />
    <div className="mb-5 flex flex-wrap items-start justify-end gap-3 [&>section]:basis-full [&>button]:rounded-lg">
      <Link href="/workload" className={`${buttonClass()} !rounded-lg`}>View team workload →</Link>
      <InviteMember canCreateOwner={can(user,'roles:manage')} leads={leads} managers={managers} emailReady={accountMailReady()} />
    </div>
    <TeamDirectory key={initialMemberId ?? 'directory'} members={members} viewerId={user.id} initialMemberId={initialMemberId} canManageRoles={can(user,'roles:manage')} reportingAvailable={!reporting.error} accessAvailable={!grants.error && !profiles.error && !assignments.error} />
    {!reporting.error && <details className="mt-5 rounded-xl border bg-surface p-4">
      <summary className="cursor-pointer text-sm font-semibold">View reporting hierarchy <span className="ml-2 font-normal text-soft">Manager → Team lead → Member</span></summary>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{managers.map((manager)=><div key={manager.id} className="rounded-xl bg-sunk/50 p-4">
        <p className="font-semibold">{manager.name}<span className="ml-2 text-xs font-normal text-soft">Manager</span></p>
        {leads.filter((lead)=>reportingById.get(lead.id)?.manager_id===manager.id).map((lead)=><div key={lead.id} className="mt-3 border-l-2 border-accent/30 pl-3"><p className="text-sm font-medium">{lead.name}</p><p className="mt-1 text-xs leading-relaxed text-soft">{members.filter((m)=>m.is_active && m.role==='team_member' && m.reportingId===lead.id).map((m)=>m.full_name || m.email).join(', ') || 'No reporting members'}</p></div>)}
        {!leads.some((lead)=>reportingById.get(lead.id)?.manager_id===manager.id) && <p className="mt-2 text-xs text-soft">No team leads assigned yet</p>}
      </div>)}</div>
      <p className="mt-3 text-xs text-soft">Use the “Needs reporting setup” filter above for people outside this hierarchy.</p>
    </details>}
    <p className="mt-4 text-xs text-soft">Contact and account changes are logged in Activity. Team members still need reply approval.</p>
  </AppShell>
}
