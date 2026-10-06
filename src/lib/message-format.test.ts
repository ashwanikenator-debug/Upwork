import assert from 'node:assert/strict'
import test from 'node:test'
import { formatMessageText, insertMessageText, messageParts } from './message-format.ts'

test('bold wraps selected text, preserves surrounding content and toggles off', () => {
  const edit = formatMessageText('Hello client!', 6, 12, '**')
  assert.deepEqual(edit, { value: 'Hello **client**!', start: 8, end: 14 })
  assert.deepEqual(formatMessageText(edit.value, edit.start, edit.end, '**'), { value: 'Hello client!', start: 6, end: 12 })
})
test('empty selection creates a selected placeholder ready to replace', () => {
  assert.deepEqual(formatMessageText('', 0, 0, '*'), { value: '*italic text*', start: 1, end: 12 })
})
test('emoji and quick reply insertion replaces only selection and preserves Unicode', () => {
  assert.deepEqual(insertMessageText('Hi there!', 3, 8, '👍'), { value: 'Hi 👍!', start: 5, end: 5 })
  assert.equal(insertMessageText('नमस्ते ', 7, 7, 'Thanks!').value, 'नमस्ते Thanks!')
})
test('formatting preview supports nested bold and italic while code remains literal', () => {
  assert.deepEqual(messageParts('**Hello *client***'), [{ kind: 'strong', children: [{ kind: 'text', text: 'Hello ' }, { kind: 'em', children: [{ kind: 'text', text: 'client' }] }] }])
  assert.deepEqual(messageParts('*Hello **client***'), [{ kind: 'em', children: [{ kind: 'text', text: 'Hello ' }, { kind: 'strong', children: [{ kind: 'text', text: 'client' }] }] }])
  assert.deepEqual(messageParts('`**literal**`'), [{ kind: 'code', text: '**literal**' }])
})
test('incomplete syntax, URLs and HTML stay text, never executable markup', () => {
  for (const text of ['**unfinished', '<script>alert(1)</script>', 'https://example.com/a_b?c=d', '👍 धन्यवाद']) {
    assert.deepEqual(messageParts(text), [{ kind: 'text', text }])
  }
})
