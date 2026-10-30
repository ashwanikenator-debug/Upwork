import {test} from 'node:test'
import assert from 'node:assert/strict'
import {biddingInviteSchema,biddingWelcomeLink} from './bidding-invites.ts'
import {inboxScope,capabilitiesFor} from './permissions.ts'
import {welcomeMessage} from './account-email.ts'
const manager={fullName:' Manager ',email:' MANAGER@example.com ',role:'manager',parentId:null,phone:'9876543210'}
test('bidding onboarding normalizes email and phone and requires a reporting chain',()=>{
  const value=biddingInviteSchema.parse(manager)
  assert.equal(value.email,'manager@example.com');assert.equal(value.phone,'+919876543210')
  assert.equal(biddingInviteSchema.safeParse({...manager,role:'bidder'}).success,false)
  assert.equal(biddingInviteSchema.safeParse({...manager,role:'team_lead'}).success,false)
  assert.equal(biddingInviteSchema.safeParse({...manager,phone:'not a number'}).success,false)
  assert.equal(biddingInviteSchema.safeParse({...manager,role:'owner'}).success,false)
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
