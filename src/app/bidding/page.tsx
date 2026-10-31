import Link from 'next/link'
import { AppShell } from '@/components/app-shell'
import { BiddingTeam } from '@/components/bidding-team'
import { Notice, PageHead } from '@/components/ui'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { BiddingMember } from '@/lib/bidding'

export default async function BiddingPage() {
  const user = await requireUser({ allowBidding: true })
  const owner = user.role === 'owner'
  const db = await createClient()
  const members: BiddingMember[] = []
  let failed = false
  for(let start=0;;start+=500){
    const {data,error} = await db.from('bidding_members').select('*').order('user_id').range(start,start+499)
    if(error){failed=true;break}
    members.push(...(data ?? []))
    if((data?.length ?? 0)<500)break
  }
  // RLS decides which reporting rows are visible. Fetch names only for those IDs.
  const admin = createAdminClient()
  const accounts: {id:string;full_name:string|null;email:string;is_active:boolean;role:string}[]=[]
  if(!failed && members.length){
    for(let start=0;;start+=500){
      let query=admin.from('app_users').select('id,full_name,email,is_active,role').order('id').range(start,start+499)
      query=query.in('id',members.map(m=>m.user_id))
      const {data,error}=await query
      if(error){failed=true;break}
      accounts.push(...(data ?? []))
      if((data?.length ?? 0)<500)break
    }
  }
  const names=new Map(accounts.map(a=>[a.id,a]))
  return <AppShell user={user} area="bidding">
    <PageHead title="Bidding" meta="Your bidding workspace · Owners oversee managers and bidders · Team leads are optional" />
    {failed ? <Notice tone="stop">Could not load bidding setup. Refresh before making changes.</Notice> :
      !owner && !members.some(m=>m.user_id===user.id) ? <Notice>Your bidding access has not been assigned yet. Ask a portal owner to add you to the bidding team.</Notice> : <>
        <BiddingTeam people={members.map(m=>({...m,name:names.get(m.user_id)?.full_name || names.get(m.user_id)?.email || 'Account',active:names.get(m.user_id)?.is_active ?? false}))}
          accounts={owner ? accounts.filter(a=>a.is_active).map(a=>({id:a.id,name:a.full_name || a.email,email:a.email})) : []} canManage={owner} statusProtectedIds={[user.id,...accounts.filter(a=>a.role==='owner').map(a=>a.id)]} />
        {owner && <p className="mt-5 text-sm text-soft">Use Add bidding team to add people. <Link className="underline" href="/account">Add portal owners from your account</Link>.</p>}
        <p className="mt-5 text-sm"><Link className="underline" href="/bidding/tracker">Open Profiles &amp; records</Link> to assign primary bidders and record bids, invitations and direct enquiries.</p>
        <p className="mt-3 text-sm text-soft">Job search, proposal submission, Connects tracking and Loomz sync are not connected yet.</p>
      </>}
  </AppShell>
}
