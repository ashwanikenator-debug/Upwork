import test from 'node:test'
import assert from 'node:assert/strict'
import { timeReportPage } from './time-report-payload.ts'
test('verified empty response is distinct from missing financial data', () => {
  assert.equal(timeReportPage({data:{contractTimeReport:{edges:[],totalCount:0,pageInfo:{hasNextPage:false}}}}).items.length,0)
  for (const p of [{},{data:{}},{data:{contractTimeReport:{edges:[]}}}]) assert.throws(()=>timeReportPage(p))
})
test('missing hours are rejected instead of being normalized to zero', () => {
  const node={contract:{id:'c'},dateWorkedOn:'2026-10-05',totalHoursWorked:'2.5'}
  const p=(n:unknown)=>({contractTimeReport:{edges:[{cursor:'row1',node:n}],totalCount:1,pageInfo:{hasNextPage:false}}})
  assert.equal(timeReportPage(p(node)).items[0].totalHoursWorked,2.5)
  for (const value of [null,undefined,'',-1,'bad']) assert.throws(()=>timeReportPage(p({...node,totalHoursWorked:value})))
})
