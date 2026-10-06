import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import * as formatting from './message-format.ts'

type Element = { type: string; props: Record<string, unknown> }
function editor(value = '', disabled = false, maxLength = 10240) {
  const hooks: unknown[] = []; let cursor = 0
  const exports: { MessageEditor?: (props: Record<string, unknown>) => Element } = {}
  const code = ts.transpileModule(readFileSync(new URL('../components/message-editor.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const jsx = (type: string, props: Record<string, unknown>) => ({ type, props })
  const changes: string[] = []
  const props = { value, disabled, maxLength, onChange: (next: string) => { changes.push(next); props.value = next } }
  runInNewContext(code, { exports, require: (id: string) => ({
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react': { useLayoutEffect() {}, useRef(initial: unknown) { const i = cursor++; hooks[i] ??= { current: initial }; return hooks[i] },
      useState(initial: unknown) { const i = cursor++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], (next: unknown) => { hooks[i] = next }] } },
    '@/lib/message-format': formatting, '@/components/message-text': { MessageText: 'message-text' },
  })[id] })
  function nodes(value: unknown): Element[] {
    if (Array.isArray(value)) return value.flatMap(nodes)
    if (!value || typeof value !== 'object' || !('props' in value)) return []
    const node = value as Element; return [node, ...nodes(node.props.children)]
  }
  function render() { cursor = 0; return nodes(exports.MessageEditor!(props)) }
  const button = (name: string) => render().find((n) => n.type === 'button' && (n.props['aria-label'] === name || n.props.children === name))!
  const click = (name: string) => (button(name).props.onClick as () => void)()
  return { render, button, click, changes }
}

test('formatting and quick replies only edit draft; every control is a non-submit button', () => {
  const h = editor()
  h.click('Bold selected text')
  assert.equal(h.changes[0], '**bold text**')
  h.click('Insert thumbs up')
  assert.equal(h.changes[1], '**bold text**👍')
  h.click('Quick replies'); h.click('Thanks!')
  assert.equal(h.changes[2], '**bold text**👍Thanks!')
  assert.ok(h.render().filter((n) => n.type === 'button').every((n) => n.props.type === 'button'))
})
test('pending editors cannot change text and insertions never silently truncate at limit', () => {
  const disabled = editor('', true)
  disabled.click('Insert thumbs up'); assert.equal(disabled.changes.length, 0)
  const limited = editor('hello', false, 6)
  limited.click('Insert thumbs up'); assert.equal(limited.changes.length, 0)
  assert.ok(limited.render().some((n) => n.props.role === 'status'))
})
