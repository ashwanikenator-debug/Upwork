import assert from 'node:assert/strict'
import test from 'node:test'
import {roomUpsertBatches} from './room-rows.ts'
import type {Room} from './types'
const room=(roomId:string,extra:Partial<Room>={}):Room=>({roomId,orgUid:'org',roomName:'Client',numUsers:2,numUnread:0,
  latestStoryId:null,latestStoryAt:null,latestSnippet:null,topic:null,createdAtUpwork:null,lastVisitedAt:null,
  contractId:'contract',contractStatus:null,...extra})

test('mixed room payloads cannot null out another room’s omitted contract status or topic',()=>{
 const batches=roomUpsertBatches([room('missing'),room('known',{contractStatus:' active '}),room('topic',{topic:'Job'}),room('missing-again')])
 assert.equal(batches.length,3)
 for(const batch of batches)for(const row of batch)assert.deepEqual(Object.keys(row).sort(),Object.keys(batch[0]).sort())
 const missing=batches.flat().find(row=>row.room_id==='missing')!
 assert.equal('contract_status' in missing,false);assert.equal('contract_status_inferred' in missing,false);assert.equal('topic' in missing,false)
 const known=batches.flat().find(row=>row.room_id==='known')!
 assert.equal(known.contract_status,'ACTIVE');assert.equal(known.contract_status_inferred,false)
 assert.equal(batches.flat().find(row=>row.room_id==='topic')!.topic,'Job')
})
test('uniform pages remain a single database batch, with no new upstream fetches',()=>{
 const batches=roomUpsertBatches(Array.from({length:100},(_,i)=>room(`room-${i}`,{contractStatus:'ACTIVE'})))
 assert.equal(batches.length,1);assert.equal(batches[0].length,100)
 assert.deepEqual(roomUpsertBatches([]),[])
})
