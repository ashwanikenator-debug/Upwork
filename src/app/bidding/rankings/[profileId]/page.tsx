import Link from 'next/link'
import {notFound} from 'next/navigation'
import {z} from 'zod'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {AppShell} from '@/components/app-shell'
import {PageHead,Panel,Notice,buttonClass} from '@/components/ui'
import {ProfileBenchmarkReview} from '@/components/profile-benchmark-review'
import type {PublicContent} from '@/lib/profile-benchmarks'
import {RankingKeywordManager} from '@/components/ranking-keyword-manager'
import {SavedRankingProgress} from '@/components/saved-ranking-progress'
import {ProfileContentControls} from '@/components/profile-content-controls'
import {pagedRead} from '@/lib/paged-read'
import {readIdBatches} from '@/lib/batched-read'
import {AUTOMATION_FREQUENCIES} from '@/lib/bidding-automations'
import {keywordPresence,cleanProfileText,phraseCount,contentCoverage} from '@/lib/profile-content-audit'
import {profileKeywordVisibility,rankingCheckState} from '@/lib/keyword-rankings'
import {formatDateTime} from '@/lib/format'

export default async function ProfileAuditPage({params,searchParams}:{params:Promise<{profileId:string}>;searchParams:Promise<{reference?:string}>}){
 const user=await requireUser({allowBidding:true}),{profileId}=await params,{reference}=await searchParams
 if(!z.uuid().safeParse(profileId).success)notFound()
 const db=await createClient(),access=await db.rpc('can_view_bidding_profile_content',{p_profile:profileId})
 if(access.error)return <AppShell user={user} area="bidding"><Notice tone="stop">Could not verify profile access. Please refresh and try again.</Notice></AppShell>
 if(!access.data)notFound()
 const account=user.role!=='owner'?profileId:reference&&z.uuid().safeParse(reference).success?reference:profileId
 // Authorization stays per request; only independent, authorized saved-data reads run together.
 const admin=createAdminClient()
 const [manageAccess,options,content,catalog,targets,batch,benchmarks,runRead,contextBatches,schedule]=await Promise.all([
  db.rpc('can_manage_profile_keywords',{p_profile:profileId}),db.rpc('bidding_tracker_options',{}),db.from('bidding_profile_content').select('*').eq('profile_id',profileId).maybeSingle(),
  pagedRead((from,to)=>db.from('bidding_ranking_keywords').select('*').order('created_at').order('id').range(from,to)),pagedRead((from,to)=>db.from('bidding_profile_keywords').select('*').eq('profile_id',profileId).order('keyword_id').range(from,to)),
  db.from('bidding_visibility_batches').select('*').eq('profile_id',profileId).order('created_at',{ascending:false}).limit(1).maybeSingle(),db.from('bidding_benchmarks').select('*').eq('profile_id',account).order('created_at',{ascending:false}).limit(100),
  admin.from('bidding_ranking_runs').select('*').eq('reference_profile_id',account).eq('kind','ranking').order('started_at',{ascending:false}).limit(600),
  db.from('bidding_visibility_batches').select('id,created_at,priority_at,force_refresh').eq('profile_id',account).order('created_at',{ascending:false}).limit(100),
  db.rpc('bidding_automation_schedule',{p_profile:profileId}),
 ])
 const canManageKeywords=!manageAccess.error&&manageAccess.data===true
 const keywords={data:(catalog.data??[]).filter(k=>targets.data?.some(t=>t.keyword_id===k.id)).map(k=>({...k,priority:targets.data!.find(t=>t.keyword_id===k.id)!.priority})).sort((a,b)=>Number(b.priority==='primary')-Number(a.priority==='primary')||a.query.localeCompare(b.query)),error:catalog.error??targets.error}
 const profile=options.data?.profiles.find(p=>p.id===profileId)
 if(options.error||content.error||keywords.error)return <AppShell user={user} area="bidding"><Notice tone="stop">Could not load the saved profile review. Please refresh and try again.</Notice></AppShell>
 if(!profile)notFound()
 // Never load another profile's observations through the service client.
 const runs=runRead.data??[]
 const [observations,queue,rankingQueue]=await Promise.all([
  readIdBatches(runs.map(r=>r.id),ids=>pagedRead((from,to)=>admin.from('bidding_ranking_results').select('*').eq('profile_id',profileId).in('run_id',ids).order('run_id').range(from,to))),
  batch.data?db.from('bidding_visibility_jobs').select('*').eq('batch_id',batch.data.id):Promise.resolve({data:[],error:null}),
  contextBatches.error?Promise.resolve({data:[],error:contextBatches.error}):readIdBatches((contextBatches.data??[]).map(b=>b.id),ids=>pagedRead((from,to)=>db.from('bidding_visibility_jobs').select('*').in('batch_id',ids).in('status',['queued','running']).order('id').range(from,to))),
 ])
 const failed=!!runRead.error||!!observations.error
 const comparisonRunIds=new Set((benchmarks.data??[]).map(b=>b.run_id))
 const visibility=profileKeywordVisibility(profileId,account,keywords.data??[],runs,observations.data??[]),rawSaved=content.data,saved=rawSaved?{...rawSaved,title:cleanProfileText(rawSaved.title),description:cleanProfileText(rawSaved.description),skills:rawSaved.skills.map(cleanProfileText).filter((v):v is string=>!!v),employment_text:cleanProfileText(rawSaved.employment_text),portfolio_text:rawSaved.audit_sections?.sections.portfolio??rawSaved.portfolio_text}:null
 const rows=visibility.rows.map(row=>({...row,title:keywordPresence(saved?.title,row.keyword.query),description:keywordPresence(saved?.description,row.keyword.query),skills:keywordPresence(saved?.skills.join(' '),row.keyword.query),portfolio:keywordPresence(saved?.portfolio_text,row.keyword.query),employment:keywordPresence(saved?.employment_text,row.keyword.query)}))
 const contextOrder=new Map((contextBatches.data??[]).map((b,i)=>[b.id,i]))
 const rankingJobs=[...(rankingQueue.data??[])].sort((a,b)=>(contextOrder.get(a.batch_id)??100)-(contextOrder.get(b.batch_id)??100)).map(job=>{const batch=contextBatches.data?.find(b=>b.id===job.batch_id);return{...job,automation_paused:!!job.automation_key&&schedule.data?.some(s=>s.key===job.automation_key&&!s.enabled),fresh_required:batch?.force_refresh??false,requested_at:batch?.force_refresh?batch.priority_at??batch.created_at:batch?.created_at}})
 const checkState=(row:typeof rows[number])=>rankingCheckState(row,rankingJobs,row.keyword.id)
 const activeChecks=rows.map(checkState).filter(s=>s.updateLabel!==null&&s.updateLabel!=='Automatic checks off')
 const nextRetry=activeChecks.some(s=>!s.retryAt)?null:activeChecks.map(s=>s.retryAt!).sort()[0]??null
 const rankedKeywords=rows.filter(r=>r.result?.organic_position!=null),otherKeywords=rows.filter(r=>r.result?.organic_position==null)
 const coverage=contentCoverage([saved?.title,saved?.description,saved?.skills.join(' '),saved?.portfolio_text,saved?.employment_text],rows.map(r=>r.keyword.query))
 const titleRepeats=rows.filter(r=>(phraseCount(saved?.title,r.keyword.query)??0)>1)
 const own:PublicContent|null=saved?{name:profile.label,capturedAt:saved.fetched_at??saved.audit_sections?.capturedAt,sections:{title:saved.title,overview:saved.description,skills:saved.skills.join('\n'),portfolio:saved.audit_sections?.sections.portfolio??saved.portfolio_text,employment:saved.audit_sections?.sections.employment??saved.employment_text??null,education:saved.audit_sections?.sections.education??null,workHistory:saved.audit_sections?.sections.workHistory??null,catalog:null,certifications:null}}:null
 const label=(value:boolean|null)=>value===null?'Data unavailable':value?'Phrase found':'Phrase not found'
 const titleMatches=rows.filter(r=>r.title),descriptionMatches=rows.filter(r=>r.description),opportunities=rows.filter(r=>r.keyword.priority==='primary'&&r.title===false&&(r.description||r.skills||r.portfolio))
 return <AppShell user={user} area="bidding" wide>
  <PageHead title={profile.label} meta={`${profile.username||'Username not added'} · Profile review & recommendations`}/>
  <div className="mb-5 flex flex-wrap gap-2"><Link className={buttonClass()} href={user.role==='owner'?`/bidding/rankings?reference=${account}`:'/bidding/tracker'}>Back to profiles</Link>{profile.profileUrl&&<a className={buttonClass()} href={profile.profileUrl} target="_blank" rel="noreferrer">Open Upwork profile</a>}</div>
  <div className="space-y-5">
   <div className="grid gap-3 sm:grid-cols-3">{[['Connection',profile.connected?'Connected':'Disconnected'],['Organic keywords observed',failed?'Unavailable':visibility.observedCount?`${visibility.organicCount} / ${rows.length}`:'Not checked'],['Profile content saved',formatDateTime(saved?.fetched_at)]].map(([heading,value])=><div key={heading} className="rounded-xl border border-line bg-surface p-4"><p className="text-xs text-soft">{heading}</p><p className="mt-2 font-semibold">{value}</p></div>)}</div>
   {!!rankingQueue.error&&<Notice tone="stop">Automatic check status could not be loaded. Saved positions below are retained.</Notice>}
   <Panel title="Keyword rankings" hint={`Saved positions observed using ${options.data?.profiles.find(p=>p.id===account)?.label??'the selected profile'}. Lower organic positions are better; opening this page does not run a search.`}>
    <SavedRankingProgress pending={activeChecks.length>0} retryAt={nextRetry}/>
    {failed?<Notice tone="stop">Saved rankings could not be loaded. Refresh saved results to retry.</Notice>:<>
     {rankedKeywords.length?<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{rankedKeywords.map(r=><div key={r.keyword.id} className="rounded-xl border border-line p-4"><p className="break-words text-sm font-semibold">{r.keyword.query}</p><p className="mt-1 text-xs text-soft">{r.keyword.priority==='primary'?'Primary':'Secondary'}</p><p className="mt-2 text-2xl font-semibold text-action">Organic #{r.result!.organic_position}</p>{r.result?.boosted_position!=null&&<p className="mt-1 text-xs text-soft">Paid slot {r.result.boosted_position}</p>}<p className="mt-2 text-xs text-soft">Checked: {formatDateTime(r.run?.finished_at)}</p><p className="mt-1 text-xs text-soft">Complete scan</p></div>)}</div>:<p className="text-sm text-soft">No organic position has been saved for this profile in the selected search context yet. This does not mean the profile has no visibility.</p>}
     {!!otherKeywords.length&&<details className="mt-4 rounded-lg border border-line p-3" open={!rankedKeywords.length}><summary className="cursor-pointer text-sm font-medium">Other keywords ({otherKeywords.length}) · check status</summary><ul className="mt-3 divide-y divide-line">{otherKeywords.map(r=><li key={r.keyword.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm"><span className="font-medium">{r.keyword.query}<span className="ml-2 text-xs font-normal text-soft">{r.keyword.priority==='primary'?'Primary':'Secondary'}</span></span><span className="text-right text-xs text-soft">{r.result?.boosted_position!=null?`Paid slot ${r.result.boosted_position} · no organic rank observed`:checkState(r).label}<span className="mt-1 block">{formatDateTime(r.run?.finished_at)}</span>{checkState(r).updateLabel&&<span className="mt-1 block text-soft">{checkState(r).updateLabel}</span>}{checkState(r).reason&&<span className="mt-1 block text-warn">{checkState(r).reason}</span>}{checkState(r).retryAt&&<span className="mt-1 block">Automatic retry: {formatDateTime(checkState(r).retryAt)}</span>}</span></li>)}</ul></details>}
     <p className="mt-3 text-xs text-soft">Only completed searches appear here. Each search checks up to 100 results.</p>
    </>}
   </Panel>
   <Panel title="Keyword focus for this profile" hint="Primary = the main services to focus on. Secondary = supporting services. These are your choices, not Upwork ranking labels.">
    <div className="grid gap-4 md:grid-cols-2">{(['primary','secondary'] as const).map(priority=><div key={priority} className="rounded-lg border border-line p-4"><h3 className="text-sm font-semibold">{priority==='primary'?'Primary keywords · up to 3':'Secondary keywords'}</h3><div className="mt-3 flex flex-wrap gap-2">{keywords.data.filter(k=>k.priority===priority).map(k=><span key={k.id} className={`rounded-full px-3 py-1 text-xs ${priority==='primary'?'bg-action/10 text-action':'bg-sunk text-soft'}`}>{k.query}</span>)}</div>{!keywords.data.some(k=>k.priority===priority)&&<p className="mt-2 text-sm text-soft">{priority==='primary'?'Not selected yet. Your manager or owner can choose 2–3 main services using Edit below.':'No supporting keywords selected.'}</p>}</div>)}</div>
   </Panel>
   {canManageKeywords&&<RankingKeywordManager profileId={profileId} referenceId={account} keywords={keywords.data}/>}
   {canManageKeywords&&<ProfileContentControls profileId={profileId} portfolio={rawSaved?.portfolio_text??null} connected={profile.connected} allowPortfolio={user.role==='owner'}/>}
   <Panel title="Update schedule" hint="Saved rankings remain available. Scheduled starts queue updates within API limits; manual Fetch latest can request a fresh check.">
    {schedule.error?<Notice tone="warn">Could not load saved schedules. Refresh to retry.</Notice>:<div className="grid gap-3 sm:grid-cols-2">{(schedule.data??[]).filter(s=>s.key==='rankings'||s.key==='profile_content').map(s=><div key={s.key} className="rounded-lg border border-line p-3 text-sm"><strong>{s.key==='rankings'?'Keyword rankings':'Profile content'}</strong><p className="mt-1 text-soft">{!s.enabled?'Automatic updates off':`${s.cadence==='event'?'On change':AUTOMATION_FREQUENCIES[s.cadence]} · ${s.local_time.slice(0,5)} India time`}</p>{s.enabled&&<p className="mt-1 text-xs text-soft">Next scheduled start: {formatDateTime(s.next_run_at)}</p>}</div>)}</div>}
    {user.role==='owner'&&<Link href="/bidding/automations" className="mt-3 inline-block text-sm underline">Manage all bidding frequencies &amp; on/off controls</Link>}
    {batch.error||queue.error?<Notice tone="warn">Could not load update progress. Refresh to retry.</Notice>:batch.data?<p className="mt-2 text-sm text-soft">Latest request: {formatDateTime(batch.data.priority_at??batch.data.created_at)} · {queue.data?.filter(j=>j.status==='complete').length} complete · {queue.data?.filter(j=>j.status==='queued'||j.status==='running').length} pending · {queue.data?.filter(j=>j.status==='partial'||j.status==='failed').length} need review. Refresh saved results to see progress.</p>:<p className="mt-2 text-sm text-soft">No refresh requested yet.</p>}
    {queue.data?.some(j=>j.status==='failed'||j.status==='partial')&&<Notice tone="warn">Some updates are incomplete. Saved data is retained; use Fetch latest to retry after pending checks finish.</Notice>}
   </Panel>
   {!saved?.fetched_at&&<Notice tone="warn">Profile content has not been saved yet. Your bidding manager or owner can use “Fetch latest content & rankings”. Missing content is not evidence that a keyword is absent from Upwork.</Notice>}
   {saved?.fetched_at&&<p className="text-xs text-soft">Review the saved date before making changes; this is a snapshot, not a live view of Upwork.</p>}
   <Panel title="Keyword coverage & repetition" hint="CRM content review score; Upwork search positions are shown separately.">
    <p className="text-2xl font-semibold">{coverage.score===null?'Unavailable':`${coverage.score} / 100`}</p>
    <p className="mt-2 text-sm text-soft">{coverage.covered??'Unknown'} of {coverage.total} unique target keywords appear in the available content ({coverage.availableFields} of 5 sections supplied). Each keyword counts once; repetition earns no extra points. Missing sections are not assumed empty. Coverage reflects your chosen keyword list and does not predict search rank or projects.</p>
    {titleRepeats.length>0&&<Notice tone="warn">Review repeated title phrases: {titleRepeats.map(r=>r.keyword.query).join(', ')}. Keep the title focused and readable; include only services you actually deliver.</Notice>}
    <p className="mt-2 text-xs text-soft">The table shows exact phrase counts. Review wording in context; there is no verified ideal keyword count or density for Upwork. Project wins alone do not establish that keyword repetition caused a higher rank.</p>
   </Panel>
   <Panel title="Your target keywords in this profile" hint="These are keywords you selected for this profile. Content matches and search rankings are different measurements.">
    <div className="grid gap-4 md:grid-cols-2">{[{heading:'Found in title',matches:titleMatches,text:saved?.title},{heading:'Found in description',matches:descriptionMatches,text:saved?.description}].map(({heading,matches,text})=><div key={heading} className="rounded-xl border border-line p-4">
     <h3 className="text-sm font-semibold">{heading}</h3>
     <p className="mt-2 text-2xl font-semibold">{matches.length}<span className="ml-2 text-sm font-normal text-soft">of {rows.length} target keywords</span></p>
     <div className="mt-3 flex flex-wrap gap-2">{matches.map(r=>{const count=phraseCount(text,r.keyword.query);return <span className="max-w-full break-words rounded-full bg-ok/10 px-3 py-1 text-xs text-ok" key={r.keyword.id}>{r.keyword.query}<span className="ml-1 font-semibold">· {count} {count===1?'time':'times'}</span></span>})}</div>
    </div>)}</div>
    <p className="mt-3 text-xs text-soft">The number beside each keyword shows how many times it appears in that saved section. The card total counts each target keyword once. Phrases can overlap; these are content counts, not search rankings.</p>
    <details className="mt-4 rounded-lg bg-sunk p-4"><summary className="cursor-pointer text-sm font-medium">What should be reviewed?</summary><p className="mt-2 text-sm text-soft">{opportunities.length?`${opportunities.map(r=>r.keyword.query).join(', ')} appear elsewhere in your content but not in the title. Review only those that are core services; your title does not need every target keyword.`:'Keep your title focused on the services you actually deliver.'}</p><p className="mt-2 text-sm text-soft">Support relevant services with genuine examples and results. Portfolio data availability and section-by-section comparison appear below.</p></details>
   </Panel>
   {benchmarks.error?<Notice tone="warn">Could not load Top-5 comparison. Refresh saved results to retry.</Notice>:<ProfileBenchmarkReview benchmarks={benchmarks.data??[]} keywords={keywords.data??[]} own={own} observations={(observations.data??[]).filter(result=>comparisonRunIds.has(result.run_id)).flatMap(result=>{const run=runs.find(r=>r.id===result.run_id&&r.reference_profile_id===account&&r.kind==='ranking');return run?[{runId:run.id,position:result.organic_position,checkedCount:run.checked_count,status:run.status,resultStatus:result.status,checkedAt:run.finished_at??run.started_at}]:[]})} context={options.data?.profiles.find(p=>p.id===account)?.label??'Saved search account'}/>}
   <Panel title="Keywords, content and visibility" hint="Tracked keywords are candidates; use only those relevant to this person’s services.">
    {failed&&<Notice tone="stop">Ranking history could not be loaded. Refresh to retry.</Notice>}
    <p className="mb-3 text-xs text-soft">Search context: {options.data?.profiles.find(p=>p.id===account)?.label??'Saved search account'} · {visibility.completeCount} / {rows.length} complete checks. Rankings depend on the search account and filters. Portfolio content may be a saved public sample or a manual CRM copy; compare the dates.</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="border-b border-line text-xs text-soft"><tr>{['Keyword','Title','Description','Skills','Portfolio','Employment history','Organic rank','Paid slot','Last checked / coverage','Suggested next step'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.keyword.id} className="border-b border-line"><td className="p-3 font-medium">{r.keyword.query}<span className="mt-1 block text-xs font-normal text-soft">{r.keyword.priority==='primary'?'Primary':'Secondary'}</span></td>{[r.title,r.description,r.skills,r.portfolio,r.employment].map((v,i)=><td key={i} className={`p-3 text-xs ${v?'text-ok':'text-soft'}`}>{label(v)}{v!==null&&<span className="mt-1 block text-faint">{phraseCount([saved?.title,saved?.description,saved?.skills.join(' '),saved?.portfolio_text,saved?.employment_text][i],r.keyword.query)} mentions</span>}</td>)}<td className="p-3">{failed?'Unavailable':r.result?.organic_position!=null?`#${r.result.organic_position}`:checkState(r).label}</td><td className="p-3">{failed?'—':r.result?.boosted_position??'—'}</td><td className="p-3 text-xs text-soft">{failed?'Unavailable':<>{formatDateTime(r.run?.finished_at)}<br/>{r.run?.status??'Not checked'}{r.run?.finished_at&&<span className="mt-1 block">Reuse until: {formatDateTime(new Date(Date.parse(r.run.finished_at)+7*86400_000).toISOString())}</span>}{checkState(r).updateLabel&&<span className="mt-1 block text-soft">{checkState(r).updateLabel}</span>}{checkState(r).reason&&<span className="mt-1 block text-warn">{checkState(r).reason}</span>}{checkState(r).retryAt&&<span className="mt-1 block">Automatic retry: {formatDateTime(checkState(r).retryAt)}</span>}</>}</td><td className="min-w-56 p-3 text-xs text-soft">{!saved?.fetched_at?'Fetch content before assessing changes.':r.keyword.priority!=='primary'?'Supporting keyword: explain it where relevant. Keep the title focused on Primary services.':r.title&&r.description?'Keep relevant wording; review supporting portfolio evidence.':r.title&&r.description===false?'Explain this title service in the description, with genuine deliverables and evidence.':r.description||r.skills||r.portfolio?'If this is a core service, consider a natural title mention; avoid adding every phrase.':'Confirm this service fits the person’s expertise before targeting it.'}</td></tr>)}</tbody></table></div>
   </Panel>
   <Panel title="Saved profile content" hint="Read-only view. Suggestions and CRM notes do not change your Upwork profile."><h3 className="text-sm font-semibold">Title</h3><p className="mt-2 text-sm">{saved?.title??'Data unavailable'}</p><h3 className="mt-4 text-sm font-semibold">Description</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm text-soft">{saved?.description??'Data unavailable'}</p><h3 className="mt-4 text-sm font-semibold">Employment history · available API sample</h3><p className="mt-2 whitespace-pre-wrap text-sm text-soft">{saved?.employment_text??'Data unavailable — employment history was not supplied in the saved response.'}</p><h3 className="mt-4 text-sm font-semibold">Skills</h3><p className="mt-2 text-sm text-soft">{saved?.skills.length?saved.skills.join(' · '):'Data unavailable'}</p><details className="mt-4"><summary className="cursor-pointer text-sm font-semibold">Portfolio · saved API sample or manual CRM copy</summary><p className="mt-2 text-xs text-soft">Updated: {formatDateTime(saved?.audit_sections?.capturedAt??saved?.portfolio_updated_at)}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm text-soft">{saved?.portfolio_text??'Data unavailable — not included in the Upwork profile response.'}</p></details></Panel>
  </div>
 </AppShell>
}
