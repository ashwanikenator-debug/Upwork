import test from 'node:test'
import assert from 'node:assert/strict'
import {observedActivityCount} from './bidding-report-availability.ts'
import type {ImportedCounts,ImportCoverage} from './bidding-import'
const counts:ImportedCounts={bids:3,direct_messages:0,invitations:0,invitation_responses:0,provisional:3}
const coverage:ImportCoverage={profile_id:'p',period_start:'2026-11-01',period_end:'2026-11-05',fetched_at:'2026-11-05T10:00:00Z',proposals_complete:true,invitations_complete:true,direct_complete:true,issues:[]}
test('saved observations display without a complete history import',()=>{
 assert.equal(observedActivityCount('bids',counts,[null]),3)
 assert.equal(observedActivityCount('direct_messages',counts,[null]),null)
 assert.equal(observedActivityCount('invitations',counts,[null]),null)
})
test('zero requires all selected profiles and the relevant source to be checked',()=>{
 assert.equal(observedActivityCount('direct_messages',counts,[coverage]),0)
 assert.equal(observedActivityCount('direct_messages',counts,[coverage,null]),null)
 assert.equal(observedActivityCount('invitations',counts,[{...coverage,invitations_complete:false}]),null)
 assert.equal(observedActivityCount('invitations',counts,[coverage]),0)
 assert.equal(observedActivityCount('bids',null,[]),null)
})
