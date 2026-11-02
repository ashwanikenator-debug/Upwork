import Link from 'next/link'
import {redirect} from 'next/navigation'
import {AppShell} from '@/components/app-shell'
import {PageHead,Notice,Panel} from '@/components/ui'
import {KeywordDashboard} from '@/components/keyword-dashboard'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {pagedRead} from '@/lib/paged-read'
import {savedRankingReference} from '@/lib/keyword-rankings'
import {readIdBatches} from '@/lib/batched-read'

export default async function RankingsPage({searchParams}:{searchParams:Promise<{reference?:string}>}){
 const {reference}=await searchParams
 const user=await requireUser({allowBidding:true})
 if(user.role!=='owner')redirect('/bidding')
 const db=await createClient()
 const [options,keywords,targets,feedback]=await Promise.all([db.rpc('bidding_tracker_options',{}),pagedRead((from,to)=>db.from('bidding_ranking_keywords').select('*').order('created_at').order('id').range(from,to)),pagedRead((from,to)=>db.from('bidding_profile_keywords').select('*').order('profile_id').order('keyword_id').range(from,to)),db.from('profile_feedback_entries').select('id,profile_id,contract_title,rating,ended_on,created_at').lt('rating',4.5).order('created_at',{ascending:false}).limit(50)])
 const account=savedRankingReference(options.data?.profiles??[],reference)
 // Fetch the selected context only; changing the selector reloads this saved view.
 const runs=account?await db.from('bidding_ranking_runs').select('*').eq('reference_profile_id',account).order('started_at',{ascending:false}).limit(600):{data:[],error:null}
 const results=await readIdBatches(runs.data?.filter(r=>r.kind==='ranking').map(r=>r.id)??[],ids=>pagedRead((from,to)=>db.from('bidding_ranking_results').select('*').in('run_id',ids).order('run_id').order('profile_id').range(from,to)))

 return <AppShell user={user} area="bidding" wide>
  <PageHead title="Profile visibility" meta="Management view · Upwork keyword positions and job demand"/>
  {options.error||keywords.error||runs.error||targets.error||results.error||!options.data?<Notice tone="stop">Could not load visibility metrics. <Link href="/bidding/rankings" className="underline">Retry</Link></Notice>:<KeywordDashboard initialReference={account} profiles={options.data.profiles} keywords={(keywords.data??[]).filter(k=>(k.active&&k.is_default)||targets.data?.some(t=>t.keyword_id===k.id))} targets={targets.data??[]} runs={runs.data??[]} results={results.data??[]}/>}
  <Panel title="Client feedback to review" hint="Management watch threshold: recorded ratings below 4.5 / 5" className="mt-5">
   {feedback.error?<Notice tone="stop">Could not load recorded feedback. Refresh to retry.</Notice>:feedback.data?.length?<ul className="space-y-3 text-sm">{feedback.data.map(f=><li key={f.id} className="flex flex-wrap justify-between gap-2 border-b border-line pb-3"><span><strong>{options.data?.profiles.find(p=>p.id===f.profile_id)?.label??'Profile'}</strong> · {f.contract_title}</span><Link className="text-warn underline" href={`/performance/${f.profile_id}`}>{f.rating} / 5 · Review feedback</Link></li>)}</ul>:<p className="text-sm text-soft">No ratings below the watch threshold are recorded here. This does not confirm that all Upwork feedback is positive.</p>}
   <p className="mt-3 text-xs leading-5 text-soft">These are staff-recorded reviews. Full automatic client-feedback monitoring is not connected: the available Upwork profile history is a limited sample. <Link href="/performance" className="underline">Open profile performance</Link> to record and review client feedback.</p>
  </Panel>
 </AppShell>
}
