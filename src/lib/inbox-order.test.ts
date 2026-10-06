import assert from 'node:assert/strict'
import test from 'node:test'
import { conversationsForView } from './inbox-order.ts'
import type { WaitState } from './wait.ts'

const answered: WaitState = { awaiting: false, unknown: false, repliedAt: null }
const waiting = (seconds: number): WaitState => ({
  awaiting: true, unknown: false, since: '2026-10-01T00:00:00Z',
  seconds, level: 'fresh', label: 'waiting', inferred: false,
})
const room = (roomId: string, latestStoryAt: string | null, options = {}) => ({
  roomId, latestStoryAt, contractStatus: 'ACTIVE' as 'ACTIVE' | 'PAUSED',
  wait: answered, unread: 0, mine: false, ...options,
})
const ids = (rooms: { roomId: string }[]) => rooms.map((r) => r.roomId)

test('All puts latest messages first, irrespective of waiting or contract status', () => {
  const rooms = [
    room('old-pending', '2026-10-01T12:00:00Z', { wait: waiting(100000) }),
    room('new-reply', '2026-10-05T12:00:00Z'),
    room('newest-paused', '2026-10-06T12:00:00Z', { contractStatus: 'PAUSED' }),
  ]
  assert.deepEqual(ids(conversationsForView(rooms, 'all')), ['newest-paused', 'new-reply', 'old-pending'])
  assert.deepEqual(ids(rooms), ['old-pending', 'new-reply', 'newest-paused'])
})

test('Pending replies excludes answered/unread chats and retains paused waiting chats', () => {
  const rooms = [
    room('answered', '2026-10-06T12:00:00Z', { unread: 2 }),
    room('short-active', null, { wait: waiting(100) }),
    room('paused', null, { contractStatus: 'PAUSED', wait: waiting(10000) }),
    room('long-active', null, { wait: waiting(1000) }),
  ]
  assert.deepEqual(ids(conversationsForView(rooms, 'waiting')), ['long-active', 'short-active', 'paused'])
})

test('Unread and mine retain their membership filters', () => {
  const rooms = [room('unread', null, { unread: 1 }), room('mine', null, { mine: true }), room('other', null)]
  assert.deepEqual(ids(conversationsForView(rooms, 'unread')), ['unread'])
  assert.deepEqual(ids(conversationsForView(rooms, 'mine')), ['mine'])
})

test('All compares actual times across offsets and places missing dates last deterministically', () => {
  const rooms = [
    room('missing', null), room('invalid', 'invalid'),
    room('earlier', '2026-10-06T15:00:00+05:30'),
    room('later', '2026-10-06T12:00:00Z'),
  ]
  assert.deepEqual(ids(conversationsForView(rooms, 'all')), ['later', 'earlier', 'invalid', 'missing'])
})

test('All preserves room details and input scope without modifying source data', () => {
  const rooms = Object.freeze([Object.freeze({ ...room('only-visible-room', null), name: 'Client' })])
  const result = conversationsForView(rooms, 'all')
  assert.equal(result.length, 1)
  assert.equal(result[0], rooms[0])
  assert.equal(result[0].name, 'Client')
})
