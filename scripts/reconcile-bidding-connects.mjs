import fs from 'node:fs'
import {reconcileAgencyConnects} from '../src/lib/bidding-reconciliation.ts'
import {normalizeConnects} from '../src/lib/bidding-connects.ts'
const [personal,proposals,agency,out]=process.argv.slice(2)
const snapshot=JSON.parse(fs.readFileSync(personal,'utf8'))
const proposalData=JSON.parse(fs.readFileSync(proposals,'utf8'))
const agencies=JSON.parse(fs.readFileSync(agency,'utf8')),seenWallets=new Set()
for(const a of agencies){
 if(seenWallets.has(a.wallet))throw new Error('Duplicate Agency wallet')
 seenWallets.add(a.wallet)
}
const r=reconcileAgencyConnects(snapshot,proposalData,{complete:agencies.every(a=>a.complete),transactions:agencies.flatMap(a=>a.transactions.map(t=>({...t,profileIds:a.profileIds})))})
fs.writeFileSync(out,JSON.stringify(normalizeConnects(r.snapshot)),{mode:0o600})
console.log(JSON.stringify({profiles:r.audit.length,agencyMatched:r.audit.reduce((n,p)=>n+p.agencySpent,0),agencyUnallocated:r.unmatchedSpent,agencyComplete:r.agencyComplete,audit:r.audit}))
