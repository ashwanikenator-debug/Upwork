import test from 'node:test'
import assert from 'node:assert/strict'
import {indiaDate,reportFiltersSchema} from './bidding-reports.ts'
test('report dates use India midnight rather than the server timezone',()=>{
 assert.equal(indiaDate(new Date('2026-10-30T18:29:00Z')),'2026-10-30')
 assert.equal(indiaDate(new Date('2026-10-30T18:30:00Z')),'2026-10-31')
})
test('reports reject impossible dates, backwards ranges, unknown groups and oversized windows',()=>{
 for(const input of [{from:'2026-02-30',to:'2026-03-01'},{from:'2026-10-30',to:'2026-10-01'},{from:'2020-01-01',to:'2026-01-01'},{from:'2026-10-01',to:'2026-10-30',group:'secret'}])assert.equal(reportFiltersSchema.safeParse(input).success,false)
 const parsed=reportFiltersSchema.parse({from:'2026-10-01',to:'2026-10-30',profile:''})
 assert.equal(parsed.group,'manager');assert.equal(parsed.profile,null)
})
