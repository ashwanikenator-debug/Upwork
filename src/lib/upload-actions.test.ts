import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import {can} from './permissions.ts'
import {canUseRoomSendingGrant} from './approval.ts'
import {prepareDraftReview} from './draft-review.ts'
import {secureUploadFiles,secureUploadLink,uploadFingerprint} from './secure-upload-files.ts'

const source=ts.transpileModule(readFileSync(new URL('../app/inbox/upload-actions.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function setup(options:{canSend?:boolean;secondary?:boolean;owner?:string}={}) {
 const rows:Record<string,unknown>[]=[];let starts=0,reads=0,confirms=0
 const db={from(table:string){let operation='select';let values:Record<string,unknown>={};const filters:((row:Record<string,unknown>)=>boolean)[]=[]
  const q={select(){return q},eq(key:string,value:unknown){filters.push(row=>row[key]===value);return q},is(key:string,value:unknown){filters.push(row=>row[key]===value);return q},in(key:string,values:unknown[]){filters.push(row=>values.includes(row[key]));return q},lt(key:string,value:string){filters.push(row=>String(row[key])<value);return q},update(value:Record<string,unknown>){operation='update';values=value;return q},insert(value:Record<string,unknown>){operation='insert';values=value;return q},maybeSingle:async()=>execute(),then(resolve:(value:unknown)=>unknown){return Promise.resolve(execute()).then(resolve)}}
  function execute(){if(table==='outbound_drafts')return{data:{room_id:'room',owner_id:options.owner??'other',status:'pending',body:'Original',decided_at:null},error:null}
   if(operation==='insert'){if(rows.some(row=>row.id===values.id))return{data:null,error:{}};rows.push({...values});return{data:{...values},error:null}}
   const row=rows.find(row=>filters.every(filter=>filter(row)));if(operation==='update'&&row)Object.assign(row,values);return{data:row?{...row}:null,error:null}}
  return q}}
 const mocks:Record<string,unknown>={
  '@/lib/auth':{requireInboxUser:async()=>({id:'sender',role:'team_member'})},'@/lib/permissions':{can},'@/lib/approval':{canUseRoomSendingGrant},
  '@/lib/supabase/admin':{createAdminClient:()=>db},'@/lib/supabase/server':{createClient:async()=>({rpc:async()=>({data:{secondaryOnly:options.secondary??false}})})},
  '@/lib/upwork/profiles':{resolveReplyProfile:async()=>({profileId:'profile',canSend:options.canSend!==false}),loadProfile:async()=>({})},
  '@/lib/draft-review':{prepareDraftReview},'@/lib/secure-upload-files':{secureUploadFiles,secureUploadLink,uploadFingerprint},
  '@/lib/upwork/mcp-client':{callTool:async(_profile:unknown,name:string)=>{if(name==='start_attachment_upload'){starts++;return{task_id:'task',fallback_url:'https://mcp.upwork.com/upload',expires_at:new Date(Date.now()+60_000).toISOString()}}if(name==='get_upload_status'){reads++;return{files:[{name:'large.pdf',size:30*1024*1024,status:'done',file_uid:'file'}]}}confirms++;return{}}},
 }
 const exports:Record<string,(...args:unknown[])=>Promise<Record<string,unknown>>>={}
 runInNewContext(source,{exports,Date,require:(id:string)=>{if(!(id in mocks))throw Error(`Missing dependency ${id}`);return mocks[id]}})
 return{exports,rows,get starts(){return starts},get reads(){return reads},get confirms(){return confirms}}
}
const id='98100000-0000-0000-0000-000000000002'
test('an authorized member opens the secure page directly; retries reuse it and checking never sends',async()=>{
 const h=setup();const first=await h.exports.beginSecureUpload('room',id);assert.equal(first.sessionId,id)
 assert.equal((await h.exports.beginSecureUpload('room',id)).sessionId,id);assert.equal(h.starts,1)
 const checked=await h.exports.checkSecureUpload('room',id);assert.ok(checked.selection);assert.equal(h.reads,1);assert.equal(h.confirms,0)
})
test('read-only, secondary, another draft owner and cross-room checks are refused before Upwork writes',async()=>{
 for(const options of [{canSend:false},{secondary:true}]){const h=setup(options);assert.ok((await h.exports.beginSecureUpload('room',id)).error);assert.equal(h.starts,0)}
 const h=setup();assert.ok((await h.exports.beginSecureUpload('room',id,'draft')).error);assert.equal(h.starts,0)
 await h.exports.beginSecureUpload('room',id);assert.ok((await h.exports.checkSecureUpload('other',id)).error);assert.equal(h.reads,0)
 h.rows[0].expires_at=new Date(Date.now()-1000).toISOString();assert.ok((await h.exports.checkSecureUpload('room',id)).error);assert.equal(h.reads,0)
})
