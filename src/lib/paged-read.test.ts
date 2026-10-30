import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pagedRead} from './paged-read.ts'

test('collects coverage beyond the API cap in stable pages',async()=>{
  const rows=Array.from({length:1203},(_,id)=>({id}))
  const result=await pagedRead(async(from,to)=>({data:rows.slice(from,to+1),error:null}))
  assert.deepEqual(result.data,rows)
  assert.equal(result.error,null)
})

test('failed subsequent page and excessive results are errors, not incomplete coverage',async()=>{
  const failure=await pagedRead(async(from)=>from===0
    ? {data:Array(500).fill(1),error:null} : {data:null,error:'offline'})
  assert.equal(failure.data,null)
  assert.equal(failure.error,'offline')
  const overflow=await pagedRead(async()=>({data:Array(500).fill(1),error:null}),500)
  assert.equal(overflow.data,null)
  assert.ok(overflow.error)
})
