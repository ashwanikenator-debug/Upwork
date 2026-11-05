import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

type Node = { type: string; props: Record<string,unknown> }
const code = ts.transpileModule(readFileSync(new URL('../components/approval-card.tsx',import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
}).outputText
function editor(fail = false, body = 'Original draft') {
  const state: unknown[] = []; let cursor=0
  const sent: unknown[][]=[]; let transition: Promise<void> = Promise.resolve()
  const exports: { ApprovalCard?: (props:Record<string,unknown>)=>Node } = {}
  const jsx = (type:string,props:Record<string,unknown>)=>({type,props})
  const mocks:Record<string,unknown> = {
    '@/components/secure-upload':{SecureUpload:'secure-upload',useSecureUpload:()=>({ready:true,busy:false,active:false,clear(){}})},
    'react/jsx-runtime':{jsx,jsxs:jsx},
    'react':{useEffect(){},useState(initial:unknown){const i=cursor++;if(i>=state.length)state[i]=initial;return [state[i],(value:unknown)=>{state[i]=value}]},useTransition(){return [false,(callback:()=>Promise<void>)=>{transition=callback()}]}},
    'next/link':{default:'a'},'@/lib/format':{formatDateTime:()=>''},'@/lib/upwork/types':{MESSAGE_MAX_LENGTH:10240},
    '@/app/inbox/draft-actions':{approveDraft:async(...args:unknown[])=>{sent.push(args);return fail?{error:'Test failure'}:{ok:true}},declineDraft:async()=>({ok:true})},
    '@/components/draft-attachment-list':{DraftAttachmentList:'draft-attachments'},
    '@/components/message-editor':{MessageEditor:'message-editor'}, '@/components/message-text':{MessageText:'message-text'},
  }
  runInNewContext(code,{exports,require:(id:string)=>mocks[id]})
  const props={draftId:'draft',body,note:null,error:null,createdAt:'2026-10-01',authorName:'Member',roomName:'Client',roomTopic:null,roomHref:'/inbox/test'}
  function render() {cursor=0;return exports.ApprovalCard!(props)}
  function nodes(value:unknown):Node[] {
    if(Array.isArray(value))return value.flatMap(nodes)
    if(!value||typeof value!=='object'||!('props' in value))return []
    const node=value as Node;return [node,...nodes(node.props.children)]
  }
  function text(value:unknown):string {
    if(Array.isArray(value))return value.map(text).join('')
    if(value&&typeof value==='object'&&'props' in value)return text((value as Node).props.children)
    return typeof value==='string'||typeof value==='number'?String(value):''
  }
  const button=(label:string)=>nodes(render()).find((n)=>n.type==='button'&&text(n.props.children)===label)!
  const click=(label:string)=>(button(label).props.onClick as ()=>void)()
  const textarea=()=>nodes(render()).find((n)=>n.type==='message-editor')!
  const change=(value:string)=>(textarea().props.onChange as (value:string)=>void)(value)
  return {render,nodes,text,button,click,textarea,change,sent,done:()=>transition}
}
test('approval editor opens original, previews original and submits edited message only on approval',async()=>{
  const h=editor();h.click('Edit message')
  assert.equal(h.textarea().props.value,'Original draft')
  h.change('Edited message')
  assert.equal(h.sent.length,0)
  assert.ok(h.text(h.render()).includes('View original draft by Member'))
  h.click('Approve & send edited message');await h.done()
  assert.deepEqual(h.sent,[['draft','Edited message','Original draft',undefined]])
  assert.ok(h.text(h.render()).includes('Approved and sent to the client.'))
})
test('cancel edits restores original and blank messages disable approve',()=>{
  const h=editor();h.click('Edit message');h.change(' ')
  assert.equal(h.button('Approve & send edited message').props.disabled,true)
  h.click('Cancel edits');assert.ok(h.button('Approve & send'));assert.equal(h.sent.length,0)
  h.click('Edit message');assert.equal(h.textarea().props.value,'Original draft')
})
test('failed sending retains edited text and displays the error',async()=>{
  const h=editor(true);h.click('Edit message');h.change('Keep these edits')
  h.click('Approve & send edited message');await h.done()
  assert.equal(h.textarea().props.value,'Keep these edits');assert.ok(h.text(h.render()).includes('Test failure'))
})

test('long approval draft and edit content scroll independently of decision controls',()=>{
  const body='Long draft line\n'.repeat(600)
  const h=editor(false,body)
  for(const editing of [false,true]) {
    if(editing)h.click('Edit message')
    const region=h.nodes(h.render()).find(n=>n.props['aria-label']==='Draft review content')!
    assert.equal(region.props.tabIndex,0)
    assert.match(String(region.props.className),/max-h-\[min\(45dvh,24rem\)\]/)
    assert.match(String(region.props.className),/overflow-y-auto/)
    assert.ok(!h.nodes(region).some(n=>n.type==='button'))
    assert.ok(h.button('Approve & send'))
    assert.ok(h.button('Decline'))
  }
  assert.equal(h.textarea().props.value,body)
  assert.match(String(h.textarea().props.className),/max-h-\[30dvh\]/)
  assert.equal(h.sent.length,0)
})

test('pending drafts belong to the conversation scroller, not the fixed composer',()=>{
  const page=readFileSync(new URL('../app/inbox/[roomId]/page.tsx',import.meta.url),'utf8')
  const start=page.indexOf('<MessageScroller>')
  const end=page.indexOf('</MessageScroller>',start)
  assert.ok(start>=0 && end>start)
  assert.match(page.slice(start,end),/<PendingDrafts/)
  assert.doesNotMatch(page.slice(end),/<PendingDrafts/)
  assert.match(page.slice(end),/max-h-\[50dvh\].*overflow-y-auto/)
})
