import fs from 'node:fs'
import {matchProposalConnects} from '../src/lib/bidding-proposal-connects.ts'
const [personal,proposals,agencies,out]=process.argv.slice(2)
const result=matchProposalConnects(JSON.parse(fs.readFileSync(personal,'utf8')),JSON.parse(fs.readFileSync(proposals,'utf8')),JSON.parse(fs.readFileSync(agencies,'utf8')))
fs.writeFileSync(out,JSON.stringify({items:result.items}),{mode:0o600})
console.log(JSON.stringify({matchedProposals:result.items.length,applicationMatched:result.items.filter(r=>r.application_min>0).length,matchedDebitMin:result.items.reduce((n,r)=>n+r.spent_min,0),matchedDebitMax:result.items.reduce((n,r)=>n+r.spent_max,0),unmatchedDebitRows:result.unmatched}))
