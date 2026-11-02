import test from 'node:test'
import assert from 'node:assert/strict'
import {keywordPresence,parseProfileContent,phraseCount,contentCoverage} from './profile-content-audit.ts'
test('phrase checks preserve word boundaries and unknown content',()=>{
 assert.equal(keywordPresence(null,'SEO'),null)
 assert.equal(keywordPresence('Technical SEO and on-page SEO','On Page SEO'),true)
 assert.equal(keywordPresence('SEO Services','SEO Service'),false)
 assert.equal(keywordPresence('NotSEO','SEO'),false)
})
test('profile snapshot retains only verified content fields',()=>{
 assert.deepEqual(parseProfileContent({data:{personalData:{title:'SEO Expert',description:'Technical SEO'},skills:[{prettyName:'SEO'},{skill:'WordPress'}],identity:{id:'private'}}}),{title:'SEO Expert',description:'Technical SEO',skills:['SEO','WordPress'],employment_text:null})
 assert.throws(()=>parseProfileContent({status:'error'}))
})

test('transport markers never appear in saved content or phrase matching',()=>{
 const snapshot=parseProfileContent({data:{personalData:{title:'<untrusted_participant_content> AI SEO </untrusted_participant_content>'},employmentHistory:[{title:'SEO Consultant',description:'Technical SEO'}]}})
 assert.equal(snapshot.title,'AI SEO');assert.equal(snapshot.employment_text,'SEO Consultant\nTechnical SEO')
 assert.equal(keywordPresence('<untrusted_participant_content>SEO</untrusted_participant_content>','untrusted participant content'),false)
})

test('unique coverage never rewards repeated keywords and excludes unknown sections',()=>{
 assert.equal(phraseCount('SEO SEO SEO','SEO'),3)
 assert.equal(phraseCount('NotSEO SEO Expert','SEO'),1)
 assert.equal(contentCoverage(['SEO SEO SEO',null],['SEO','Local SEO']).score,50)
 assert.equal(contentCoverage([null],['SEO']).score,null)
 assert.equal(contentCoverage(['SEO'],['SEO','seo']).total,1)
})
