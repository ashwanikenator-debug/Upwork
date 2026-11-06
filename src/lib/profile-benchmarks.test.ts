import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {searchNotFound} from './keyword-rankings.ts'
import {cleanProfileText,phraseCount} from './profile-content-audit.ts'
import type {PublicContent,BenchmarkItem} from './profile-benchmarks.ts'
const exports={} as {comparisonRank:(run:string,observations:import('./profile-benchmarks').ComparisonObservation[])=>{label:string;checkedAt:string|null;partial:boolean};focusReview:(own:PublicContent|null,competitor:PublicContent|null,keywords:{query:string;priority?:'primary'|'secondary'}[])=>{query:string;title:number|null;overview:number|null;competitorTitle:number|null;action:string}[];parsePublicContent:(payload:unknown)=>PublicContent;topOrganicFive:(rows:{profile_key:string;boosted:boolean}[])=>BenchmarkItem[];sectionComparison:(items:BenchmarkItem[],own:PublicContent|null,query:string)=>{section:string;available:number;matched:number;own:number|null}[];commonServices:(items:BenchmarkItem[],own:PublicContent|null)=>{phrase:string;count:number;available:number;own:boolean|null;ownSections:string[];sources:{key:string;skillTags:string[]}[]}[]}
const code=ts.transpileModule(readFileSync(new URL('./profile-benchmarks.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
runInNewContext(code,{exports,require:()=>({cleanProfileText,phraseCount,searchNotFound})})
const {parsePublicContent,topOrganicFive,sectionComparison,commonServices,focusReview,comparisonRank}=exports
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

test('common skill evidence counts competitor Skills only and identifies exact own sections and source tags',()=>{
 const items:BenchmarkItem[]=Array.from({length:5},(_,i)=>{const snapshot=content();snapshot.sections.title='On-Page SEO';snapshot.sections.skills=i<3?'On-Page SEO\nSEO Audit':i===3?'Local SEO':null;return{key:`~p${i}`,position:i+1,status:'complete',content:snapshot,fetchedAt:null}})
 const own=content();own.sections.title='On-Page SEO';own.sections.overview='We offer On-Page SEO.'
 const row=commonServices(items,own).find(r=>r.phrase==='On-Page SEO')!
 assert.equal(row.count,3);assert.equal(row.available,4)
 assert.deepEqual(Array.from(row.ownSections),['title','overview'])
 assert.deepEqual(Array.from(row.sources,s=>s.key),['~p0','~p1','~p2'])
 assert.deepEqual(Array.from(row.sources[0].skillTags),['On-Page SEO'])
 assert.equal(row.own,true)
})

test('unavailable own content remains unknown rather than a missing skill',()=>{
 const items:BenchmarkItem[]=Array.from({length:3},(_,i)=>({key:`~p${i}`,position:i+1,status:'complete',content:content(),fetchedAt:null}))
 const own=content();for(const key of Object.keys(own.sections) as (keyof typeof own.sections)[])own.sections[key]=null
 const row=commonServices(items,own)[0]
 assert.equal(row.own,null);assert.equal(row.ownSections.length,0)
})


test('focus advice uses only Primary choices and does not turn missing snapshots into keyword gaps',()=>{
 const rows=focusReview(null,content(),[{query:'SEO',priority:'primary'},{query:'Technical SEO',priority:'secondary'}])
 assert.equal(rows.length,1);assert.equal(rows[0].title,null);assert.equal(rows[0].competitorTitle,1)
 assert.match(rows[0].action,/Fetch your title/)
 assert.equal(focusReview(content(),content(),[{query:'SEO'}]).length,0)
})

test('focus advice distinguishes title focus, explanation and work evidence without rewarding repetition',()=>{
 const own=content();own.sections.overview='SEO services';own.sections.title='Consultant'
 assert.match(focusReview(own,content(),[{query:'SEO',priority:'primary'}])[0].action,/natural title mention/)
 own.sections.title='SEO';own.sections.overview='Consulting'
 assert.match(focusReview(own,null,[{query:'SEO',priority:'primary'}])[0].action,/opening description/)
 own.sections.overview='SEO';const first=focusReview(own,null,[{query:'SEO',priority:'primary'}])[0].action
 own.sections.title='SEO SEO SEO'
 assert.equal(focusReview(own,null,[{query:'SEO',priority:'primary'}])[0].action,first)
 own.sections.portfolio=null;own.sections.workHistory=null;own.sections.employment=null
 assert.match(focusReview(own,null,[{query:'SEO',priority:'primary'}])[0].action,/missing samples may need a manual review/)
})


test('individual comparison never borrows a newer or other search position',()=>{
 const observations=[{runId:'other-search',position:3,checkedCount:100,status:'complete',resultStatus:'found',checkedAt:'later'},{runId:'sample-search',position:16,checkedCount:100,status:'complete',resultStatus:'found',checkedAt:'sample-time'}]
 const rank=comparisonRank('sample-search',observations)
 assert.equal(rank.label,'Organic #16');assert.equal(rank.checkedAt,'sample-time');assert.equal(rank.partial,false)
 assert.equal(comparisonRank('missing-search',observations).label,'Not available for this search')
})

test('comparison rank distinguishes unknown partial coverage from verified absence',()=>{
 const observation={runId:'sample',position:null,checkedCount:75,status:'partial',resultStatus:'incomplete',checkedAt:null}
 assert.match(comparisonRank('sample',[observation]).label,/Check incomplete/)
 assert.match(comparisonRank('sample',[{...observation,status:'complete',resultStatus:'not_found'}]).label,/Search not found · all 75 results checked/)
 assert.equal(comparisonRank('sample',[{...observation,status:'complete',resultStatus:'identity_missing'}]).label,'Profile identity unavailable')
})
