import test from 'node:test'
import assert from 'node:assert/strict'
import {biddingRecordSchema,normaliseUpworkReference,eligibleRecordHandlers,type BiddingProfileAssignment,type TrackerOptions} from './bidding-tracker.ts'

test('Upwork references reject deceptive hosts, credentials and executable URLs',()=>{
  for(const url of ['javascript:alert(1)','https://upwork.com.evil.test/jobs/1','https://evil.test/?upwork.com','https://name:secret@upwork.com/jobs/1','http://upwork.com/jobs/1','https://www.upwork.com/'])assert.throws(()=>normaliseUpworkReference(url))
  assert.equal(normaliseUpworkReference('https://upwork.com/jobs/~123/?utm_source=test#x'),'https://www.upwork.com/jobs/~123')
  assert.equal(normaliseUpworkReference('https://www.upwork.com/ab/messages?room=123'),'https://www.upwork.com/ab/messages?room=123')
})
test('received invitations are distinct from submitted bids',()=>{
  const record={profileId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',handlerId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',source:'invitation',stage:'received',title:'SEO enquiry',referenceUrl:'https://www.upwork.com/jobs/~123',clientName:'',notes:''}
  assert.ok(biddingRecordSchema.safeParse(record).success)
  assert.equal(biddingRecordSchema.safeParse({...record,source:'bid'}).success,false)
  assert.ok(biddingRecordSchema.safeParse({...record,source:'bid',stage:'submitted'}).success)
})
test('only primary bidder handles bids; designated active handlers handle enquiries',()=>{
  const assignment={bidder_id:'primary',handler_ids:['handler','inactive']} as BiddingProfileAssignment
  const people=[{id:'primary',active:true},{id:'handler',active:true},{id:'inactive',active:false},{id:'unrelated',active:true}] as TrackerOptions['people']
  assert.deepEqual(eligibleRecordHandlers(assignment,people,'bid').map(p=>p.id),['primary'])
  assert.deepEqual(eligibleRecordHandlers(assignment,people,'invitation').map(p=>p.id),['primary','handler'])
})
