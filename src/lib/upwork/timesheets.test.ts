import assert from 'node:assert/strict'
import { test } from 'node:test'

import { previousIstWeek, roundedHours } from './timesheets.ts'

test('previous IST week is the completed Monday through Sunday', () => {
  assert.deepEqual(previousIstWeek(new Date('2026-09-29T07:00:00Z')), {
    start: '2026-09-21',
    end: '2026-09-27',
    days: [
      '2026-09-21',
      '2026-09-22',
      '2026-09-23',
      '2026-09-24',
      '2026-09-25',
      '2026-09-26',
      '2026-09-27',
    ],
  })
})

test('IST, rather than UTC, decides when a new reporting week starts', () => {
  assert.equal(previousIstWeek(new Date('2026-09-27T19:00:00Z')).start, '2026-09-21')
})

test('hours are kept to two useful decimal places', () => {
  assert.equal(roundedHours(13.6666666667), 13.67)
})
