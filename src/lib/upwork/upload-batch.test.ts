import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
class UpworkApiError extends Error {}

const compiled=ts.transpileModule(readFileSync(new URL('./transport-mcp.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const files=Array.from({length:3},(_,i)=>({name:`file-${i}.txt`,type:'text/plain',size:1,base64:'YQ=='}))
const ready=(index:number)=>({name:files[index].name,status:'done',file_uid:`file-${index}`})
function setup(statuses:unknown[]){
 const calls:{name:string;params:Record<string,unknown>;signal?:AbortSignal}[]=[]
 let polls=0,waits=0
 const client={
  callTool:async(_user:unknown,name:string,_action:string,params:Record<string,unknown>,options:{signal?:AbortSignal})=>{
   calls.push({name,params,signal:options.signal})
   if(name==='start_attachment_upload')return{task_id:'task'}
   if(name==='get_upload_status')return statuses[Math.min(polls++,statuses.length-1)]
   return{}
  },
  callToolRaw:async(_user:unknown,name:string,params:Record<string,unknown>,options:{signal?:AbortSignal})=>{calls.push({name,params,signal:options.signal});return{}},
 }
 const mocks:Record<string,unknown>={'server-only':{},'./mcp-client':client,'./payload':{},'./text':{},'./profile-metrics':{},'./time-report-payload':{},'./direction':{},'../client-mentions':{},'../client-mentions-server':{},'./types':{UpworkApiError}}
 const exports:{mcpTransport?:{uploadAttachments:(user:unknown,room:string,files:unknown[])=>Promise<{fileId:string}[]>}}={}
 runInNewContext(compiled,{exports,AbortSignal,Set,setTimeout:(callback:()=>void)=>{waits++;callback()},require:(name:string)=>{if(!(name in mocks))throw Error(`Unexpected dependency ${name}`);return mocks[name]}})
 return{upload:()=>exports.mcpTransport!.uploadAttachments({},'room',files),calls,get waits(){return waits}}
}
test('two ready and one pending waits for the third before confirming the batch',async()=>{
 const h=setup([{files:[ready(0),ready(1),{status:'pending'}]},{files:files.map((_,index)=>ready(index))}])
 assert.equal((await h.upload()).length,3)
 assert.equal(h.calls.filter(call=>call.name==='store_uploaded_files').length,1)
 assert.equal(h.calls.filter(call=>call.name==='get_upload_status').length,2)
 const confirmations=h.calls.filter(call=>call.name==='confirm_attachment_upload')
 assert.equal(confirmations.length,1)
 assert.deepEqual(Array.from(confirmations[0].params.file_ids as string[]),['file-0','file-1','file-2'])
 assert.equal(h.waits,1)
 assert.ok(h.calls.every(call=>call.signal===h.calls[0].signal))
})
test('permanently pending or duplicate files never confirm a partial batch',async()=>{
 for(const status of [{files:[ready(0),ready(1),{status:'pending'}]},{files:[ready(0),ready(1),ready(1)]}]){
  const h=setup([status]);await assert.rejects(h.upload(),/complete, verifiable batch/)
  assert.equal(h.calls.filter(call=>call.name==='get_upload_status').length,8)
  assert.equal(h.calls.filter(call=>call.name==='confirm_attachment_upload').length,0)
  assert.equal(h.calls.filter(call=>call.name==='store_uploaded_files').length,1)
 }
})
test('explicit processing failure stops polling before confirmation',async()=>{
 const h=setup([{files:[ready(0),ready(1),{status:'failed'}]}])
 await assert.rejects(h.upload(),/failed to process/)
 assert.equal(h.waits,0)
 assert.equal(h.calls.filter(call=>call.name==='confirm_attachment_upload').length,0)
})
