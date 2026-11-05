import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import test from 'node:test'
import * as jsxRuntime from 'react/jsx-runtime'
import ts from 'typescript'
import {replyWithQuote} from './reply-quote.ts'

const quote={storyId:'story',author:'Client',body:'Please check the audit.'}
function composer(draft=false,mode='reply',body='I will check it.'){
  const sent:{kind:string;body:string}[]=[],pending:Promise<unknown>[]=[]
  let cursor=0
  const source=readFileSync(new URL(draft?'../components/draft-composer.tsx':'../components/composer.tsx',import.meta.url),'utf8')
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText
  const attachments={files:[],clear(){},remove(){},add:async()=>{},setError(){}}
  const context={quote,busy:false,setQuote(){},setBusy(){}}
  const mocks:Record<string,unknown>={
    '@/components/secure-upload':{SecureUpload:'secure-upload',useSecureUpload:()=>({ready:true,busy:false,active:false,clear(){}})},
    'react/jsx-runtime':jsxRuntime,
    'next/navigation':{useRouter:()=>({refresh(){}})},
    'react':{useState:(initial:unknown)=>{const index=cursor++;const value=draft?index===0?body:initial:index===0?mode:index===1?body:initial;return[value,()=>{}]},useRef:(initial:unknown)=>({current:initial}),useTransition:()=>[false,(run:()=>Promise<unknown>)=>pending.push(run())]},
    '@/app/inbox/actions':{sendReply:async(_room:string,text:string)=>{sent.push({kind:'reply',body:text});return{ok:true}},addNote:async(_room:string,text:string)=>{sent.push({kind:'note',body:text});return{ok:true}}},
    '@/lib/submit-approval-draft':{submitApprovalDraft:async(input:{body:string})=>{sent.push({kind:'draft',body:input.body});return{ok:true}}},
    '@/components/attachment-picker':{useAttachments:()=>attachments,AttachButton:'attach-button',StagedFiles:'staged-files'},
    '@/components/profile-avatar':{ProfileAvatar:'profile-avatar'},
    '@/components/message-editor':{MessageEditor:'message-editor'},
    '@/components/reply-quote':{useReplyQuote:()=>context,ReplyQuotePreview:'quote-preview'},
    '@/lib/reply-quote':{replyWithQuote},'@/lib/upwork/types':{MESSAGE_MAX_LENGTH:10240},
  }
  const exports:Record<string,(props:unknown)=>{props:{onSubmit:(event:unknown)=>void}}>={}
  runInNewContext(compiled,{exports,crypto:{randomUUID:()=> 'request'},require:(name:string)=>{if(!(name in mocks))throw Error(`Unexpected dependency ${name}`);return mocks[name]}})
  const form=draft?exports.DraftComposer({roomId:'room',approvers:[{id:'reviewer',name:'Reviewer'}],reason:'Approval required'}):exports.Composer({roomId:'room',canSend:true})
  return{sent,submit:async()=>{form.props.onSubmit({preventDefault(){}});await Promise.all(pending)}}
}

test('direct reply and approval draft include the selected quote through their real submit handlers',async()=>{
  for(const draft of [false,true]){
    const h=composer(draft);await h.submit()
    assert.equal(h.sent.length,1)
    assert.equal(h.sent[0].body,replyWithQuote('I will check it.',quote))
    assert.equal(h.sent[0].kind,draft?'draft':'reply')
  }
})

test('selecting a quote never turns an internal note into a client message',async()=>{
  const h=composer(false,'note');await h.submit()
  assert.deepEqual(h.sent,[{kind:'note',body:'I will check it.'}])
})

test('both submit handlers block replies that exceed the limit after quoting',async()=>{
  for(const draft of [false,true]){
    const h=composer(draft,'reply','a'.repeat(10240));await h.submit();assert.equal(h.sent.length,0)
  }
})
