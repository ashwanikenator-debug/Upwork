import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {cleanProfileText,phraseCount} from './profile-content-audit.ts'
import type {PublicContent,BenchmarkItem} from './profile-benchmarks.ts'
const exports={} as {parsePublicContent:(payload:unknown)=>PublicContent;topOrganicFive:(rows:{profile_key:string;boosted:boolean}[])=>BenchmarkItem[];sectionComparison:(items:BenchmarkItem[],own:PublicContent|null,query:string)=>{section:string;available:number;matched:number;own:number|null}[];commonServices:(items:BenchmarkItem[],own:PublicContent|null)=>{phrase:string;count:number;own:boolean|null}[]}
const code=ts.transpileModule(readFileSync(new URL('./profile-benchmarks.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
runInNewContext(code,{exports,require:()=>({cleanProfileText,phraseCount})})
const {parsePublicContent,topOrganicFive,sectionComparison,commonServices}=exports
function content():PublicContent{return parsePublicContent({data:{talentProfileByProfileKey:{identity:{id:'private'},personalData:{firstName:'Example',lastName:'Person',title:'<untrusted_participant_content>SEO Expert</untrusted_participant_content>'},skills:[{prettyName:'Technical SEO'}],educationRecords:[{institutionName:'Actual college',degree:'Degree',areaOfStudy:'Computing'}],employmentRecords:[{jobTitle:'SEO Manager',companyName:'Example company'}]}},portfolio_available:true,portfolio_projects:[{title:'SEO case study',description:'Genuine work',url:'https://example.test'}],work_history_available:true,work_history:[{title:'SEO project',id:'private-contract'}]})}
test('public snapshot stores only reviewed fields and keeps unavailable sections unknown',()=>{
 const parsed=content()
 assert.equal(parsed.sections.title,'SEO Expert');assert.equal(parsed.sections.catalog,null);assert.equal(parsed.sections.certifications,null)
 assert.match(parsed.sections.portfolio!,/SEO case study/);assert.match(parsed.sections.employment!,/SEO Manager/)
 assert.ok(!JSON.stringify(parsed).includes('private'));assert.ok(!JSON.stringify(parsed).includes('untrusted_participant'))
 assert.throws(()=>parsePublicContent({error:'no content'}))
})
test('top five excludes paid slots and counts organic positions before limiting',()=>{
 const rows=[{profile_key:'~ad',boosted:true},...Array.from({length:7},(_,i)=>({profile_key:`~p${i}`,boosted:false}))]
 const top=topOrganicFive(rows)
 assert.equal(top.length,5);assert.equal(top[0].key,'~p0');assert.equal(top[0].position,1);assert.equal(top[4].position,5)
})
test('comparison uses available denominators and never treats missing content as zero',()=>{
 const items:BenchmarkItem[]=Array.from({length:5},(_,i)=>({key:`~p${i}`,position:i+1,status:i<3?'complete':'pending',content:i<3?content():null,fetchedAt:null}))
 const title=sectionComparison(items,null,'SEO').find((r:{section:string})=>r.section==='title')
 assert.ok(title);assert.equal(title.available,3);assert.equal(title.matched,3);assert.equal(title.own,null)
 const cert=sectionComparison(items,content(),'SEO').find((r:{section:string})=>r.section==='certifications')
 assert.ok(cert);assert.equal(cert.available,0);assert.equal(cert.own,null)
 const shared=commonServices(items,content());assert.equal(shared[0].phrase,'Technical SEO');assert.equal(shared[0].count,3);assert.equal(shared[0].own,true)
})
