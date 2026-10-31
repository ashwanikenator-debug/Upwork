import test from 'node:test'
import assert from 'node:assert/strict'
import {matchProposalConnects} from './bidding-proposal-connects.ts'
const at='2026-10-05T10:00:00Z'
const debit={at,amount:'-20',type:'Connects spent',reason:'Job application',jobId:'~0299'}
const personal={from:'2026-10-01T00:00:00Z',to:'2026-10-30T00:00:00Z',finishedAt:at,profiles:[{id:'a',wallet:'wa',complete:true,transactions:[debit]}]}
const proposal={id:'p',jobId:'99',at,title:null,url:null,status:'Accepted'}
const proposals={from:personal.from,to:personal.to,finishedAt:at,profiles:['a','b'].map(id=>({id,proposals:[{...proposal,at:id==='a'?at:'2026-10-05T11:00:00Z'}],invitations:[],streams:[]}))}
test('saved proposal costs are scoped to wallet membership and unique submission, not job alone',()=>{
 const r=matchProposalConnects(personal,proposals,[{wallet:'agency',profileIds:['b'],transactions:[{...debit,at:'2026-10-05T11:00:00Z',amount:'-16'}]}])
 assert.equal(r.items.length,2)
 assert.equal(r.items.find(x=>x.profile_id==='a')?.spent_min,20)
 assert.equal(r.items.find(x=>x.profile_id==='b')?.application_min,16)
 assert.throws(()=>matchProposalConnects(personal,proposals,[{wallet:'wa',profileIds:['a'],transactions:[]}]))
})
test('identical debit rows preserve a range; refunds and unmatched later boosts are not guessed',()=>{
 const p=structuredClone(personal)
 p.profiles[0].transactions.push(debit,{...debit,amount:'20',type:'Connects refunded'},{...debit,at:'2026-10-05T10:10:00Z',reason:'Sponsored proposal auction deposit',amount:'-30'})
 const r=matchProposalConnects(p,proposals,[])
 assert.equal(r.items[0].spent_min,20);assert.equal(r.items[0].spent_max,40)
 assert.equal(r.unmatched,1)
})
test('ambiguous agency matches and conflicting proposal facts stay unallocated',()=>{
 const p=structuredClone(proposals);p.profiles[1].proposals[0].at=at
 const empty=structuredClone(personal);empty.profiles[0].transactions=[]
 assert.equal(matchProposalConnects(empty,p,[{wallet:'agency',profileIds:['a','b'],transactions:[debit]}]).items.length,0)
 p.profiles[0].proposals.push({...proposal,jobId:'100'})
 assert.equal(matchProposalConnects(personal,p,[]).items.length,0)
})
