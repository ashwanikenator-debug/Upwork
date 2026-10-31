import test from 'node:test'
import assert from 'node:assert/strict'
import {personPerformance} from './bidding-person-performance.ts'
import type {UpworkBiddingReport} from './bidding-import.ts'
import type {ConnectsReport} from './bidding-connects.ts'
import type {ConversionReport} from './bidding-conversions.ts'

const people=[{id:'manager',name:'Manager',role:'manager'},{id:'bidder',name:'Bidder',role:'bidder'}]
const profiles=[{id:'a',label:'Profile A'},{id:'b',label:'Profile B'}]
const assignments=[{profile_id:'a',bidder_id:'manager',handler_ids:['manager','bidder']},{profile_id:'b',bidder_id:'bidder',handler_ids:['manager']}]
const from='2026-10-01',to='2026-10-31'
const activity:UpworkBiddingReport={statusOutcomes:[],totals:{bids:13,direct_messages:2,invitations:1,invitation_responses:1,provisional:13},profiles:[{profile_id:'a',bids:10,direct_messages:2,invitations:1,invitation_responses:1,provisional:10},{profile_id:'b',bids:3,direct_messages:0,invitations:0,invitation_responses:0,provisional:3}],coverage:[],items:[],itemCount:16,undatedInvitations:0}
const connects:ConnectsReport={profiles:profiles.map((p,i)=>({profile_id:p.id,spent_min:i?60:200,spent_max:i?61:200,returned_min:0,returned_max:1,complete:false,issues:[],fetched_at:'2026-10-31T00:00:00Z',through_at:'2026-10-30T23:00:00Z'}))}
const contract={profile_id:'a',contract_id:'one',started_at:'2026-10-29T00:00:00Z',title:'Project',status:'ACTIVE',entity_key:null,source:null,source_verified:null,activity_at:null}
const projects:ConversionReport={contracts:[contract,contract,{...contract,profile_id:'b',contract_id:'two',source:'invitation',source_verified:true}],coverage:[]}

test('primary-only responsibility avoids giving shared-handler profile totals to multiple people',()=>{
 const rows=personPerformance(people,profiles,assignments,activity,connects,projects,from,to)
 assert.deepEqual(rows.map(r=>r.activity?.bids),[10,3])
 assert.deepEqual(rows.map(r=>r.connects?.min),[200,60])
 assert.deepEqual(rows.map(r=>r.connects?.max),[200,61])
 assert.deepEqual(rows.map(r=>r.projects?.total),[1,1])
 assert.equal(rows[0].projects?.unmatched,1)
 assert.equal(rows[0].projects?.sources.direct_enquiry.projects,0)
 assert.deepEqual(rows[0].handlers.map(p=>p.id),['b'])
 assert.equal(rows[1].projects?.sources.invitation.projects,1)
})
test('profile selection excludes other profile amounts, and unavailable data stays null',()=>{
 const rows=personPerformance(people,[profiles[0]],assignments,null,null,null,from,to)
 assert.equal(rows[0].activity,null)
 assert.equal(rows[0].connects,null)
 assert.equal(rows[0].projects,null)
 assert.equal(rows[1].primary.length,0)
 assert.equal(rows[1].projects,null)
})
test('missing profile coverage preserves known values with partial flag',()=>{
 const rows=personPerformance(people,profiles,[...assignments.slice(0,1),{...assignments[1],bidder_id:'manager'}],{...activity,profiles:activity.profiles.slice(0,1)},{profiles:connects.profiles.slice(0,1)},projects,from,to)
 assert.equal(rows[0].activity?.bids,10)
 assert.equal(rows[0].activity?.partial,true)
 assert.equal(rows[0].connects?.min,200)
 assert.equal(rows[0].connects?.partial,true)
 assert.equal(rows[0].projects?.total,2)
 assert.equal(rows[0].projectsPartial,true)
})
