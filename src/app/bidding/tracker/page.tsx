import Link from 'next/link'
import {AppShell} from '@/components/app-shell'
import {PageHead,Notice} from '@/components/ui'
import {BiddingTracker} from '@/components/bidding-tracker'
import {ConnectProfile} from '@/components/connect-profile'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {pagedRead} from '@/lib/paged-read'

export default async function BiddingTrackerPage({searchParams}:{searchParams:Promise<{page?:string}>}) {
  const requestedPage=Number((await searchParams).page)
  const page=Number.isInteger(requestedPage) && requestedPage>0 ? Math.min(requestedPage,10000):1
  const user=await requireUser({allowBidding:true})
  const db=await createClient()
  const [options,assignments,records,connectionAccess,chatAccess]=await Promise.all([
    db.rpc('bidding_tracker_options',{}),
    pagedRead((from,to)=>db.from('bidding_profile_assignments').select('*').order('starts_at',{ascending:false}).order('id').range(from,to)),
    db.from('bidding_records').select('*').order('created_at',{ascending:false}).order('id').range((page-1)*100,page*100),
    db.rpc('can_connect_bidding_profile',{}),
    db.rpc('has_bidding_chat_access',{}),
  ])
  const failed=options.error || assignments.error || records.error || connectionAccess.error || !options.data
  return <AppShell user={{...user,biddingChatAccess:!chatAccess.error && !!chatAccess.data}} area="bidding">
    <PageHead title="Bidding records" meta="Profiles, bids, invitations and direct enquiries" />
    {failed ? <Notice tone="stop">Could not load bidding records. <Link href="/bidding/tracker" className="underline">Try again</Link>.</Notice> :
      <>
        {connectionAccess.data && <div className="mb-5"><ConnectProfile workspace="bidding" />{chatAccess.data && <Link href="/inbox" className="mt-3 block text-sm underline">Open connected profile chats</Link>}</div>}
        <BiddingTracker options={options.data!} assignments={assignments.data ?? []} records={(records.data ?? []).slice(0,100)} page={page} more={(records.data?.length ?? 0)>100} owner={user.role==='owner'} />
      </>}
  </AppShell>
}
