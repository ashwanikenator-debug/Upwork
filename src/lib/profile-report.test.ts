import test from 'node:test'
import assert from 'node:assert/strict'
import { contractDayHours, newContractWeek, reportWeeks, verifiedWeekHours, zeroHoursEligible, type HoursDay } from './profile-report.ts'
import { reportEmailConfigured } from './report-email-config.ts'

const now = new Date('2026-10-06T08:00:00Z')
function days(): HoursDay[] {
  return reportWeeks(now).last.days.map((date) => ({profile_id:'p',week_start:'2026-09-28',work_date:date,is_complete:true,
    hours_worked:2,contract_hours:{c:0},fetched_at:now.toISOString()}))
}
const contract = {status:'ACTIVE',contract_type:'HOURLY',weekly_hours_limit:20,started_at:'2026-09-01T00:00:00Z',fetched_at:now.toISOString()}

test('new labels respect IST Monday and never change contract status', () => {
  assert.equal(newContractWeek('2026-10-04T18:30:00Z',now),'this')
  assert.equal(newContractWeek('2026-10-04T18:29:59Z',now),'last')
  assert.equal(newContractWeek('2026-09-27T18:30:00Z',now),'last')
  assert.equal(newContractWeek('2026-09-27T18:29:59Z',now),null)
  assert.equal(newContractWeek('2026-10-10',now),null)
  assert.equal(newContractWeek(null,now),null)
  assert.equal(newContractWeek('invalid',now),null)
  assert.equal(newContractWeek('2026-10-05T00:00:00Z',new Date('2026-10-12T08:00:00Z')),'last')
  assert.equal(newContractWeek('2026-10-05T00:00:00Z',new Date('2026-10-19T08:00:00Z')),null)
})
test('contract actual hours are separate from profile totals', () => {
  assert.equal(verifiedWeekHours(days(),'p',undefined,now),14)
  assert.equal(verifiedWeekHours(days(),'p','c',now),0)
  assert.equal(verifiedWeekHours(days(),'p','unknown',now),null)
  assert.equal(verifiedWeekHours(days(),'other','c',now),null)
})
test('incomplete, stale, missing, negative and invalid day values are never zero', () => {
  assert.equal(verifiedWeekHours(days().slice(1),'p','c',now),null)
  for (const update of [{is_complete:false},{fetched_at:'invalid'},{fetched_at:'2026-10-01T00:00:00Z'},
    {contract_hours:null},{contract_hours:{}},{contract_hours:{c:-1}},{contract_hours:{c:NaN}}]) {
    const rows = days(); Object.assign(rows[2],update)
    assert.equal(verifiedWeekHours(rows,'p','c',now),null)
  }
})
test('zero alert excludes new, paused, fixed, unknown and stale contracts', () => {
  assert.equal(zeroHoursEligible(contract,0,now),true)
  assert.equal(zeroHoursEligible(contract,null,now),false)
  assert.equal(zeroHoursEligible(contract,1,now),false)
  for (const update of [{status:'PAUSED'},{status:'ENDED'},{contract_type:'FIXED'},{started_at:null},
    {started_at:'2026-10-01'},{fetched_at:'2026-10-01'}]) {
    assert.equal(zeroHoursEligible({...contract,...update},0,now),false)
  }
})
test('only complete attributed reports can establish explicit daily zeros', () => {
  assert.deepEqual(contractDayHours(['c','d'],[],true),{c:0,d:0})
  assert.equal(contractDayHours(['c'],[],false),null)
  assert.equal(contractDayHours(['c'],[{reportId:'1',contractId:null,dateWorkedOn:'2026-09-28',totalHoursWorked:0}],true),null)
  assert.deepEqual(contractDayHours(['c','d'],[{reportId:'1',contractId:'c',dateWorkedOn:'2026-09-28',totalHoursWorked:1.25}],true),{c:1.25,d:0})
})

test('recurring weekly pay must not produce ordinary no-hours alerts', () => {
  for (const limit of [0,null,undefined,NaN,-1]) {
    assert.equal(zeroHoursEligible({...contract,weekly_hours_limit:limit,weekly_charge_amount:null},0,now),false)
  }
  assert.equal(zeroHoursEligible({...contract,weekly_charge_amount:50},0,now),false)
  assert.equal(zeroHoursEligible({...contract,contract_kind:'WEEKLY'},0,now),false)
  assert.equal(zeroHoursEligible({...contract,weekly_charge_amount:0},0,now),true)
})
test('email is opt-in and requires a complete TLS mail configuration', () => {
  assert.equal(reportEmailConfigured({}),false)
  const env = {REPORT_EMAIL_ENABLED:'true',REPORT_SMTP_HOST:'mail.example.test',REPORT_SMTP_USER:'user',REPORT_SMTP_PASS:'test',REPORT_SMTP_FROM:'reports@example.test'}
  assert.equal(reportEmailConfigured(env),true)
  assert.equal(reportEmailConfigured({...env,REPORT_EMAIL_ENABLED:'false'}),false)
  assert.equal(reportEmailConfigured({...env,REPORT_SMTP_PORT:'25'}),false)
  assert.equal(reportEmailConfigured({...env,REPORT_SMTP_PASS:''}),false)
})
