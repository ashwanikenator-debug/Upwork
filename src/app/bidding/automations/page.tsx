import Link from 'next/link'
import {redirect} from 'next/navigation'
import {AppShell} from '@/components/app-shell'
import {BiddingAutomationControls} from '@/components/bidding-automation-controls'
import {PageHead,Panel,Notice,buttonClass} from '@/components/ui'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {AUTOMATION_TASKS} from '@/lib/bidding-automations'
import {formatDateTime} from '@/lib/format'

export default async function BiddingAutomationsPage(){
 const user=await requireUser({allowBidding:true})
 if(user.role!=='owner')redirect('/bidding')
 const db=await createClient(),result=await db.rpc('bidding_automation_dashboard',{})
 return <AppShell user={user} area="bidding" wide>
  <PageHead title="Bidding automation controls" meta="All bidding update rules in one place · Times are in India time"/>
  <div className="mb-5 flex flex-wrap gap-3"><Link className={buttonClass()} href="/bidding/rankings">Profile visibility</Link><Link className={buttonClass()} href="/bidding/reports">Bidding report</Link><Link className={buttonClass()} href="/bidding/automations">Refresh saved status</Link></div>
  <div className="mb-5"><Notice>Save controls when you want to change a rule. Viewing this page, refreshing its status or saving settings does not fetch Upwork data. Scheduled times start a queue; API limits can delay results.</Notice></div>
  {result.error||!result.data?<Notice tone="stop">Could not load automation settings. Refresh to retry; no settings have been changed.</Notice>:<>
   <BiddingAutomationControls tasks={result.data.tasks}/>
   <Panel className="mt-5" title="Recent scheduled cycles" hint="A cycle can contain many profile and keyword checks. Partial or failed checks are not counted as fully verified results.">
    {result.data.runs.length?<div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead><tr>{['Task','Scheduled start','Queued at','Progress'].map(label=><th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{result.data.runs.map(run=><tr key={run.id} className="border-t border-line"><td className="p-3">{AUTOMATION_TASKS[run.automation_key].title}</td><td className="p-3">{formatDateTime(run.due_at)}</td><td className="p-3">{formatDateTime(run.queued_at)}</td><td className="p-3">{run.total} jobs · {run.pending} pending · {run.complete} complete · {run.incomplete} incomplete</td></tr>)}</tbody></table></div>:<p className="text-sm text-soft">No cycle has been queued by these controls yet. Existing saved data and earlier requests are retained.</p>}
   </Panel>
  </>}
  <Panel className="mt-5" title="Other bidding rules" hint="These are saved-data or manual actions, not additional scheduled Upwork fetches.">
   <div className="overflow-x-auto"><table className="w-full min-w-[580px] text-left text-sm"><thead><tr><th className="p-3">Rule</th><th className="p-3">When it runs</th><th className="p-3">What it does</th></tr></thead><tbody>{[
    ['Saved keyword rankings','Reused for 7 days per keyword + search account','Opening reports does not search. A scheduled update or explicit Fetch latest may request a fresh observation sooner.'],
    ['Fetch latest content & rankings','Only when a manager or owner requests it','Manual requests remain available when automatic tasks are off; request budgets and cooldowns still apply.'],
    ['Bidding report / Person report','When opened or Refresh report is selected','Reads retained records. Saved bidding report update above controls the daily saved-data query; it does not request a full Upwork history import.'],
    ['Job demand search','Only when an owner selects Check keyword','No recurring demand-search schedule is configured.'],
    ['Content-only manual update','At most once per 24 hours; unsuccessful attempts may retry after 5 minutes','A safeguard on the separate manual update action, not an automatic schedule.'],
    ['Queue retries','When a request slot is available','Automatic waiting inside existing API limits; turning off an automatic task pauses its queued work. Running requests may finish.'],
   ].map(([rule,when,description])=><tr key={rule} className="border-t border-line"><td className="p-3 font-medium">{rule}</td><td className="p-3">{when}</td><td className="p-3 text-soft">{description}</td></tr>)}</tbody></table></div>
   <p className="mt-4 text-xs leading-5 text-soft">Turning a task off retains its saved data and queued history. Changing a frequency schedules the next future start; it does not run immediately. Missed cycles do not create a catch-up burst, and an earlier pending cycle is not duplicated. Inbox, messages and other client-management syncing keep their existing configuration.</p>
  </Panel>
 </AppShell>
}
