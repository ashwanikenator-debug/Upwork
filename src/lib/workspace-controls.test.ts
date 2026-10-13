import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import * as layout from './workspace-layout.ts'

type Element = { type: string | ((props: Record<string, unknown>) => Element); props: Record<string, unknown> }
function harness() {
  const storage = new Map<string, string>()
  const hooks: unknown[] = []
  let cursor = 0
  const exports: Record<string, (props: Record<string, unknown>) => Element> = {}
  const jsx = (type: Element['type'], props: Element['props']) => ({ type, props })
  const code = ts.transpileModule(readFileSync(new URL('../components/workspace-layout.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const react = {
    useCallback: (fn: unknown) => fn, useEffect() {},
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => string | null) => snapshot(),
    useRef: (initial: unknown) => { const i = cursor++; hooks[i] ??= { current: initial }; return hooks[i] },
    useState: (initial: unknown) => {
      const i = cursor++
      if (!(i in hooks)) hooks[i] = initial
      return [hooks[i], (value: unknown) => { hooks[i] = value }]
    },
  }
  runInNewContext(code, {
    exports, require: (id: string) => ({ react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/lib/workspace-layout': layout })[id],
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
    window: { dispatchEvent() {} }, Event: class {},
  })
  const render = (name: string, props: Record<string, unknown>) => { cursor = 0; return exports[name](props) }
  const fire = (node: Element, event: string, payload = {}) => (node.props[event] as (e: unknown) => void)(payload)
  return { render, fire, storage, reset: () => { hooks.length = 0; cursor = 0 }, resolve: (node: Element) => { cursor = 0; return (node.type as (props: Element['props']) => Element)(node.props) } }
}

test('navigation hides, restores and keeps preferences separate for each account', () => {
  const h = harness()
  const nav = () => h.render('DesktopNavigation', { userId: 'first', children: 'Menu' })
  const button = () => (nav().props.children as Element[])[0]
  assert.equal(button().props['aria-expanded'], true)
  h.fire(button(), 'onClick')
  assert.equal(button().props['aria-expanded'], false)
  assert.match(String(nav().props.className), /w-10/)
  assert.equal(((h.render('DesktopNavigation', { userId: 'second' }).props.children as Element[])[0]).props['aria-expanded'], true)
  h.fire(button(), 'onClick')
  assert.equal(button().props['aria-expanded'], true)
})

test('right details hide independently, remove the divider and restore saved width', () => {
  const h=harness()
  const toggle=()=>h.render('ToggleConversationDetails',{userId:'first'})
  assert.equal(toggle().props['aria-expanded'],true)
  h.fire(toggle(),'onClick')
  assert.equal(toggle().props['aria-expanded'],false)
  assert.equal(h.render('ConversationDetailsPanel',{userId:'first',children:'Details'}).props.hidden,true)
  const hidden=h.render('InboxWorkspace',{userId:'first',details:true})
  assert.equal((hidden.props.children as Element[])[2],false)
  assert.equal(((h.render('DesktopNavigation',{userId:'first'}).props.children as Element[])[0]).props['aria-expanded'],true)
  h.fire(toggle(),'onClick')
  assert.equal(h.render('ConversationDetailsPanel',{userId:'first'}).props.hidden,false)
  assert.equal(toggle().props['aria-expanded'],true)
})

test('resize divider supports drag, pointer cancellation, keyboard and reset', () => {
  const h = harness()
  const workspace = h.render('InboxWorkspace', { userId: 'first', details: false })
  const divider = (workspace.props.children as Element[])[1]
  const committed: unknown[] = [], previews: unknown[] = []
  divider.props.onCommit = (patch: unknown) => committed.push(patch)
  divider.props.onPreview = (patch: unknown) => previews.push(patch)
  h.reset()
  const node = h.resolve(divider)
  const event = (clientX: number) => ({ button: 0, pointerId: 1, clientX, preventDefault() {}, currentTarget: { focus() {}, setPointerCapture() {}, releasePointerCapture() {} } })
  h.fire(node, 'onPointerDown', event(336))
  h.fire(node, 'onPointerMove', event(430))
  h.fire(node, 'onPointerUp', event(440))
  assert.equal(JSON.stringify(committed[0]), '{"listWidth":440}')
  assert.equal(JSON.stringify(previews[0]), '{"listWidth":430}')
  h.fire(node, 'onPointerDown', event(336))
  h.fire(node, 'onPointerCancel')
  h.fire(node, 'onPointerUp', event(500))
  assert.equal(committed.length, 1)
  h.fire(node, 'onKeyDown', { key: 'ArrowRight', preventDefault() {} })
  assert.equal(JSON.stringify(committed[1]), '{"listWidth":352}')
  h.fire(node, 'onDoubleClick')
  assert.equal(JSON.stringify(committed[2]), '{"listWidth":336}')
})
