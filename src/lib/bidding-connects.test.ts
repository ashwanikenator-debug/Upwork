import {test} from 'node:test'
import assert from 'node:assert/strict'
import {normalizeConnects,type ConnectsSnapshot} from './bidding-connects.ts'
const row={at:'2026-10-10T00:00:00Z',amount:'-16',type:'Connects spent',reason:'Job application',jobId:'job1'}
const base:ConnectsSnapshot={from:'2026-09-30T18:30:00Z',to:'2026-10-30T15:00:00Z',finishedAt:'2026-10-30T16:00:00Z',profiles:[{id:'p1',wallet:'w1',complete:true,transactions:[row]}]}
test('Connects debits and returns remain separate; awards and purchases are not refunds',()=>{
 const s=structuredClone(base);s.profiles[0].transactions.push({...row,amount:'10',type:'Connects refunded',reason:'Job cancelled'},{...row,amount:'20',type:'Connects received',reason:'Direct purchase'},{...row,amount:'10',type:'Connects received',reason:'Award'})
 const r=normalizeConnects(s);assert.deepEqual(r.daily[0],{profile_id:'p1',day:'2026-10-10',spent_min:16,spent_max:16,returned_min:10,returned_max:10})
 assert.deepEqual(r,normalizeConnects(s))
})
test('identical refund rows show bounds instead of silently doubled or dropped totals',()=>{const s=structuredClone(base),refund={...row,amount:'11',type:'Connects refunded'};s.profiles[0].transactions.push(refund,refund);const r=normalizeConnects(s);assert.equal(r.daily[0].spent_min,16);assert.equal(r.daily[0].returned_min,11);assert.equal(r.daily[0].returned_max,22);assert.equal(r.coverage[0].issues.length,1)})
test('India period boundaries exclude prior and future activity',()=>{const s=structuredClone(base);s.profiles[0].transactions=[{...row,at:'2026-09-30T18:29:59Z'},{...row,at:'2026-09-30T18:30:00Z'},{...row,at:'2026-11-01T00:00:00Z'}];assert.equal(normalizeConnects(s).daily[0].day,'2026-10-01');assert.equal(normalizeConnects(s).daily.length,1)})
test('malformed amounts and shared wallets are not asserted as complete profile spend',()=>{const s=structuredClone(base);s.profiles[0].transactions[0].amount='USD 12';assert.equal(normalizeConnects(s).coverage[0].complete,false);s.profiles.push({...s.profiles[0],id:'p2'});assert.equal(normalizeConnects(s).daily.length,0);assert.ok(normalizeConnects(s).coverage.every(x=>!x.complete))})
