import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { validateDraftFiles, verifyStoredDraftFiles } from './draft-attachments.ts'
import { canApproveTeamMemberReply } from './approval.ts'
const code=ts.transpileModule(readFileSync(new URL('../app/inbox/draft-actions.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function setup(options:{role?:string;lostAccess?:boolean;canSend?:boolean;dbFails?:boolean}={}) {
 const saved:Record<string,unknown>[]=[]
 const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:{role:'manager',is_active:true}})}
 const mocks:Record<string,unknown>={
  'node:crypto':{randomUUID},'next/cache':{revalidatePath(){}},
  '@/lib/auth':{requireInboxCapability:async()=>({id:'actual-author',role:options.role??'team_member'})},
  '@/lib/activity':{logActivity:async()=>{}},'@/lib/wait':{},'@/lib/draft-review':{},
  '@/lib/secure-uploads':{reviewedSecureUpload:async()=>null},
    '@/lib/supabase/server':{createClient:async()=>({rpc:async()=>({data:!options.lostAccess})})},
  '@/lib/supabase/admin':{createAdminClient:()=>({from:()=>q,rpc:async(_name:string,input:Record<string,unknown>)=>{saved.push(input);return{error:options.dbFails?{message:'Save failed'}:null}}})},
  '@/lib/upwork/profiles':{resolveReplyProfile:async()=>({canSend:options.canSend!==false})},
  '@/lib/upwork/transport-mcp':{mcpTransport:new Proxy({},{get(){throw Error('Draft must not call Upwork transport')}})},
  '@/lib/upwork/types':{MESSAGE_MAX_LENGTH:10240,UpworkPolicyError:class extends Error{}},
  '@/lib/draft-attachments':{validateDraftFiles,verifyStoredDraftFiles},'@/lib/approval':{canApproveTeamMemberReply},
 }
 const exports:{createDraft?:(input:unknown)=>Promise<{ok?:boolean;error?:string}>}={}
 runInNewContext(code,{exports,require:(id:string)=>mocks[id]})
 return {saved,create:exports.createDraft!}
}
const file={name:'proof.txt',type:'text/plain',size:5,base64:Buffer.from('hello').toString('base64')}
const input={roomId:'room',ownerId:'reviewer',body:'Review this',files:[file],requestId:randomUUID()}
test('draft save uses authenticated author, validated bytes and stable request id without uploading',async()=>{
 const h=setup();assert.equal((await h.create({...input,authorId:'forged'})).ok,true)
 assert.equal(h.saved[0].p_actor,'actual-author');assert.equal(h.saved[0].p_id,input.requestId)
 assert.equal((h.saved[0].p_files as {base64:string}[])[0].base64,file.base64)
})
test('lost access, wrong role, ineligible approver and invalid files stop draft persistence',async()=>{
 for(const option of [{lostAccess:true},{role:'bidding_only'},{canSend:false}]) {
  const h=setup(option);assert.ok((await h.create(input)).error);assert.equal(h.saved.length,0)
 }
 const h=setup();assert.ok((await h.create({...input,files:[{...file,size:500}]})).error);assert.equal(h.saved.length,0)
 const failed=setup({dbFails:true});assert.ok((await failed.create(input)).error)
})
