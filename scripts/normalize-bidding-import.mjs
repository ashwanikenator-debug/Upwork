// Offline preparation only. Inputs are private snapshots produced by the bounded
// read-only backfill. This command makes no network requests or database writes.
import fs from 'node:fs'
import {normalizeBiddingImport} from '../src/lib/bidding-import.ts'
const [proposals,messages,out]=process.argv.slice(2)
if(!proposals||!messages||!out)throw new Error('Provide proposal snapshot, message snapshot and output paths')
const result=normalizeBiddingImport(JSON.parse(fs.readFileSync(proposals,'utf8')),JSON.parse(fs.readFileSync(messages,'utf8')))
fs.writeFileSync(out,JSON.stringify(result),{mode:0o600})
console.log(JSON.stringify({profiles:result.coverage.length,dated:result.items.filter(x=>x.occurred_at).length,undated:result.items.filter(x=>!x.occurred_at).length,provisional:result.items.filter(x=>!x.source_verified).length}))
