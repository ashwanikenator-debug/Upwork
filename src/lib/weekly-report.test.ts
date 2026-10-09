import test from 'node:test'
import assert from 'node:assert/strict'
import { billingWeek, validReportWeek, weekDates, paymentLabel, dailyActuals, hoursGap, observedLimit, reportPagination } from './weekly-report.ts'
const now = new Date('2026-10-08T09:00:00Z')
test('billing weeks are UTC Monday, not IST Sunday evening', () => {
  assert.equal(billingWeek(new Date('2026-10-04T20:00:00Z')),'2026-09-28')
  assert.equal(billingWeek(now),'2026-10-05')
  assert.equal(validReportWeek('2026-10-05',now),true)
  for (const d of ['2026-10-06','2026-10-12','2026-02-30','bad']) assert.equal(validReportWeek(d,now),false)
  assert.equal(weekDates('2026-10-05')[6],'2026-10-11')
})
test('weekly salary can coexist with hourly billing', () => {
  assert.equal(paymentLabel({contract_type:'HOURLY',weekly_charge_amount:50,weekly_hours_limit:0}),'Weekly payment')
  assert.equal(paymentLabel({contract_type:'HOURLY',weekly_charge_amount:50,weekly_hours_limit:20}),'Hourly + weekly payment')
  assert.equal(paymentLabel({contract_type:'FIXED'}),'Milestone')
})
test('daily totals distinguish future, incomplete, stale and verified zero', () => {
  const rows = weekDates('2026-10-05').slice(0,4).map(work_date => ({profile_id:'p',work_date,week_start:'2026-10-05',is_complete:true,fetched_at:now.toISOString(),hours_worked:2,contract_hours:{c:2}}))
  const actual = dailyActuals(rows,'p','c','2026-10-05',now)
  assert.equal(actual.total,8); assert.equal(actual.days[4].future,true)
  assert.equal(dailyActuals(rows.slice(1),'p','c','2026-10-05',now).total,null)
  assert.equal(dailyActuals(rows,null,'c','2026-10-05',now).total,null)
  rows[0].fetched_at='invalid'
  assert.equal(dailyActuals(rows,'p','c','2026-10-05',now).total,null)
})
test('gap is the client limit, with positive overage and unknown propagation', () => {
  assert.deepEqual(hoursGap(20,12),{remaining:8,over:0})
  assert.deepEqual(hoursGap(20,30),{remaining:0,over:10})
  assert.equal(hoursGap(null,0),null)
  assert.equal(hoursGap(20,null),null)
})
test('a current limit is never silently substituted into an older report', () => {
  assert.equal(observedLimit([],'c','2026-09-28',20,now),null)
  assert.equal(observedLimit([],'c','2026-10-05',20,now),20)
  const h = [{id:1,contract_id:'c',old_limit:null,new_limit:10,observed_at:'2026-09-30T00:00:00Z',baseline:true}]
  assert.equal(observedLimit(h,'c','2026-09-28',20,now),10)
})
test('partial daily values are visible but never become totals, gaps or zero for other contracts',()=>{
  const rows=weekDates('2026-10-05').slice(0,4).map(work_date=>({profile_id:'p',work_date,week_start:'2026-10-05',is_complete:false,fetched_at:now.toISOString(),hours_worked:null,contract_hours:{c:2}}))
  const actual=dailyActuals(rows,'p','c','2026-10-05',now)
  assert.equal(actual.days[0].partialHours,2);assert.equal(actual.days[0].hours,null)
  assert.equal(actual.total,null);assert.equal(actual.verifiedDays,0)
  assert.equal(hoursGap(20,actual.total),null)
  assert.equal(dailyActuals(rows,'p','missing','2026-10-05',now).days[0].partialHours,null)
  rows[0].fetched_at='2026-10-06T00:00:00Z'
  assert.equal(dailyActuals(rows,'p','c','2026-10-05',now).days[0].partialHours,null)
})
test('pagination limits rendering and clamps invalid/changed-filter pages',()=>{
  assert.deepEqual(reportPagination(148,'1','25'),{page:1,size:25,pages:6,start:0,end:25})
  assert.deepEqual(reportPagination(3,'90','10000'),{page:1,size:25,pages:1,start:0,end:3})
  assert.equal(reportPagination(100,'-1','10').page,1)
  assert.equal(reportPagination(100,'bad','10').page,1)
  assert.equal(reportPagination(0,'1','50').end,0)
})
