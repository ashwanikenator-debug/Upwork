import test from 'node:test'
import assert from 'node:assert/strict'
import {keywordPresence,parseProfileContent} from './profile-content-audit.ts'
test('phrase checks preserve word boundaries and unknown content',()=>{
 assert.equal(keywordPresence(null,'SEO'),null)
 assert.equal(keywordPresence('Technical SEO and on-page SEO','On Page SEO'),true)
 assert.equal(keywordPresence('SEO Services','SEO Service'),false)
 assert.equal(keywordPresence('NotSEO','SEO'),false)
})
test('profile snapshot retains only verified content fields',()=>{
 assert.deepEqual(parseProfileContent({data:{personalData:{title:'SEO Expert',description:'Technical SEO'},skills:[{prettyName:'SEO'},{skill:'WordPress'}],identity:{id:'private'}}}),{title:'SEO Expert',description:'Technical SEO',skills:['SEO','WordPress']})
 assert.throws(()=>parseProfileContent({status:'error'}))
})
