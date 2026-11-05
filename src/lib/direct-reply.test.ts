import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createHash} from 'node:crypto'
import test from 'node:test'
import ts from 'typescript'
import {canUseRoomSendingGrant} from './approval.ts'
import {can} from './permissions.ts'
import {validateDraftFiles} from './draft-attachments.ts'

const source=ts.transpileModule(readFileSync(new URL('../app/inbox/actions.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function setup(options:{canSend?:boolean;secondary?:boolean;role?:string;secure?:boolean}={}) {
 let sends=0,uploads=0,confirmations=0
 const q={select(){return q},update(){return q},eq(){return q},is(){return q},in(){return q},order(){return q},limit(){return q},upsert(){return q},maybeSingle:async()=>({data:null,error:null}),then(resolve:(value:unknown)=>unknown){return Promise.resolve({data:[],error:null}).then(resolve)}}
 const db={from:()=>q,rpc:async()=>({data:{secondaryOnly:options.secondary??false},error:null})}
 const mocks:Record<string,unknown>={
  'node:crypto':{createHash},'next/cache':{revalidatePath(){}},
  '@/lib/auth':{requireInboxUser:async()=>({id:'sender',role:options.role??'team_member'})},
  '@/lib/permissions':{can},'@/lib/approval':{canUseRoomSendingGrant},
  '@/lib/draft-attachments':{validateDraftFiles},'@/lib/supabase/server':{createClient:async()=>db},'@/lib/supabase/admin':{createAdminClient:()=>db},
  '@/lib/activity':{logActivity:async()=>{}},'@/lib/wait':{},
  '@/lib/upwork/profiles':{resolveReplyProfile:async()=>({profileId:'profile',canSend:options.canSend!==false}),loadProfile:async()=>({})},
  '@/lib/upwork/sync':{},'@/lib/upwork/types':{MESSAGE_MAX_LENGTH:10240,UpworkPolicyError:class extends Error{}},
  '@/lib/upwork/transport-mcp':{mcpTransport:{sendMessage:async()=>{sends++},uploadAttachments:async()=>{uploads++;return[]},listMessages:async()=>[]}},
  '@/lib/secure-uploads':{reviewedSecureUpload:async()=>options.secure?{session:{id:'session'},files:[{fileId:'external'}]}:null,confirmSecureUpload:async()=>{confirmations++},finishSecureUpload:async()=>{}},
 }
 const exports:Record<string,(...args:unknown[])=>Promise<{ok?:boolean;error?:string}>>={}
 runInNewContext(source,{exports,Date,require:(id:string)=>{if(!(id in mocks))throw Error(`Missing dependency ${id}`);return mocks[id]}})
 return{send:()=>exports.sendReply('room','Hello',[],options.secure?{sessionId:'session',fingerprint:'reviewed'}:undefined),get sends(){return sends},get uploads(){return uploads},get confirmations(){return confirmations}}
}
test('a team member with explicit chat sending access sends directly without an approver',async()=>{
 const h=setup();assert.equal((await h.send()).ok,true);assert.equal(h.sends,1)
 const external=setup({secure:true});assert.equal((await external.send()).ok,true);assert.equal(external.confirmations,1);assert.equal(external.sends,1)
})
test('no sending grant, a secondary view or an ineligible role never uploads or sends',async()=>{
 for(const options of [{canSend:false},{secondary:true},{role:'bidding_only'}]) {
  const h=setup({...options,secure:true});assert.ok((await h.send()).error);assert.equal(h.sends,0);assert.equal(h.uploads,0);assert.equal(h.confirmations,0)
 }
})
