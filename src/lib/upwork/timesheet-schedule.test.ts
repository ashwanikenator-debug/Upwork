import test from 'node:test'
import assert from 'node:assert/strict'
import {nextTimesheetTarget} from './timesheet-schedule.ts'
const now=new Date('2026-10-09T11:00:00Z'), profiles=[{id:'a',label:'A'},{id:'b',label:'B'}]
test('a failed first profile no longer starves every later day/profile',()=>{
  const attempts=[{profile_id:'a',work_date:'2026-10-05',outcome:'error',attempted_at:now.toISOString()}]
  const next=nextTimesheetTarget(profiles,[],[],attempts,now)!
  assert.equal(next.profile.id,'b');assert.equal(next.workDate,'2026-10-05')
})
test('requested history precedes routine backfill; future days excluded',()=>{
  const next=nextTimesheetTarget(profiles,['2026-09-21'],[],[],now)!
  assert.equal(next.workDate,'2026-09-21')
  assert.equal(nextTimesheetTarget([],[],[],[],now),null)
})
test('fresh completed days are reused without another Upwork call',()=>{
  const next=nextTimesheetTarget(profiles,[],[{profile_id:'a',work_date:'2026-10-05',fetched_at:now.toISOString(),is_complete:true}],[],now)!
  assert.equal(next.profile.id,'b')
})
test('saved days nearing expiry take precedence over additional history',()=>{
  const row={profile_id:'b',work_date:'2026-09-29',fetched_at:'2026-10-08T13:00:00Z',is_complete:true}
  assert.equal(nextTimesheetTarget(profiles,['2026-09-21'],[row],[],now)!.workDate,'2026-09-29')
})
test('failed days retry after cooldown, without continually reselecting the failure',()=>{
  const attempts=[{profile_id:'a',work_date:'2026-10-05',outcome:'error',attempted_at:'2026-10-09T09:00:00Z'}]
  const next=nextTimesheetTarget(profiles,[],[],attempts,now)!
  assert.equal(next.profile.id,'b')
})
test('truncated responses get a longer cooldown to preserve inbox request budget',()=>{
  const attempts=[{profile_id:'a',work_date:'2026-10-05',outcome:'incomplete',attempted_at:'2026-10-09T06:00:00Z'}]
  assert.notEqual(nextTimesheetTarget([profiles[0]],[],[],attempts,now)!.workDate,'2026-10-05')
})
