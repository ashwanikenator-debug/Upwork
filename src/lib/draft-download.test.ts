import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { validateDraftFiles, verifyStoredDraftFiles } from './draft-attachments.ts'
const code=ts.transpileModule(readFileSync(new URL('../app/api/drafts/[draftId]/files/[fileId]/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const [file]=validateDraftFiles([{name:'review.html',type:'text/html',size:5,base64:Buffer.from('hello').toString('base64')}])
function setup(options:{inactive?:boolean;invisible?:boolean;lostAccess?:boolean;wrongFile?:boolean}={}) {
 let reads=0
 const query=(data:unknown)=>{const q={select(){return q},eq(){return q},maybeSingle:async()=>({data})};return q}
 const mocks:Record<string,unknown>={
  '@/lib/auth':{getCurrentUser:async()=>({id:'member',is_active:!options.inactive})},
  '@/lib/supabase/server':{createClient:async()=>({from:()=>query(options.invisible?null:{room_id:'room',attachments:[file]}),rpc:async()=>({data:!options.lostAccess})})},
  '@/lib/supabase/admin':{createAdminClient:()=>{reads++;return{from:()=>query(file)}}},
  '@/lib/draft-attachments':{verifyStoredDraftFiles},
 }
 const exports:{GET?:(r:unknown,p:unknown)=>Promise<Response>}={}
 runInNewContext(code,{exports,require:(id:string)=>mocks[id],Response,Buffer,encodeURIComponent})
 return {run:()=>exports.GET!(null,{params:Promise.resolve({draftId:'draft',fileId:options.wrongFile?'wrong':file.id})}),reads:()=>reads}
}
test('attachment downloads require active login, draft visibility, current room access and exact file',async()=>{
 for(const option of [{inactive:true},{invisible:true},{lostAccess:true},{wrongFile:true}]) {
  const h=setup(option);assert.ok((await h.run()).status>=400);assert.equal(h.reads(),0)
 }
})
test('verified files download privately without inline executable content',async()=>{
 const response=await setup().run()
 assert.equal(response.status,200);assert.equal(await response.text(),'hello')
 assert.equal(response.headers.get('Content-Type'),'application/octet-stream')
 assert.match(response.headers.get('Content-Disposition')!,/^attachment;/)
 assert.equal(response.headers.get('Cache-Control'),'private, no-store')
 assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff')
})
