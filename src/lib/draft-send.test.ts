// Execute the actual Server Action against an in-memory DB and fake transport.
// No credentials, production writes or client messages are used by these tests.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { validateDraftFiles, verifyStoredDraftFiles } from './draft-attachments.ts'
import type { StoredDraftFile } from './draft-attachments.ts'
import { prepareDraftReview } from './draft-review.ts'
import { canApproveTeamMemberReply } from './approval.ts'

const compiled = ts.transpileModule(readFileSync(new URL('../app/inbox/draft-actions.ts',import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText

function setup(options: { auditFails?: boolean; sendFails?: boolean; saveFails?: boolean; userId?: string; canSend?: boolean; files?: StoredDraftFile[]; missingFile?: boolean; uploadFails?: boolean; partialUpload?: boolean } = {}) {
  const draft: Record<string,unknown> = {id:'draft',owner_id:'reviewer',author_id:'author',room_id:'room',body:'Original',status:'pending',decided_at:null,updated_at:'v1',attachments:options.files?.map(({id,name,type,size,sha256})=>({id,name,type,size,sha256}))??[]}
  const sent: string[] = []
  const uploads: unknown[] = []
  const sentFiles: unknown[] = []
  const audits: Record<string,unknown>[] = []
  const attribution: Record<string,unknown>[] = []
  const db = {from(table: string) {
    let operation = 'select'
    let values: Record<string,unknown> = {}
    const filters: [string,unknown][] = []
    const query = {
      select() {return query},
      eq(key:string,value:unknown) {filters.push([key,value]);return query},
      is(key:string,value:unknown) {filters.push([key,value]);return query},
      update(value:Record<string,unknown>) {operation='update';values=value;return query},
      insert(value:Record<string,unknown>) {operation='insert';values=value;return query},
      upsert(value:Record<string,unknown>) {operation='upsert';values=value;return query},
      async maybeSingle() {return execute()},
      then(resolve:(value:unknown)=>unknown,reject:(reason:unknown)=>unknown) {return Promise.resolve().then(execute).then(resolve,reject)},
    }
    function execute() {
      if (table==='outbound_drafts') {
        if (!filters.every(([key,value])=>draft[key]===value)) return {data:null,error:null}
        if (operation==='update') {
          if (options.saveFails && values.status==='approved') return {data:null,error:{message:'db unavailable'}}
          Object.assign(draft,values,{updated_at:`v${Number(String(draft.updated_at).slice(1))+1}`})
        }
        return {data:{...draft},error:null}
      }
      if (table==='outbound_draft_files') return {data:options.missingFile?[]:options.files??[],error:null}
      if (table==='activity_log') {
        if (options.auditFails) return {data:null,error:{message:'audit unavailable'}}
        audits.push(values)
      }
      if (table==='sent_messages') attribution.push(values)
      return {data:null,error:null}
    }
    return query
  }}
  const exports: Record<string,(...args:unknown[])=>Promise<{error?:string;ok?:boolean;locked?:boolean}>> = {}
  const mocks: Record<string,unknown> = {
    'node:crypto':{createHash,randomUUID}, 'next/cache':{revalidatePath(){}},
    '@/lib/auth':{requireInboxUser:async()=>({id:options.userId??'reviewer',role:'team_lead'})},
    '@/lib/secure-uploads':{reviewedSecureUpload:async()=>null},
    '@/lib/supabase/server':{}, '@/lib/draft-attachments':{validateDraftFiles,verifyStoredDraftFiles},
    '@/lib/activity':{logActivity:async(entry:Record<string,unknown>)=>{audits.push(entry)}},
    '@/lib/supabase/admin':{createAdminClient:()=>db}, '@/lib/wait':{},
    '@/lib/upwork/profiles':{resolveReplyProfile:async()=>({profileId:'profile',canSend:options.canSend!==false}),loadProfile:async()=>({})},
    '@/lib/upwork/transport-mcp':{mcpTransport:{uploadAttachments:async(_profile:unknown,_room:unknown,files:unknown[])=>{uploads.push(files);if(options.uploadFails)throw new Error('upload failed');return options.partialUpload?[]:files.map((_,i)=>({fileId:String(i)}))},sendMessage:async(_profile:unknown,_room:unknown,body:string,files:unknown[])=>{sentFiles.push(files);sent.push(body);if(options.sendFails)throw new Error('network timeout')}}},
    '@/lib/upwork/types':{MESSAGE_MAX_LENGTH:10240,UpworkPolicyError:class extends Error{}},
    '@/lib/approval':{canApproveTeamMemberReply}, '@/lib/draft-review':{prepareDraftReview},
  }
  runInNewContext(compiled,{exports,require:(id:string)=>{if(!(id in mocks))throw new Error(`Unexpected import ${id}`);return mocks[id]},Date})
  return {draft,sent,uploads,sentFiles,audits,attribution,approveDraft:exports.approveDraft,declineDraft:exports.declineDraft,withdrawDraft:exports.withdrawDraft}
}

test('approval sends edited text, preserves original, audits both and hashes the sent text',async()=>{
  const h=setup()
  assert.equal((await h.approveDraft('draft',' Edited ','Original')).ok,true)
  assert.deepEqual(h.sent,['Edited'])
  assert.equal(h.draft.body,'Original')
  assert.equal(h.draft.status,'approved')
  const payload=h.audits[0].payload as Record<string,unknown>
  assert.equal(payload.originalBody,'Original');assert.equal(payload.reviewedBody,'Edited')
  assert.equal(h.attribution[0].body_sha,createHash('sha256').update('Edited').digest('hex'))
})
test('unauthorized, blank and lost sending permission never reach transport',async()=>{
  for(const h of [setup({userId:'other'}),setup({canSend:false})]) {
    assert.ok((await h.approveDraft('draft','Edited')).error);assert.equal(h.sent.length,0)
  }
  const h=setup();assert.ok((await h.approveDraft('draft',' ')).error);assert.equal(h.sent.length,0)
})
test('two approvals cannot send the same draft twice',async()=>{
  const h=setup()
  await Promise.all([h.approveDraft('draft','First'),h.approveDraft('draft','Second')])
  assert.equal(h.sent.length,1)
})
test('audit failure stops send and releases the claim for a safe retry',async()=>{
  const h=setup({auditFails:true});assert.ok((await h.approveDraft('draft','Edited')).error)
  assert.equal(h.sent.length,0);assert.equal(h.draft.decided_at,null)
})
test('uncertain delivery and post-send save failure stay locked against duplicate sends',async()=>{
  for(const h of [setup({sendFails:true}),setup({saveFails:true})]) {
    assert.equal((await h.approveDraft('draft','Edited')).locked,true)
    assert.ok((await h.approveDraft('draft','Retry')).error)
    assert.equal(h.sent.length,1);assert.ok(h.draft.decided_at)
    assert.ok((await h.declineDraft('draft')).error)
  }
})

const files = validateDraftFiles([{name:'proof.txt',type:'text/plain',size:5,base64:Buffer.from('hello').toString('base64')}])
test('approval verifies stored files and sends only the fully uploaded batch',async()=>{
 const h=setup({files});assert.equal(h.uploads.length,0)
 assert.equal((await h.approveDraft('draft')).ok,true)
 assert.equal(h.uploads.length,1);assert.equal((h.sentFiles[0] as unknown[]).length,1)
 assert.equal((h.draft.attachments as unknown[]).length,1)
})
test('missing files, upload failure and partial upload never send text without files',async()=>{
 for(const option of [{missingFile:true},{uploadFails:true},{partialUpload:true}]) {
  const h=setup({files,...option});assert.ok((await h.approveDraft('draft')).error)
  assert.equal(h.sent.length,0);assert.equal(h.draft.decided_at,null)
 }
})
test('other reviewer and lost room access cannot upload; concurrent approvals upload once',async()=>{
 for(const option of [{userId:'other'},{canSend:false}]) {
  const h=setup({files,...option});assert.ok((await h.approveDraft('draft')).error);assert.equal(h.uploads.length,0)
 }
 const h=setup({files});await Promise.all([h.approveDraft('draft'),h.approveDraft('draft')]);assert.equal(h.uploads.length,1)
})
test('uncertain file delivery remains locked without a second upload',async()=>{
 const h=setup({files,sendFails:true});assert.equal((await h.approveDraft('draft')).locked,true)
 await h.approveDraft('draft');assert.equal(h.uploads.length,1);assert.equal(h.sent.length,1)
})
