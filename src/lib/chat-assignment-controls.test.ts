import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

type Element = { type: string; props: Record<string, unknown> }
const code = ts.transpileModule(readFileSync(new URL('../components/thread-sidebar.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
function sidebar(fail = false, canAssign = true) {
  const state: unknown[] = []; let cursor = 0; let transition = Promise.resolve()
  const calls: unknown[][] = []; let refreshes = 0
  const exports: { ThreadSidebar?: (props: Record<string, unknown>) => Element } = {}
  const jsx = (type: string, props: Record<string, unknown>) => ({ type, props })
  const mocks: Record<string, unknown> = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useState(initial: unknown) { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], (value: unknown) => { state[i] = value }] }, useTransition() { return [false, (fn: () => Promise<void>) => { transition = fn() }] } },
    'next/navigation': { useRouter: () => ({ refresh() { refreshes++ } }) }, 'next/link': { default: 'a' },
    '@/app/inbox/actions': { assignRoom: async () => ({ ok: true }), syncThread: async () => ({ messages: 0 }), setSecondaryAssignee: async (...args: unknown[]) => { calls.push(args); return fail ? { error: 'Team changed. Refresh first.' } : { ok: true } } },
  }
  runInNewContext(code, { exports, require: (id: string) => mocks[id] })
  function render() {
    cursor = 0
    return exports.ThreadSidebar!({ roomId: 'room', assignedTo: 'primary', assignedName: 'Primary', currentUserId: 'lead', canAssign, isTeamLead: true, participantIds: [], observers: [{ id: 'observer', name: 'Observer' }], members: ['primary', 'observer', 'candidate'].map(id => ({ id, full_name: id, email: '', role: 'team_member' })) })
  }
  function nodes(value: unknown): Element[] {
    if (Array.isArray(value)) return value.flatMap(nodes)
    if (!value || typeof value !== 'object' || !('props' in value)) return []
    const node = value as Element; return [node, ...nodes(node.props.children)]
  }
  const select = () => nodes(render()).find(n => n.props['aria-label'] === 'Add secondary member')!
  const button = (label: string) => nodes(render()).find(n => n.type === 'button' && n.props.children === label)!
  const choose = () => (select().props.onChange as (e: unknown) => void)({ target: { value: 'candidate' } })
  const click = () => (button('Add secondary').props.onClick as () => void)()
  return { nodes, render, select, button, choose, click, calls, done: () => transition, refreshes: () => refreshes }
}
test('secondary picker excludes the primary and existing observers', () => {
  const h = sidebar()
  assert.deepEqual(h.nodes(h.select()).filter(n => n.type === 'option').map(n => n.props.value), ['', 'candidate'])
  assert.equal(h.button('Add secondary').props.disabled, true)
  h.choose(); assert.equal(h.button('Add secondary').props.disabled, false)
})
test('adding secondary sends only its access mutation with the expected primary', async () => {
  const h = sidebar(); h.choose(); h.click(); await h.done()
  assert.deepEqual(h.calls, [['room', 'candidate', true, 'primary']])
  assert.equal(h.refreshes(), 1); assert.equal(h.select().props.value, '')
})
test('failed secondary save preserves selection and read-only users have no add control', async () => {
  const h = sidebar(true); h.choose(); h.click(); await h.done()
  assert.equal(h.select().props.value, 'candidate'); assert.equal(h.refreshes(), 0)
  assert.equal(sidebar(false, false).select(), undefined)
})
