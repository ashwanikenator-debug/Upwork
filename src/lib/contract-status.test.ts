import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  asWorkingContractStatus,
  contractStatusLabel,
  normalizeContractStatus,
} from './contract-status.ts'

test('active and paused contracts belong in the working inbox', () => {
  assert.equal(asWorkingContractStatus('ACTIVE'), 'ACTIVE')
  assert.equal(asWorkingContractStatus('PAUSED'), 'PAUSED')
})

test('contract status is normalized before it reaches the interface', () => {
  assert.equal(asWorkingContractStatus(' active '), 'ACTIVE')
  assert.equal(asWorkingContractStatus('paused'), 'PAUSED')
  assert.equal(normalizeContractStatus(' ended '), 'ENDED')
})

test('ended and unknown conversations stay out of the working inbox', () => {
  assert.equal(asWorkingContractStatus('ENDED'), null)
  assert.equal(asWorkingContractStatus(null), null)
})

test('working contract labels are written for people, not APIs', () => {
  assert.equal(contractStatusLabel('ACTIVE'), 'Active')
  assert.equal(contractStatusLabel('PAUSED'), 'Paused')
})
