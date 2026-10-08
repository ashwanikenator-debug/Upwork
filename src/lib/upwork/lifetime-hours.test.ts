import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceLifetime } from './lifetime-hours.ts'
test('truncated lifetime reports split dates without counting partial hours',()=>{
  const next=advanceLifetime([{from:'2026-01-01',to:'2026-01-04'}],2,{items:[],totalCount:20,hasNextPage:true})
  assert.equal(next.total,2)
  assert.deepEqual(next.pending,[{from:'2026-01-01',to:'2026-01-02'},{from:'2026-01-03',to:'2026-01-04'}])
})
test('only complete in-range pages accumulate lifetime totals',()=>{
  assert.deepEqual(advanceLifetime([{from:'2026-01-01',to:'2026-01-01'}],2,{items:[{reportId:'a',contractId:'c',dateWorkedOn:'2026-01-01',totalHoursWorked:3}],totalCount:1,hasNextPage:false}),{total:5,pending:[]})
  assert.throws(()=>advanceLifetime([{from:'2026-01-01',to:'2026-01-01'}],2,{items:[],totalCount:20,hasNextPage:true}))
})
