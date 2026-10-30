import test from 'node:test'
import assert from 'node:assert/strict'
import {profileKey,parseRankingPage,rankProfiles,positionChange,parseDemandPage,countDemand} from './keyword-rankings.ts'
test('organic positions exclude paid placements, same profile can appear in both',()=>{
 const results=rankProfiles([{id:'a',profileUrl:'https://www.upwork.com/freelancers/~abc'},{id:'b',profileUrl:'https://www.upwork.com/freelancers/~missing'},{id:'c',profileUrl:null}],[{profile_key:'~abc',boosted:true},{profile_key:'~other',boosted:false},{profile_key:'~abc',boosted:false}],true)
 assert.equal(results[0].organic_position,2);assert.equal(results[0].result_position,3);assert.equal(results[0].boosted_position,1)
 assert.equal(results[1].status,'not_found');assert.equal(results[2].status,'identity_missing')
})
test('partial scan cannot claim absence; missing identity and paid flags fail closed',()=>{
 assert.equal(rankProfiles([{id:'a',profileUrl:'https://www.upwork.com/freelancers/~a'}],[],false)[0].status,'incomplete')
 assert.throws(()=>parseRankingPage({freelancers:[{profile_key:'~a'}],hasMore:false}))
 assert.equal(profileKey('https://evil.example/freelancers/~a'),null)
 assert.equal(profileKey('https://www.upwork.com/freelancers/~a?tracking=x'),'~a')
 assert.equal(positionChange(3,7),4);assert.equal(positionChange(8,2),-6);assert.equal(positionChange(null,2),null)
})
test('job demand uses published timestamp, exact half-open window and unique identities',()=>{
 const page=parseDemandPage({jobs:[{id:'a',published_date:'2026-10-22T18:30:00Z'},{id:'b',published_date:'2026-10-29T18:30:00Z'},{id:'c',published_date:'2026-10-24T10:00:00Z'}],pageInfo:{hasNextPage:true,endCursor:'10'}})
 assert.equal(countDemand([...page.jobs,page.jobs[0]],'2026-10-23T00:00:00+05:30','2026-10-30T00:00:00+05:30'),2)
 assert.equal(page.cursor,'10')
 assert.throws(()=>parseDemandPage({jobs:[{id:'a',created_date:'2026-10-24'}],pageInfo:{hasNextPage:false}}))
 assert.throws(()=>parseDemandPage({jobs:[],pageInfo:{hasNextPage:false},filters_ignored:['title']}))
})
