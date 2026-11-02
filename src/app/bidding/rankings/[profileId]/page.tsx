import Link from 'next/link'
import {notFound} from 'next/navigation'
import {z} from 'zod'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {AppShell} from '@/components/app-shell'
import {PageHead,Panel,Notice,buttonClass} from '@/components/ui'
import {RankingKeywordManager} from '@/components/ranking-keyword-manager'
import {ProfileContentControls} from '@/components/profile-content-controls'
import {pagedRead} from '@/lib/paged-read'
import {nextWeeklyRefresh} from '@/lib/visibility-refresh'
import {keywordPresence,cleanProfileText,phraseCount,contentCoverage} from '@/lib/profile-content-audit'
import {profileKeywordVisibility,type RankingRun} from '@/lib/keyword-rankings'
import {formatDateTime} from '@/lib/format'

export default async function ProfileAuditPage({params,searchParams}:{params:Promise<{profileId:string}>;searchParams:Promise<{reference?:string}>}){
 const user=await requireUser({allowBidding:true}),{profileId}=await params,{reference}=await searchParams
 if(!z.uuid().safeParse(profileId).success)notFound()
 const db=await createClient(),access=await db.rpc('can_view_bidding_profile_content',{p_profile:profileId})
 if(access.error)return <AppShell user={user} area="bidding"><Notice tone="stop">Could not verify profile access. Please refresh and try again.</Notice></AppShell>
 if(!access.data)notFound()
 const manageAccess=await db.rpc('can_manage_profile_keywords',{p_profile:profileId})
 const canManageKeywords=!manageAccess.error&&manageAccess.data===true
 const [options,content,catalog,targets]=await Promise.all([db.rpc('bidding_tracker_options',{}),db.from('bidding_profile_content').select('*').eq('profile_id',profileId).maybeSingle(),pagedRead((from,to)=>db.from('bidding_ranking_keywords').select('*').order('created_at').order('id').range(from,to)),pagedRead((from,to)=>db.from('bidding_profile_keywords').select('*').eq('profile_id',profileId).order('keyword_id').range(from,to))])
 const keywords={data:(catalog.data??[]).filter(k=>targets.data?.some(t=>t.keyword_id===k.id)),error:catalog.error??targets.error}
 const profile=options.data?.profiles.find(p=>p.id===profileId)
 if(options.error||content.error||keywords.error)return <AppShell user={user} area="bidding"><Notice tone="stop">Could not load the saved profile review. Please refresh and try again.</Notice></AppShell>
 if(!profile)notFound()
 // The access gate above permits only this profile. Never return other profiles' results.
 const admin=createAdminClient(),observations=await admin.from('bidding_ranking_results').select('*').eq('profile_id',profileId).order('run_id').limit(2000)
 const runs:RankingRun[]=[];let failed=!!observations.error
 const ids=(observations.data??[]).map(r=>r.run_id)
 for(let offset=0;offset<ids.length;offset+=40){const batch=await admin.from('bidding_ranking_runs').select('*').in('id',ids.slice(offset,offset+40));if(batch.error)failed=true;else runs.push(...(batch.data??[]))}
 runs.sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at))
 const account=user.role!=='owner'?profileId:reference&&z.uuid().safeParse(reference).success?reference:runs[0]?.reference_profile_id??profileId
 const batch=await db.from('bidding_visibility_batches').select('*').eq('profile_id',profileId).order('created_at',{ascending:false}).limit(1).maybeSingle()
 const queue=batch.data?await db.from('bidding_visibility_jobs').select('*').eq('batch_id',batch.data.id):{data:[],error:null}
 const visibility=profileKeywordVisibility(profileId,account,keywords.data??[],runs,observations.data??[]),rawSaved=content.data,saved=rawSaved?{...rawSaved,title:cleanProfileText(rawSaved.title),description:cleanProfileText(rawSaved.description),skills:rawSaved.skills.map(cleanProfileText).filter((v):v is string=>!!v),employment_text:cleanProfileText(rawSaved.employment_text)}:null
 const rows=visibility.rows.map(row=>({...row,title:keywordPresence(saved?.title,row.keyword.query),description:keywordPresence(saved?.description,row.keyword.query),skills:keywordPresence(saved?.skills.join(' '),row.keyword.query),portfolio:keywordPresence(saved?.portfolio_text,row.keyword.query),employment:keywordPresence(saved?.employment_text,row.keyword.query)}))
 const coverage=contentCoverage([saved?.title,saved?.description,saved?.skills.join(' '),saved?.portfolio_text,saved?.employment_text],rows.map(r=>r.keyword.query))
 const titleRepeats=rows.filter(r=>(phraseCount(saved?.title,r.keyword.query)??0)>1)
 const label=(value:boolean|null)=>value===null?'Data unavailable':value?'Phrase found':'Phrase not found'
 const titleMatches=rows.filter(r=>r.title),descriptionMatches=rows.filter(r=>r.description),opportunities=rows.filter(r=>r.title===false&&(r.description||r.skills||r.portfolio))
 return <AppShell user={user} area="bidding" wide>
  <PageHead title={profile.label} meta={`${profile.username||'Username not added'} · Profile review & recommendations`}/>
  <div className="mb-5 flex flex-wrap gap-2"><Link className={buttonClass()} href={user.role==='owner'?'/bidding/rankings':'/bidding/tracker'}>Back to profiles</Link>{profile.profileUrl&&<a className={buttonClass()} href={profile.profileUrl} target="_blank" rel="noreferrer">Open Upwork profile</a>}</div>
  <div className="space-y-5">
   <div className="grid gap-3 sm:grid-cols-3">{[['Connection',profile.connected?'Connected':'Disconnected'],['Organic keywords observed',failed?'Unavailable':visibility.observedCount?`${visibility.organicCount} / ${rows.length}`:'Not checked'],['Profile content saved',formatDateTime(saved?.fetched_at)]].map(([heading,value])=><div key={heading} className="rounded-xl border border-line bg-surface p-4"><p className="text-xs text-soft">{heading}</p><p className="mt-2 font-semibold">{value}</p></div>)}</div>
   {canManageKeywords&&<RankingKeywordManager profileId={profileId} referenceId={account} keywords={keywords.data}/>}
   {canManageKeywords&&<ProfileContentControls profileId={profileId} portfolio={saved?.portfolio_text??null} connected={profile.connected} allowPortfolio={user.role==='owner'}/>}
   <Panel title="Update schedule" hint="Weekly automatic refresh starts every Monday at 6:00 am India time. Checks are spread out within API limits.">
    <p className="text-sm">Next scheduled start: {formatDateTime(nextWeeklyRefresh())}</p>
    {batch.error||queue.error?<Notice tone="warn">Could not load update progress. Refresh to retry.</Notice>:batch.data?<p className="mt-2 text-sm text-soft">Latest request: {formatDateTime(batch.data.created_at)} · {queue.data?.filter(j=>j.status==='complete').length} complete · {queue.data?.filter(j=>j.status==='queued'||j.status==='running').length} pending · {queue.data?.filter(j=>j.status==='partial'||j.status==='failed').length} need review. Refresh saved results to see progress.</p>:<p className="mt-2 text-sm text-soft">No refresh requested yet.</p>}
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
   <Panel title="Recommended next steps" hint="Automated content checks · Guidance for review, not an Upwork ranking score">
    <div className="grid gap-4 md:grid-cols-2">
     <div><h3 className="text-sm font-semibold">What is already covered</h3><p className="mt-2 text-sm text-soft">{saved?.title?`Title mentions ${titleMatches.length} tracked phrases${titleMatches.length?': '+titleMatches.map(r=>r.keyword.query).join(', '):''}.`:'Title data is unavailable.'} {saved?.description?`Description mentions ${descriptionMatches.length} tracked phrases.`:'Description data is unavailable.'} Keep accurate, relevant wording that explains the service clearly.</p></div>
     <div><h3 className="text-sm font-semibold">Title focus</h3><p className="mt-2 text-sm text-soft">{opportunities.length?`${opportunities.slice(0,4).map(r=>r.keyword.query).join(', ')} appear elsewhere in the saved content but not in the title. If one is a core service, consider using it naturally in a focused title.`:saved?.title?'Choose the main service you actually deliver; a title does not need every tracked keyword.':'Fetch the title before deciding what to change.'}</p></div>
     <div><h3 className="text-sm font-semibold">Description and proof</h3><p className="mt-2 text-sm text-soft">{saved?.description?'Review the opening lines below: make the client problem, service and intended outcome clear. Support relevant services with genuine examples and measurable results you can substantiate.':'Description data is unavailable; no specific omission can be confirmed yet.'}</p></div>
     <div><h3 className="text-sm font-semibold">Portfolio and skills</h3><p className="mt-2 text-sm text-soft">{saved?.portfolio_text?'The table checks your manually supplied portfolio text. For relevant services without a phrase match, review the project title and explanation; add examples of your own work only.':'Portfolio data is unavailable. Add a CRM copy for review before concluding that proof is missing.'} Keep skill tags relevant to work you can deliver.</p></div>
    </div>
    <p className="mt-4 text-xs leading-5 text-soft">Do not repeat keywords merely to fill gaps, claim skills or results you cannot demonstrate, or stop bidding solely because a search did not show the profile. These checks find literal phrases, not intent or synonyms. They do not predict Upwork’s AI recommendations or guarantee projects.</p>
    <p className="mt-3 text-xs text-soft">Guidance: <a className="underline" href="https://support.upwork.com/hc/en-us/articles/360016252373-How-to-build-your-freelancer-profile-the-essentials" target="_blank" rel="noreferrer">Upwork profile essentials</a> · <a className="underline" href="https://www.upwork.com/resources/upwork-profiles-why-a-great-title-and-overview-can-make-a-difference/" target="_blank" rel="noreferrer">Titles and overviews</a></p>
   </Panel>
   <Panel title="Keywords, content and visibility" hint="Tracked keywords are candidates; use only those relevant to this person’s services.">
    {failed&&<Notice tone="stop">Ranking history could not be loaded. Refresh to retry.</Notice>}
    <p className="mb-3 text-xs text-soft">Search context: {options.data?.profiles.find(p=>p.id===account)?.label??'Saved search account'} · {visibility.completeCount} / {rows.length} complete checks. Rankings depend on the search account and filters. Portfolio matches use a manual CRM copy.</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="border-b border-line text-xs text-soft"><tr>{['Keyword','Title','Description','Skills','Portfolio','Employment history','Organic rank','Paid slot','Last checked / coverage','Suggested next step'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.keyword.id} className="border-b border-line"><td className="p-3 font-medium">{r.keyword.query}</td>{[r.title,r.description,r.skills,r.portfolio,r.employment].map((v,i)=><td key={i} className={`p-3 text-xs ${v?'text-ok':'text-soft'}`}>{label(v)}{v!==null&&<span className="mt-1 block text-faint">{phraseCount([saved?.title,saved?.description,saved?.skills.join(' '),saved?.portfolio_text,saved?.employment_text][i],r.keyword.query)} mentions</span>}</td>)}<td className="p-3">{failed?'Unavailable':r.result?.organic_position!=null?`#${r.result.organic_position}`:r.result?.status==='not_found'?`Not found in ${r.run?.checked_count} results`:r.run?'Coverage incomplete':'Not checked'}</td><td className="p-3">{failed?'—':r.result?.boosted_position??'—'}</td><td className="p-3 text-xs text-soft">{failed?'Unavailable':<>{formatDateTime(r.run?.finished_at)}<br/>{r.run?.status??'Not checked'}</>}</td><td className="min-w-56 p-3 text-xs text-soft">{!saved?.fetched_at?'Fetch content before assessing changes.':r.title&&r.description?'Keep relevant wording; review supporting portfolio evidence.':r.title&&r.description===false?'Explain this title service in the description, with genuine deliverables and evidence.':r.description||r.skills||r.portfolio?'If this is a core service, consider a natural title mention; avoid adding every phrase.':'Confirm this service fits the person’s expertise before targeting it.'}</td></tr>)}</tbody></table></div>
   </Panel>
   <Panel title="Saved profile content" hint="Read-only view. Suggestions and CRM notes do not change your Upwork profile."><h3 className="text-sm font-semibold">Title</h3><p className="mt-2 text-sm">{saved?.title??'Data unavailable'}</p><h3 className="mt-4 text-sm font-semibold">Description</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm text-soft">{saved?.description??'Data unavailable'}</p><h3 className="mt-4 text-sm font-semibold">Employment history · available API sample</h3><p className="mt-2 whitespace-pre-wrap text-sm text-soft">{saved?.employment_text??'Data unavailable — employment history was not supplied in the saved response.'}</p><h3 className="mt-4 text-sm font-semibold">Skills</h3><p className="mt-2 text-sm text-soft">{saved?.skills.length?saved.skills.join(' · '):'Data unavailable'}</p><details className="mt-4"><summary className="cursor-pointer text-sm font-semibold">Portfolio text · manual CRM copy</summary><p className="mt-2 text-xs text-soft">Updated: {formatDateTime(saved?.portfolio_updated_at)}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm text-soft">{saved?.portfolio_text??'Data unavailable — not included in the Upwork profile response.'}</p></details></Panel>
  </div>
 </AppShell>
}
