import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reconcileAgencyConnects,canonicalJobId} from './bidding-reconciliation.ts'
import {conversionSummary,observedConversionRate,type ImportedContract} from './bidding-conversions.ts'
test('job identities remain exact strings beyond JS integer precision',()=>assert.equal(canonicalJobId('~022106884149216754683'),'2106884149216754683'))
test('shared agency costs are allocated once only when job and submission time identify a proposal',()=>{
 const at='2026-10-05T10:00:00Z',personal={from:at,to:at,finishedAt:at,profiles:['a','b'].map(id=>({id,wallet:id,complete:true,transactions:[]}))}
 const proposal={id:'p',jobId:'99',title:null,url:null,at,status:'Accepted'}
 const proposals={from:at,to:at,finishedAt:at,profiles:['a','b'].map(id=>({id,proposals:[{...proposal,at:id==='a'?at:'2026-10-05T10:05:00Z'}],invitations:[],streams:[]}))}
 const t={at,amount:'-20',type:'Connects spent',reason:'Job application',jobId:'~0299'}
 const a=reconcileAgencyConnects(personal,proposals,{complete:true,transactions:[t]})
 assert.equal(a.audit[0].agencySpent,20);assert.equal(a.audit[1].agencySpent,0);assert.equal(a.snapshot.profiles[0].complete,false)
 proposals.profiles[1].proposals[0].at=at
 const b=reconcileAgencyConnects(personal,proposals,{complete:true,transactions:[t]});assert.equal(b.unmatchedSpent,20);assert.equal(b.audit[0].agencySpent,0)
})
test('project total deduplicates contracts; cohort rate deduplicates activity and excludes prior-period leads',()=>{
 const c:ImportedContract={profile_id:'p',contract_id:'c',started_at:'2026-10-10T00:00:00Z',title:null,status:'ACTIVE',entity_key:'e',source:'invitation',source_verified:true,activity_at:'2026-10-01T00:00:00Z'}
 const s=conversionSummary({contracts:[c,c,{...c,contract_id:'c2'},{...c,contract_id:'old',activity_at:'2026-09-01T00:00:00Z'},{...c,contract_id:'unknown',source:null,entity_key:null}],coverage:[]},'2026-10-01','2026-10-30')
 assert.equal(s.total,4);assert.equal(s.unmatched,1);assert.equal(s.sources.invitation.projects,3);assert.equal(s.sources.invitation.convertedActivities,1)
 assert.equal(observedConversionRate(1,33),'3.0%');assert.equal(observedConversionRate(0,0),null);assert.equal(observedConversionRate(2,1),null)
})
