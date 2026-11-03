import assert from 'node:assert/strict'
import test from 'node:test'
import {competitorSnapshotExpiry} from './bidding-automations.ts'

test('competitor cache follows the selected period, including month ends',()=>{
 assert.equal(competitorSnapshotExpiry('2026-01-31T10:15:00Z','monthly'),'2026-02-28T10:15:00.000Z')
 assert.equal(competitorSnapshotExpiry('2028-01-31T10:15:00Z','monthly'),'2028-02-29T10:15:00.000Z')
 assert.equal(competitorSnapshotExpiry('2026-11-03T10:00:00Z','3_days'),'2026-11-06T10:00:00.000Z')
 assert.equal(competitorSnapshotExpiry('2026-11-03T10:00:00Z','weekly'),'2026-11-10T10:00:00.000Z')
 assert.equal(competitorSnapshotExpiry('invalid','daily'),null)
})
