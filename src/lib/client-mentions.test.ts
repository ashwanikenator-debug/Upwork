import test from 'node:test'
import assert from 'node:assert/strict'
import {extractMentions,clientMentionTargets,encodeClientMentions} from './client-mentions.ts'
test('mention identities come only from exact Upwork markup and matching clients',()=>{
 const targets=extractMentions('Hi &lt;@123:456|Roland Matchet&gt;')
 assert.deepEqual(targets,[{label:'Roland Matchet',token:'<@123:456|Roland Matchet>'}])
 assert.deepEqual(clientMentionTargets([{mention_targets:targets}],'Roland Matchet, Roland M'),targets)
 assert.deepEqual(clientMentionTargets([{mention_targets:targets}],'Other client'),[])
 assert.deepEqual(clientMentionTargets([{mention_targets:[...targets,{label:'Roland Matchet',token:'<@123:999|Roland Matchet>'}]}],'Roland Matchet'),[])
 assert.equal(encodeClientMentions('Hi @Roland Matchet, update please',targets),'Hi <@123:456|Roland Matchet>, update please')
 assert.equal(encodeClientMentions('https://example.com/@Roland Matchet mail@Roland Matchet',targets),'https://example.com/@Roland Matchet mail@Roland Matchet')
})
