import assert from 'node:assert/strict'
import test from 'node:test'

import {
  INBOX_VIEWS,
  inboxHref,
  parseContractStatus,
  parseQuery,
  type InboxFilters,
} from './inbox-filters.ts'

test('Pending replies retains the waiting filter and its count', () => {
  assert.deepEqual(INBOX_VIEWS.find((view) => view.key === 'waiting'), {
    key: 'waiting', label: 'Pending replies', countable: true,
  })
})

const BASE: InboxFilters = {
  profile: null,
  user: null,
  view: 'waiting',
  query: null,
  contractStatus: null,
  wait: null,
  assignee: null,
}

test('client search and contract status are shareable URL filters', () => {
  assert.equal(
    inboxHref(BASE, {
      view: 'all',
      query: 'Ajai Grewal',
      contractStatus: 'PAUSED',
    }),
    '/inbox?view=all&q=Ajai+Grewal&status=paused',
  )
})

test('thread links preserve the client search and contract status', () => {
  const filters: InboxFilters = {
    ...BASE,
    view: 'all',
    query: 'Licia Freeman',
    contractStatus: 'ACTIVE',
  }

  assert.equal(
    inboxHref(filters, {}, '/inbox/room-123'),
    '/inbox/room-123?view=all&q=Licia+Freeman&status=active',
  )
})

test('search input is trimmed, compacted and bounded', () => {
  assert.equal(parseQuery('  Licia    Freeman  '), 'Licia Freeman')
  assert.equal(parseQuery('   '), null)
  assert.equal(parseQuery('a'.repeat(100))?.length, 80)
})

test('only active and paused are accepted as contract filters', () => {
  assert.equal(parseContractStatus('active'), 'ACTIVE')
  assert.equal(parseContractStatus(' PAUSED '), 'PAUSED')
  assert.equal(parseContractStatus('ended'), null)
  assert.equal(parseContractStatus(undefined), null)
})
