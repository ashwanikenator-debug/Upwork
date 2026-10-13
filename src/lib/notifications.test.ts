import assert from 'node:assert/strict'
import test from 'node:test'
import { EMPTY_FEED, newUnreadAlerts, notificationHref, notificationTitle, readWatermark, type PortalNotification } from './notifications.ts'
const alert:PortalNotification={id:'a',user_id:'u',contract_id:'contract & #/1',activation_version:1,kind:'activated',created_at:'2026-10-01',read_at:null,sequence_id:10,event_key:null,actor_id:null,title:null,body:null,href:null,action_required:true}
test('notification URLs encode contracts and reject arbitrary or external hrefs',()=>{
  assert.equal(notificationHref({...alert,kind:'client_message',room_id:'room_a/b?c'}),'/inbox/room_a%2Fb%3Fc')
  assert.equal(notificationHref(alert),'/workload?project=contract%20%26%20%23%2F1#projects')
  assert.equal(notificationHref({...alert,contract_id:null,href:'https://evil.example'}),'/workload')
  assert.equal(notificationHref({...alert,contract_id:null,href:'/team?member=11111111-1111-1111-1111-111111111111'}),'/team?member=11111111-1111-1111-1111-111111111111')
})
test('only newly arrived unread events qualify for a popup or chime',()=>{
  const feed={...EMPTY_FEED,items:[alert,{...alert,id:'read',sequence_id:11,read_at:'now'}],latestSequence:11}
  assert.deepEqual(newUnreadAlerts(feed,9).map((n)=>n.id),['a'])
  assert.deepEqual(newUnreadAlerts(feed,11),[])
  assert.equal(notificationTitle({...alert,title:'Your project has been assigned'}),'Your project has been assigned')
  assert.match(notificationTitle(alert),/active/)
})
test('watermarks preserve zero and reject corrupt storage values',()=>{
  assert.equal(readWatermark('0'),0);assert.equal(readWatermark('42'),42)
  for(const bad of [null,'','-1','NaN','1.5','Infinity'])assert.equal(readWatermark(bad),null)
})
