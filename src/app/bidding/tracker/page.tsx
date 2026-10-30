import Link from 'next/link'
import {AppShell} from '@/components/app-shell'
import {PageHead,Notice} from '@/components/ui'
import {BiddingTracker} from '@/components/bidding-tracker'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {pagedRead} from '@/lib/paged-read'

export default async function BiddingTrackerPage({searchParams}:{searchParams:Promise<{page?:string}>}) {
  const requestedPage=Number((await searchParams).page)
  const page=Number.isInteger(requestedPage) && requestedPage>0 ? Math.min(requestedPage,10000):1
  const user=await requireUser({allowBidding:true})
  const db=await createClient()
  const [options,assignments,records]=await Promise.all([
    db.rpc('bidding_tracker_options',{}),
    pagedRead((from,to)=>db.from('bidding_profile_assignments').select('*').order('starts_at',{ascending:false}).order('id').range(from,to)),
    db.from('bidding_records').select('*').order('created_at',{ascending:false}).order('id').range((page-1)*100,page*100),
  ])
  const failed=options.error || assignments.error || records.error || !options.data
  return <AppShell user={user} area="bidding">
    <PageHead title="Bidding records" meta="Profiles, bids, invitations and direct enquiries" />
    {failed ? <Notice tone="stop">Could not load bidding records. <Link href="/bidding/tracker" className="underline">Try again</Link>.</Notice> :
      <BiddingTracker options={options.data!} assignments={assignments.data ?? []} records={(records.data ?? []).slice(0,100)} page={page} more={(records.data?.length ?? 0)>100} owner={user.role==='owner'} />}
  </AppShell>
}
