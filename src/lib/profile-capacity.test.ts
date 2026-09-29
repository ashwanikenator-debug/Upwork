import assert from 'node:assert/strict'
import test from 'node:test'

import { profileCapacity } from './profile-capacity.ts'

test('counts unique contracts and sums active hourly weekly limits', () => {
  const result = profileCapacity(
    ['ajay'],
    [
      { room_id: 'room-1', profile_id: 'ajay' },
      { room_id: 'room-2', profile_id: 'ajay' },
      { room_id: 'room-3', profile_id: 'ajay' },
      { room_id: 'room-4', profile_id: 'ajay' },
    ],
    [
      {
        room_id: 'room-1',
        contract_id: 'hourly-1',
        status: 'ACTIVE',
        contract_type: 'HOURLY',
        weekly_hours_limit: 10,
      },
      // The same contract in a second room must not double the ten hours.
      {
        room_id: 'room-2',
        contract_id: 'hourly-1',
        status: 'ACTIVE',
        contract_type: 'HOURLY',
        weekly_hours_limit: 10,
      },
      {
        room_id: 'room-3',
        contract_id: 'fixed-1',
        status: 'ACTIVE',
        contract_type: 'MARKET_PLACE_FIXED_PRICE',
        weekly_hours_limit: null,
      },
      {
        room_id: 'room-4',
        contract_id: 'paused-1',
        status: 'PAUSED',
        contract_type: 'HOURLY',
        weekly_hours_limit: 20,
      },
    ],
  ).get('ajay')

  assert.deepEqual(result, {
    activeContracts: 2,
    pausedContracts: 1,
    activeHourlyContracts: 1,
    hourlyContractsWithLimit: 1,
    weeklyHoursAvailable: 10,
  })
})

test('reports hourly contracts whose weekly limit is unavailable', () => {
  const result = profileCapacity(
    ['pooja'],
    [{ room_id: 'room-1', profile_id: 'pooja' }],
    [
      {
        room_id: 'room-1',
        contract_id: 'hourly-1',
        status: 'active',
        contract_type: 'hourly',
        weekly_hours_limit: null,
      },
    ],
  ).get('pooja')

  assert.equal(result?.activeHourlyContracts, 1)
  assert.equal(result?.hourlyContractsWithLimit, 0)
  assert.equal(result?.weeklyHoursAvailable, 0)
})
