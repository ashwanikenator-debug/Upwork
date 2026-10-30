import {test} from 'node:test'
import assert from 'node:assert/strict'
import {normalizeBiddingImport,type ProposalSnapshot,type MessageSnapshot} from './bidding-import.ts'
const proposal={id:'p1',jobId:'j1',title:'Example job',url:'https://www.upwork.com/jobs/~1',at:'2026-09-30T18:30:00Z',status:'Accepted'}
const base:ProposalSnapshot={from:'2026-09-30T18:30:00Z',to:'2026-10-30T10:00:00Z',finishedAt:'2026-10-30T11:00:00Z',profiles:[{id:'profile1',proposals:[proposal],invitations:[],streams:['Accepted','Offered','Hired','Activated','Pending','Declined','Withdrawn','Archived'].map(status=>({kind:'proposal',status,complete:true}))}]}
const empty:MessageSnapshot={profiles:[]}
test('idempotent import deduplicates source IDs and keeps India October boundary',()=>{
 const input=structuredClone(base);input.profiles[0].proposals.push(proposal,{...proposal,id:'old',at:'2026-09-30T18:29:59Z'},{...proposal,id:'future',at:'2026-10-31T00:00:00Z'})
 const a=normalizeBiddingImport(input,empty);assert.equal(a.items.length,1);assert.deepEqual(a,normalizeBiddingImport(input,empty));assert.equal(a.coverage[0].period_start,'2026-10-01')
})
test('Accepted is not hired and unknown origins stay explicitly provisional',()=>{const r=normalizeBiddingImport(base,empty).items[0];assert.equal(r.upstream_status,'Accepted');assert.equal(r.source,'bid');assert.equal(r.source_verified,false)})
test('accepted invitation stays Invitation with response date, not received date',()=>{
 const input=structuredClone(base);input.profiles[0].proposals[0].status='Activated';const r=normalizeBiddingImport(input,empty).items[0];assert.equal(r.source,'invitation');assert.equal(r.date_basis,'proposal_created');assert.equal(r.source_verified,true)
})
test('undated invitations never borrow the import date; processing excluded',()=>{
 const input=structuredClone(base);input.profiles[0].proposals[0].status='Pending';input.profiles[0].invitations=[{...proposal,id:'i1',at:null}];const r=normalizeBiddingImport(input,empty);assert.equal(r.items.length,1);assert.equal(r.items[0].occurred_at,null);assert.equal(r.coverage[0].invitations_complete,false)
})
test('only proven first client messages are imported once per conversation',()=>{
 const m={id:'r1',title:'Client',at:'2026-10-10T00:00:00Z',firstMessageId:'m1',evidence:'one_on_one_client_started_full_history'}
 const out=normalizeBiddingImport(base,{profiles:[{id:'profile1',complete:true,unresolved:0,direct:[m,m,{...m,id:'r2',evidence:'cached_latest_message'}]}]});assert.equal(out.items.filter(x=>x.source==='direct_enquiry').length,1);assert.equal(out.coverage[0].direct_complete,true)
})
test('missing proposal streams and unsafe URLs are not silently accepted',()=>{const input=structuredClone(base);input.profiles[0].streams.pop();input.profiles[0].proposals[0].url='https://upwork.com.attacker.test/';const out=normalizeBiddingImport(input,empty);assert.equal(out.items[0].reference_url,null);assert.equal(out.coverage[0].proposals_complete,false)})
