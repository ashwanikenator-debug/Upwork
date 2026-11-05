import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import {secureUploadFiles,secureUploadLink,uploadFingerprint,validateCombinedFiles} from './secure-upload-files.ts'

const ready=(i=0,size=50*1024*1024)=>({status:'done',file_uid:`file-${i}`,name:`report-${i}.pdf`,size})
test('secure upload permits five 50 MB files and rejects incomplete, duplicate or oversized batches',()=>{
 const files=secureUploadFiles({files:Array.from({length:5},(_,i)=>ready(i))})
 assert.equal(files.length,5);validateCombinedFiles([],files)
 for(const rows of [[],[ready(0),{...ready(1),status:'pending'}],[ready(0),ready(0)],[ready(0,50*1024*1024+1)],Array.from({length:6},(_,i)=>ready(i)),[{...ready(),size:null}]]) {
  assert.throws(()=>secureUploadFiles({files:rows}))
 }
 assert.throws(()=>validateCombinedFiles([{size:1}],files))
 assert.equal(uploadFingerprint(files),uploadFingerprint([...files].reverse()))
 assert.notEqual(uploadFingerprint(files),uploadFingerprint(files.slice(1)))
})
test('upload links must be HTTPS Upwork URLs without credentials or alternative ports',()=>{
 assert.equal(secureUploadLink('https://mcp.upwork.com/upload?token=private'),'https://mcp.upwork.com/upload?token=private')
 for(const url of ['http://upwork.com','https://upwork.com.evil.example','https://evilupwork.com','https://user@upwork.com','https://upwork.com:444','javascript:alert(1)'])assert.throws(()=>secureUploadLink(url))
})

const source=ts.transpileModule(readFileSync(new URL('./secure-uploads.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function harness(options:{expired?:boolean;actor?:string;draft?:string;status?:string}={}) {
 const row:Record<string,unknown>={id:'session',actor_id:options.actor??'sender',room_id:'room',profile_id:'profile',draft_id:options.draft??null,task_id:'task',status:options.status??'open',expires_at:new Date(Date.now()+(options.expired?-1000:60_000)).toISOString()}
 let confirmations=0
 const db={from(){let values:Record<string,unknown>|null=null;const filters:[string,unknown][]=[];const q={select(){return q},eq(key:string,value:unknown){filters.push([key,value]);return q},update(value:Record<string,unknown>){values=value;return q},maybeSingle:async()=>execute(),then(resolve:(value:unknown)=>unknown){return Promise.resolve(execute()).then(resolve)}};function execute(){if(!filters.every(([key,value])=>row[key]===value))return{data:null,error:null};if(values)Object.assign(row,values);return{data:{...row},error:null}}return q}}
 const mocks:Record<string,unknown>={'server-only':{},'./supabase/admin':{createAdminClient:()=>db},'./upwork/mcp-client':{callTool:async(_profile:unknown,name:string)=>{if(name==='get_upload_status')return{files:[ready()]};confirmations++;return{}}},'./secure-upload-files':{secureUploadFiles,uploadFingerprint,validateCombinedFiles}}
 const exports:Record<string,(...args:unknown[])=>Promise<unknown>>={}
 runInNewContext(source,{exports,Date,require:(id:string)=>{if(!(id in mocks))throw Error(`Missing dependency ${id}`);return mocks[id]}})
 const selection={sessionId:'session',fingerprint:uploadFingerprint(secureUploadFiles({files:[ready()]}))}
 const input={selection,actorId:'sender',roomId:'room',profileId:'profile',profile:{},inline:[]}
 return{row,exports,input,get confirmations(){return confirmations}}
}
test('upload review binds actor, room, profile, draft, expiry and the exact preview',async()=>{
 for(const options of [{expired:true},{actor:'other'},{draft:'other'},{status:'sent'}]){
  const h=harness(options);await assert.rejects(h.exports.reviewedSecureUpload(h.input));assert.equal(h.confirmations,0)
 }
 const h=harness();assert.ok(await h.exports.reviewedSecureUpload(h.input));assert.equal(h.confirmations,0)
 for(const extra of [{roomId:'other'},{profileId:'other'},{selection:{...h.input.selection,fingerprint:'forged'}}])await assert.rejects(h.exports.reviewedSecureUpload({...h.input,...extra}))
})
test('two sends cannot claim the same external upload; an uncertain send cannot reuse it',async()=>{
 const h=harness();const upload=await h.exports.reviewedSecureUpload(h.input)
 const attempts=await Promise.allSettled([h.exports.confirmSecureUpload({},upload),h.exports.confirmSecureUpload({},upload)])
 assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.equal(h.confirmations,1)
 await h.exports.finishSecureUpload('session',false);assert.equal(h.row.status,'uncertain')
 await assert.rejects(h.exports.reviewedSecureUpload(h.input));assert.equal(h.confirmations,1)
})
