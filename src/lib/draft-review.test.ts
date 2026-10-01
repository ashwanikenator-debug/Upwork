import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareDraftReview } from './draft-review.ts'

const user = { id:'reviewer', role:'team_lead' as const }
const draft = { owner_id:'reviewer', status:'pending', body:'Original message', decided_at:null }

test('reviewer can edit the message without changing the original draft',()=>{
  assert.deepEqual(prepareDraftReview(user,draft,'  Edited\nmessage  ',draft.body),{body:'Edited\nmessage',edited:true})
  assert.equal(draft.body,'Original message')
  assert.deepEqual(prepareDraftReview(user,draft),{body:draft.body,edited:false})
})
test('only the addressed lead, manager or owner may edit and approve',()=>{
  for (const role of ['owner','manager','team_lead'] as const) assert.ok(!('error' in prepareDraftReview({...user,role},draft)))
  for (const role of ['bidder','team_member'] as const) assert.ok('error' in prepareDraftReview({...user,role},draft))
  assert.ok('error' in prepareDraftReview({...user,id:'other'},draft))
})
test('empty, invalid, oversized, stale and already processed reviews are refused',()=>{
  for (const body of ['', ' \n ', 123, null, 'x'.repeat(10241)]) assert.ok('error' in prepareDraftReview(user,draft,body))
  assert.ok(!('error' in prepareDraftReview(user,draft,'x'.repeat(10240))))
  assert.ok('error' in prepareDraftReview(user,draft,'Edited','Stale original'))
  for (const status of ['approved','declined','withdrawn']) assert.ok('error' in prepareDraftReview(user,{...draft,status}))
  assert.ok('error' in prepareDraftReview(user,{...draft,decided_at:'2026-10-01'}))
})
