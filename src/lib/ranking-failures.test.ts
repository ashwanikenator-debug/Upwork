import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import test from 'node:test'
export class PolicyFailure extends Error{readonly reason:string;constructor(reason:string){super('private upstream details');this.reason=reason}}
class ApiFailure extends Error{readonly status:number;constructor(status:number){super('private upstream details');this.status=status}}
const code=ts.transpileModule(readFileSync(new URL('./ranking-failures.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText
export const failures={} as {localRankingPause:(e:unknown)=>string|null;rankingFailureMessage:(e:unknown)=>string}
runInNewContext(code,{exports:failures,Error,require:()=>({UpworkPolicyError:PolicyFailure,UpworkApiError:ApiFailure})})
test('only typed pre-network pauses qualify; network errors keep the reservation',()=>{
 assert.equal(failures.localRankingPause(new PolicyFailure('daily_budget_exhausted')),'daily_budget_exhausted')
 assert.equal(failures.localRankingPause(new PolicyFailure('circuit_open')),'circuit_open')
 assert.equal(failures.localRankingPause(new Error('daily_budget_exhausted')),null)
 assert.equal(failures.localRankingPause(new ApiFailure(429)),null)
 assert.equal(failures.localRankingPause(new PolicyFailure('unknown_tool')),null)
})
test('bounded failure messages explain local pause, rate limiting and incomplete pages without upstream text',()=>{
 assert.match(failures.rankingFailureMessage(new PolicyFailure('daily_budget_exhausted')),/automatic retry/)
 assert.match(failures.rankingFailureMessage(new ApiFailure(429)),/Upwork temporarily limited/)
 assert.match(failures.rankingFailureMessage(new Error('Repeated search pagination')),/pages overlapped/)
 assert.doesNotMatch(failures.rankingFailureMessage(new Error('secret credentials')),/secret|credentials/)
})
