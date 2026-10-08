import assert from 'node:assert/strict'
import {test} from 'node:test'
import {chatMemberOptionLabel, type ChatMember} from './chat-member-label.ts'

const first:ChatMember={id:'a',full_name:'Abhishek',email:'a@example.test',role:'team_member'}
const second:ChatMember={...first,id:'b',email:'b@example.test'}
const lead:ChatMember={id:'lead',full_name:'Rajat',email:'lead@example.test',role:'team_lead'}
const other:ChatMember={...lead,id:'other',full_name:'Bhawna'}
const members=[first,second,lead,other]
test('same-name team members display their own reporting lead',()=>{
  const reporting=[{user_id:'a',lead_id:'lead'},{user_id:'b',lead_id:'other'}]
  assert.equal(chatMemberOptionLabel(first,members,reporting),'Abhishek · TL: Rajat')
  assert.equal(chatMemberOptionLabel(second,members,reporting),'Abhishek · TL: Bhawna')
})
test('missing reporting is distinct from unavailable data or inactive lead',()=>{
  assert.equal(chatMemberOptionLabel(first,members,[]),'Abhishek · TL not assigned')
  assert.equal(chatMemberOptionLabel(first,members,null),'Abhishek · TL unavailable')
  assert.equal(chatMemberOptionLabel(first,members,[{user_id:'a',lead_id:'inactive'}]),'Abhishek · TL unavailable')
})
test('non-member roles and missing names have clear fallback labels',()=>{
  assert.equal(chatMemberOptionLabel(lead,members,[]),'Rajat · Team lead')
  assert.equal(chatMemberOptionLabel({...first,role:'manager'},members,[]),'Abhishek · Manager')
  assert.equal(chatMemberOptionLabel({...first,full_name:null},members,[]),'a@example.test · TL not assigned')
})
