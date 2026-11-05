import assert from 'node:assert/strict'
import test from 'node:test'
import { validateDraftFiles, verifyStoredDraftFiles } from './draft-attachments.ts'
const file = { name:'report.pdf',type:'application/pdf',size:5,base64:Buffer.from('hello').toString('base64') }
test('file bytes round trip; tampered bytes and mismatched metadata fail closed',()=>{
 const rows=validateDraftFiles([file]);const manifest=rows.map(({id,name,type,size,sha256})=>({id,name,type,size,sha256}))
 assert.deepEqual(verifyStoredDraftFiles(manifest,rows),[file])
 assert.throws(()=>verifyStoredDraftFiles(manifest,[]))
 assert.throws(()=>verifyStoredDraftFiles(manifest,[{...rows[0],base64:Buffer.from('world').toString('base64')}]))
 assert.throws(()=>verifyStoredDraftFiles(manifest,[{...rows[0],name:'changed.pdf'}]))
})
test('reject malformed encoding, sizes, paths and excessive attachment payload',()=>{
 for(const bad of [{...file,base64:'???'},{...file,size:6},{...file,name:'../x'},{...file,size:0},{...file,type:'bad\r\nheader'}]) assert.throws(()=>validateDraftFiles([bad]))
 assert.throws(()=>validateDraftFiles(Array(6).fill(file)))
 const large={...file,size:7*1024*1024,base64:Buffer.alloc(7*1024*1024).toString('base64')}
 assert.equal(validateDraftFiles(Array(5).fill(large)).length,5)
 assert.throws(()=>validateDraftFiles([{...large,size:large.size+1}]),/7 MB/)
})
