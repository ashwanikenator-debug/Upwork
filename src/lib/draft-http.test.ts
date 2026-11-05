import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'
import test from 'node:test'
import ts from 'typescript'
import {submitApprovalDraft, type ApprovalDraftInput} from './submit-approval-draft.ts'

const origin='https://crm.example'
const input:ApprovalDraftInput={roomId:'room',ownerId:randomUUID(),body:'one',requestId:randomUUID(),files:[]}
const source=ts.transpileModule(readFileSync(new URL('../app/api/drafts/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function setup(options:{signedOut?:boolean;inactive?:boolean;role?:string;throws?:boolean;rejected?:boolean}={}) {
 const stored:unknown[]=[],logs:string[]=[]
 const mocks:Record<string,unknown>={
  '@/lib/auth':{getCurrentUser:async()=>options.signedOut?null:{id:'real-member',is_active:!options.inactive,role:options.role??'team_member'}},
  '@/app/inbox/draft-actions':{createDraft:async(value:unknown)=>{stored.push(value);if(options.throws)throw Error('private failure');return options.rejected?{error:'You no longer have access to this conversation.'}:{ok:true}}},
 }
 const exports:{POST?:(req:Request)=>Promise<Response>}={}
 runInNewContext(source,{exports,Request,Response,URL,TextDecoder,process:{env:{NEXT_PUBLIC_APP_URL:origin}},console:{warn:(message:string)=>logs.push(message)},require:(id:string)=>mocks[id]})
 const request=(body:unknown=input,headers:Record<string,string>={})=>new Request(`${origin}/api/drafts`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
 return{post:exports.POST!,request,stored,logs}
}
test('stable draft endpoint accepts a 1.9 MB attachment without any build-specific action identifier',async()=>{
 const h=setup();const bytes=Buffer.alloc(1900000)
 const response=await h.post(h.request({...input,files:[{name:'proof.png',type:'image/png',size:bytes.length,base64:bytes.toString('base64')}]}))
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true})
 assert.equal((h.stored[0] as ApprovalDraftInput).requestId,input.requestId)
})
test('origin, active session and team-member role are required before reading file bytes',async()=>{
 for(const [options,headers,status] of [
  [{signedOut:true},{},401],[{inactive:true},{},401],[{role:'bidder'},{},403],
  [{},{Origin:'https://other.example'},403],[{},{Origin:''},403],
 ] as const){const h=setup(options);const request=h.request(input,headers);assert.equal((await h.post(request)).status,status);assert.equal(request.bodyUsed,false);assert.equal(h.stored.length,0)}
})

test('the full five-file 35 MB batch reaches validation intact within the 50 MB JSON envelope',async()=>{
 const h=setup();const size=7*1024*1024,base64=Buffer.alloc(size,3).toString('base64')
 const files=Array.from({length:5},(_,i)=>({name:`proof-${i}.png`,type:'image/png',size,base64}))
 assert.equal((await h.post(h.request({...input,files}))).status,200)
 const saved=h.stored[0] as ApprovalDraftInput
 assert.equal(saved.files.length,5)
 for(const file of saved.files){assert.equal(file.base64,base64);assert.equal(file.size,size)}
})
test('invalid JSON, missing stable request ID and oversized bodies fail without storing drafts',async()=>{
 const h=setup()
 const malformed=new Request(`${origin}/api/drafts`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{bad'})
 assert.equal((await h.post(malformed)).status,400)
 assert.equal((await h.post(h.request({...input,requestId:undefined}))).status,400)
 assert.equal((await h.post(h.request(input,{'Content-Length':String(51*1024*1024)}))).status,413)
 assert.equal(h.stored.length,0)
})
test('streamed request size is enforced even without a declared content length',async()=>{
 const h=setup();let cancelled=false
 const chunk=new Uint8Array(1024*1024)
 const request=new Request(`${origin}/api/drafts`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},duplex:'half',body:new ReadableStream({pull(controller){controller.enqueue(chunk)},cancel(){cancelled=true}})} as RequestInit&{duplex:'half'})
 assert.equal((await h.post(request)).status,413);assert.equal(cancelled,true);assert.equal(h.stored.length,0)
})
test('existing access refusal and unexpected failures remain explicit JSON errors',async()=>{
 const refused=setup({rejected:true});assert.equal((await refused.post(refused.request())).status,400)
 const failed=setup({throws:true});const response=await failed.post(failed.request());assert.equal(response.status,503)
 assert.doesNotMatch(JSON.stringify(await response.json()),/private failure/);assert.deepEqual(failed.logs,['draft_submission_unavailable'])
})
test('browser retries preserve the exact request ID and files and never use a Server Action header',async()=>{
 const calls:{url:unknown;options?:RequestInit}[]=[]
 const fetcher:typeof fetch=async(url,options)=>{calls.push({url,options});if(calls.length===1)throw Error('network dropped');return Response.json({ok:true})}
 assert.ok((await submitApprovalDraft(input,fetcher)).error)
 assert.equal((await submitApprovalDraft(input,fetcher)).ok,true)
 assert.equal(calls[0].url,'/api/drafts');assert.equal(calls[1].options?.body,calls[0].options?.body)
 assert.equal(calls[0].options?.credentials,'same-origin');assert.equal(new Headers(calls[0].options?.headers).has('Next-Action'),false)
})
test('login failures and non-JSON responses never count as a saved draft',async()=>{
 const unauthorized=await submitApprovalDraft(input,async()=>Response.json({error:'Sign in again'},{status:401}))
 assert.equal(unauthorized.error,'Sign in again')
 assert.ok((await submitApprovalDraft(input,async()=>new Response('<html>Login</html>',{headers:{'Content-Type':'text/html'}}))).error)
})
