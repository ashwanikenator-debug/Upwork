import test from 'node:test'
import assert from 'node:assert/strict'
import {rankingCheckState,searchNotFound,keywordCheckSummary,savedRankingReference,profileKey,parseRankingPage,rankProfiles,positionChange,parseDemandPage,countDemand} from './keyword-rankings.ts'
test('organic positions exclude paid placements, same profile can appear in both',()=>{
 const results=rankProfiles([{id:'a',profileUrl:'https://www.upwork.com/freelancers/~abc'},{id:'b',profileUrl:'https://www.upwork.com/freelancers/~missing'},{id:'c',profileUrl:null}],[{profile_key:'~abc',boosted:true},{profile_key:'~other',boosted:false},{profile_key:'~abc',boosted:false}],true)
 assert.equal(results[0].organic_position,2);assert.equal(results[0].result_position,3);assert.equal(results[0].boosted_position,1)
 assert.equal(results[1].status,'not_found');assert.equal(results[2].status,'identity_missing')
})
test('partial scan cannot claim absence; missing identity and paid flags fail closed',()=>{
 assert.equal(rankProfiles([{id:'a',profileUrl:'https://www.upwork.com/freelancers/~a'}],[],false)[0].status,'incomplete')
 assert.throws(()=>parseRankingPage({freelancers:[{profile_key:'~a'}],hasMore:false}))
 assert.equal(profileKey('https://evil.example/freelancers/~a'),null)
 assert.equal(profileKey('https://www.upwork.com/freelancers/~a?tracking=x'),'~a')
 assert.equal(positionChange(3,7),4);assert.equal(positionChange(8,2),-6);assert.equal(positionChange(null,2),null)
})
test('job demand uses published timestamp, exact half-open window and unique identities',()=>{
 const page=parseDemandPage({jobs:[{id:'a',published_date:'2026-10-22T18:30:00Z'},{id:'b',published_date:'2026-10-29T18:30:00Z'},{id:'c',published_date:'2026-10-24T10:00:00Z'}],pageInfo:{hasNextPage:true,endCursor:'10'}})
 assert.equal(countDemand([...page.jobs,page.jobs[0]],'2026-10-23T00:00:00+05:30','2026-10-30T00:00:00+05:30'),2)
 assert.equal(page.cursor,'10')
 assert.throws(()=>parseDemandPage({jobs:[{id:'a',created_date:'2026-10-24'}],pageInfo:{hasNextPage:false}}))
 assert.throws(()=>parseDemandPage({jobs:[],pageInfo:{hasNextPage:false},filters_ignored:['title']}))
})

import {profileKeywordVisibility,type RankingKeyword,type RankingRun,type RankingResult} from './keyword-rankings.ts'
const keywords:RankingKeyword[]=['seo','local','audit'].map(id=>({id,query:id,active:true,created_at:'2026-10-01'}))
const run=(id:string,keyword_id:string,status:RankingRun['status']='complete',reference_profile_id='ref',started_at='2026-10-30T10:00:00Z'):RankingRun=>({id,keyword_id,status,reference_profile_id,kind:'ranking',started_at,finished_at:started_at,checked_count:25,organic_checked:25,error:null,window_start:null,window_end:null,job_count:null})
const observation=(run_id:string,organic_position:number|null,boosted_position:number|null=null,profile_id='profile'):RankingResult=>({run_id,profile_id,organic_position,boosted_position,result_position:organic_position,status:organic_position!==null||boosted_position!==null?'found':'not_found'})

test('check status distinguishes failed attempts from unchecked and explains timed automatic retry',()=>{
 const failed={...run('failed','seo','failed'),error:'Search could not be verified.'}
 assert.equal(rankingCheckState({attempt:failed},[],'seo').label,'Check failed')
 assert.equal(rankingCheckState({},[],'seo').label,'Not checked')
 const queued={keyword_id:'seo',status:'queued',error:'Request budget paused.',retry_at:'2026-11-04T00:00:00Z'}
 const state=rankingCheckState({attempt:failed},[queued],'seo',Date.parse('2026-11-03T12:00:00Z'))
 assert.equal(state.label,'Paused · automatic retry')
 assert.equal(state.reason,queued.error)
 assert.equal(state.retryAt,queued.retry_at)
 assert.equal(rankingCheckState({attempt:failed},[queued],'different-keyword').label,'Check failed')
})

test('new saved checks suppress obsolete queue entries and expired retry messages',()=>{
 const saved=run('saved','seo','partial','ref','2026-11-03T09:49:00Z')
 const job={keyword_id:'seo',status:'queued',error:'Previously paused before any search.',retry_at:'2026-11-03T06:32:00Z',requested_at:'2026-11-02T12:50:00Z'}
 const state=rankingCheckState({run:saved,attempt:saved},[job],'seo',Date.parse('2026-11-03T11:00:00Z'))
 assert.equal(state.updateLabel,null);assert.equal(state.reason,null);assert.equal(state.retryAt,null)
 assert.match(state.label,/25 results checked \(partial scan\)/)
 const fresh=rankingCheckState({run:saved,attempt:saved},[{...job,requested_at:'2026-11-03T10:00:00Z'}],'seo',Date.parse('2026-11-03T11:00:00Z'))
 assert.equal(fresh.updateLabel,'Fresh check queued');assert.equal(fresh.reason,null);assert.equal(fresh.retryAt,null)
 assert.match(fresh.label,/partial scan/)
})

test('explicit fresh requests are not satisfied by a search already running when requested',()=>{
 const saved={...run('saved','seo','partial','ref','2026-11-03T09:48:00Z'),finished_at:'2026-11-03T09:49:00Z'}
 const job={keyword_id:'seo',status:'queued',error:null,requested_at:'2026-11-03T09:48:30Z',fresh_required:true}
 assert.equal(rankingCheckState({run:saved},[job],'seo').updateLabel,'Fresh check queued')
 assert.equal(rankingCheckState({run:saved},[{...job,fresh_required:false}],'seo').updateLabel,null)
})
test('profile overview counts unique organic keywords, excludes other accounts and separates paid matches',()=>{
 const runs=[run('old','seo','complete','ref','2026-10-29T10:00:00Z'),run('new','seo'),run('paid','local'),run('foreign','audit','complete','other')]
 const summary=profileKeywordVisibility('profile','ref',keywords,runs,[observation('old',8),observation('new',4,2),observation('paid',null,3),observation('foreign',1),observation('new',1,null,'someone-else')])
 assert.equal(summary.organicCount,1)
 assert.equal(summary.paidCount,2)
 assert.equal(summary.completeCount,2)
 assert.equal(summary.unavailableCount,1)
 assert.equal(summary.rows[0].result?.organic_position,4)
 assert.equal(summary.rows[0].change,4)
})
test('overview retains complete observations after failed or partial attempts; unknown is not complete zero',()=>{
 const summary=profileKeywordVisibility('profile','ref',keywords,[run('baseline','seo','complete','ref','2026-10-28T10:00:00Z'),run('partial','seo','partial'),run('failed','seo','failed','ref','2026-10-31T10:00:00Z'),run('partial-local','local','partial')],[observation('baseline',6),observation('partial',3),{...observation('partial-local',null),status:'incomplete'}])
 assert.equal(summary.organicCount,1)
 assert.equal(summary.rows[0].result?.organic_position,6)
 assert.equal(summary.rows[0].attempt.status,'failed')
 assert.equal(summary.completeCount,1)
 assert.equal(summary.partialCount,1)
 assert.equal(summary.unavailableCount,1)
 assert.equal(summary.rows[1].result,undefined)
 assert.match(rankingCheckState(summary.rows[1],[],'local').label,/Check incomplete/)
 const empty=profileKeywordVisibility('profile','ref',keywords,[],[])
 assert.equal(empty.observedCount,0)
 assert.equal(empty.lastObservedAt,null)
})


test('saved ranking account is stable when background run order changes',()=>{
 const profiles=[{id:'b',label:'B profile',connected:true},{id:'a',label:'A profile',connected:true},{id:'old',label:'Old',connected:false}]
 assert.equal(savedRankingReference(profiles),'a')
 assert.equal(savedRankingReference([...profiles].reverse()),'a')
 assert.equal(savedRankingReference(profiles,'b'),'b')
 assert.equal(savedRankingReference(profiles,'old'),'a')
 assert.equal(savedRankingReference([]),'')
})


test('checked keyword summary includes partial observations once and retains them after a failure',()=>{
 const now=Date.parse('2026-11-02T12:00:00Z')
 const runs=[run('complete','seo','complete','ref','2026-11-01T10:00:00Z'),run('partial','local','partial','ref','2026-11-01T11:00:00Z'),run('older','local','partial','ref','2026-10-30T11:00:00Z'),run('failed','local','failed','ref','2026-11-02T10:00:00Z'),run('foreign','audit','complete','other','2026-11-01T10:00:00Z')]
 const summary=keywordCheckSummary([...keywords,keywords[0]],runs,'ref',now)
 assert.deepEqual(summary,{total:3,checked:2,complete:1,partial:1,unchecked:1})
})

test('checked summary respects the seven-day window and separates completed empty searches from failed attempts',()=>{
 const now=Date.parse('2026-11-02T12:00:00Z')
 const runs=[run('stale','seo','complete','ref','2026-10-26T12:00:00Z'),{...run('zero','local','complete','ref','2026-11-01T10:00:00Z'),checked_count:0},{...run('incomplete','audit','partial','ref','2026-11-01T10:00:00Z'),checked_count:0},run('running','audit','running','ref','2026-11-02T10:00:00Z'),{...run('demand','audit','complete','ref','2026-11-01T10:00:00Z'),kind:'demand' as const}]
 assert.deepEqual(keywordCheckSummary(keywords,runs,'ref',now),{total:3,checked:1,complete:1,partial:0,unchecked:2})
 assert.equal(keywordCheckSummary(keywords,[run('future','seo','complete','ref','2026-11-03T00:00:00Z')],'ref',now).checked,0)
})

test('disabled automatic checks retain saved positions and do not show a retry promise',()=>{
 const state=rankingCheckState({run:run('saved','seo','partial')},[{keyword_id:'seo',status:'queued',error:'Old request limit pause',retry_at:'2099-01-01T00:00:00Z',automation_paused:true}],'seo')
 assert.equal(state.updateLabel,'Automatic checks off');assert.equal(state.retryAt,null)
 assert.match(state.label,/partial scan/);assert.match(state.reason??'',/off in Automation controls/)
})

test('a completed absence states the checked range',()=>{
 assert.match(searchNotFound(100),/first 100 result slots checked/)
 assert.match(searchNotFound(14),/all 14 results checked/)
})
