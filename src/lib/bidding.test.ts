import {test} from 'node:test'
import assert from 'node:assert/strict'
import {biddingTeam,type BiddingPerson,type BiddingRole} from './bidding.ts'
const person=(id:string,role:BiddingRole,parent:string|null):BiddingPerson=>({user_id:id,name:id,bidding_role:role,parent_id:parent,active:true,updated_by:null,updated_at:''})
const people=[person('m1','manager',null),person('m2','manager',null),person('l1','team_lead','m1'),person('l2','team_lead','m2'),person('b1','bidder','l1'),person('b2','bidder','l2')]

test('manager filters include direct bidders while a selected team lead excludes them',()=>{
  const mixed=[...people,person('direct1','bidder','m1'),person('direct2','bidder','m2')]
  assert.deepEqual(biddingTeam(mixed,'m1','').bidders.map(p=>p.user_id),['b1','direct1'])
  assert.deepEqual(biddingTeam(mixed,'m1','l1').bidders.map(p=>p.user_id),['b1'])
  assert.equal(biddingTeam(mixed,'','').bidders.length,4)
  assert.deepEqual(biddingTeam([person('m1','manager',null),person('direct1','bidder','m1')],'m1','').bidders.map(p=>p.user_id),['direct1'])
})
test('manager selection contains only its team leads and bidders',()=>{
  const team=biddingTeam(people,'m1','')
  assert.deepEqual(team.leads.map(p=>p.user_id),['l1'])
  assert.deepEqual(team.bidders.map(p=>p.user_id),['b1'])
})
test('changing manager cannot keep a stale team lead from another manager',()=>{
  assert.deepEqual(biddingTeam(people,'m2','l1').bidders.map(p=>p.user_id),['b2'])
})
test('team lead selection narrows bidders and empty teams stay empty',()=>{
  assert.deepEqual(biddingTeam(people,'','l1').bidders.map(p=>p.user_id),['b1'])
  assert.deepEqual(biddingTeam(people,'missing','').bidders,[])
})
