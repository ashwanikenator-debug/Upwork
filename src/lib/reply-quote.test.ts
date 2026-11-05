import assert from 'node:assert/strict'
import test from 'node:test'
import {replyWithQuote} from './reply-quote.ts'

test('quoting preserves original message lines and the separate reply', () => {
  assert.equal(replyWithQuote('My answer', {storyId:'story', author:'Client', body:'First\r\nSecond'}), '> Client wrote\n> First\n> Second\n\nMy answer')
  assert.equal(replyWithQuote(' My answer ', null), ' My answer ')
})

test('quoted content counts toward the existing message limit without hidden truncation', () => {
  const body = 'a'.repeat(10240)
  const result = replyWithQuote('Answer', {storyId:'story', author:'Client\nname', body})
  assert.ok(result.length > 10240)
  assert.ok(result.includes(body))
  assert.ok(result.startsWith('> Client name wrote\n'))
})
