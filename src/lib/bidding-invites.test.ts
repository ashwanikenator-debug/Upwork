import {test} from 'node:test'
import assert from 'node:assert/strict'
import {biddingInviteSchema,biddingWelcomeLink} from './bidding-invites.ts'
import {inboxScope,capabilitiesFor} from './permissions.ts'
import {welcomeMessage} from './account-email.ts'
import {runBiddingInvites,validateBiddingRows,type BiddingInviteRow} from './bidding-invites.ts'
const manager={fullName:' Manager ',email:' MANAGER@example.com ',role:'manager',parentId:null,phone:'9876543210'}
test('bidding onboarding normalizes email and phone and requires a reporting chain',()=>{
  const value=biddingInviteSchema.parse(manager)
  assert.equal(value.email,'manager@example.com');assert.equal(value.phone,'+919876543210')
  assert.equal(biddingInviteSchema.safeParse({...manager,role:'bidder'}).success,false)
  assert.equal(biddingInviteSchema.safeParse({...manager,role:'team_lead'}).success,false)
  assert.equal(biddingInviteSchema.safeParse({...manager,phone:'not a number'}).success,false)
  assert.equal(biddingInviteSchema.safeParse({...manager,role:'owner'}).success,false)
})

const row=(id:string):BiddingInviteRow=>({id,fullName:id,email:`${id}@example.com`,phone:''})
const lead='11111111-1111-4111-8111-111111111111'
test('bulk validation rejects case-insensitive duplicates and overlarge batches before creating anyone',async()=>{
  const rows=[row('one'),{...row('two'),email:' ONE@example.com '}]
  assert.equal(Object.keys(validateBiddingRows(rows,'bidder',lead)).length,2)
  let calls=0
  await runBiddingInvites(rows,'bidder',lead,async()=>{calls++;return {ok:true}},()=>{},()=>{})
  assert.equal(calls,0)
  assert.ok(validateBiddingRows(Array.from({length:21},(_,i)=>row(`person${i}`)),'manager',null).batch)
})
test('bulk creation shares reporting choice, preserves per-person results, and never resends completed email rows',async()=>{
  const rows=[{...row('done'),result:{ok:true,emailStatus:'unknown' as const}},row('new'),row('bad')]
  const called:string[]=[], statuses:string[]=[]
  await runBiddingInvites(rows,'bidder',lead,async input=>{
    called.push(input.email);assert.equal(input.parentId,lead);assert.equal(input.role,'bidder')
    return input.email==='bad@example.com'?{error:'Inactive account'}:{ok:true,emailStatus:'accepted'}
  },(id,result)=>{statuses.push(id);assert.ok(result.ok || result.error)},()=>{})
  assert.deepEqual(called,['new@example.com','bad@example.com']);assert.deepEqual(statuses,['new','bad'])
})
test('an interrupted bulk response stops remaining accounts and prevents uncertain-row retry',async()=>{
  const rows=[row('first'),row('second'),row('third')]
  let calls=0
  await runBiddingInvites(rows,'manager',null,async()=>{calls++;if(calls===2)throw new Error('timeout');return {ok:true}},(id,result,uncertain)=>{
    const item=rows.find(r=>r.id===id)!;item.result=result;item.uncertain=uncertain
  },()=>{})
  assert.equal(calls,2);assert.equal(rows[1].uncertain,true);assert.equal(rows[2].result,undefined)
  await runBiddingInvites(rows,'manager',null,async()=>{calls++;return {ok:true}},()=>{},()=>{})
  assert.equal(calls,2)
})
test('bidding-only identity receives no client capabilities',()=>{
  assert.equal(inboxScope({role:'bidding_only'}),'none')
  assert.deepEqual(capabilitiesFor('bidding_only'),[])
})
test('welcome email points a bidding person to their workspace',()=>{
  const message=welcomeMessage({fullName:'Manager',email:'manager@example.com',password:'test-password-only',workspace:'bidding'},{from:'no-reply@example.com',loginUrl:'https://portal.example.com/login'})
  assert.match(message.text,/Bidding workspace/);assert.doesNotMatch(message.text,/project chats/)
  const link=new URL(biddingWelcomeLink('+919876543210','Manager','manager@example.com','https://portal.example.com/login',true))
  assert.equal(link.hostname,'wa.me');assert.equal(link.pathname,'/919876543210')
  assert.doesNotMatch(link.href,/test-password-only/)
})
