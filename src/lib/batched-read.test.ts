import test from 'node:test'
import assert from 'node:assert/strict'
import {readIdBatches} from './batched-read.ts'

test('saved-data reads run concurrently with a bounded limit and preserve all unique IDs',async()=>{
 const ids=Array.from({length:165},(_,i)=>String(i)),calls:string[][]=[]
 let active=0,peak=0
 const result=await readIdBatches([...ids,'0','41'],async batch=>{
  calls.push(batch);active++;peak=Math.max(peak,active)
  await new Promise<void>(resolve=>setImmediate(resolve))
  active--;return{data:batch,error:null}
 })
 assert.equal(peak,3);assert.equal(calls.length,5);assert.ok(calls.every(batch=>batch.length<=40))
 assert.deepEqual(result.data,ids);assert.equal(result.error,null)
})

test('an empty saved history makes no database requests',async()=>{
 let calls=0
 const result=await readIdBatches([],async()=>{calls++;return{data:[],error:null}})
 assert.equal(calls,0);assert.deepEqual(result.data,[])
})

test('a failed or thrown read cannot silently produce a partial complete report',async()=>{
 const failure=Error('backend unavailable')
 const result=await readIdBatches(Array.from({length:90},(_,i)=>String(i)),async ids=>ids[0]==='40'?{data:null,error:failure}:{data:ids,error:null})
 assert.equal(result.data,null);assert.equal(result.error,failure)
 const thrown=await readIdBatches(['one'],async()=>{throw failure})
 assert.equal(thrown.data,null);assert.equal(thrown.error,failure)
})
