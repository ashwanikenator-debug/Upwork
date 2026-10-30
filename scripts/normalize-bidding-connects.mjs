import fs from 'node:fs'
import {normalizeConnects} from '../src/lib/bidding-connects.ts'
const [input,output]=process.argv.slice(2)
if(!input||!output)throw new Error('Provide private input and output paths')
const result=normalizeConnects(JSON.parse(fs.readFileSync(input,'utf8')))
fs.writeFileSync(output,JSON.stringify(result),{mode:0o600})
console.log(JSON.stringify({profiles:result.coverage.length,days:result.daily.length,spent:result.daily.reduce((n,r)=>n+r.spent_max,0),returnedMin:result.daily.reduce((n,r)=>n+r.returned_min,0),returnedMax:result.daily.reduce((n,r)=>n+r.returned_max,0)}))
