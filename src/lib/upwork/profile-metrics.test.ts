import assert from 'node:assert/strict'
import { test } from 'node:test'

import { profileMetricsFromPayload } from './profile-metrics.ts'

test('maps the aggregate profile fields returned by Upwork', () => {
  assert.deepEqual(
    profileMetricsFromPayload({
      availability: {
        active_hourly_contracts: 20,
        committed_hours_per_week: '258',
        hours_per_week: 'More than 30 hrs/week',
      },
      data: {
        profileAggregates: {
          top_rated: 'Top Rated Plus',
          totalEarnings: '$400K+',
          totalFeedback: 212,
          totalFixedJobs: 51,
          totalHourlyJobs: 434,
          totalJobs: 485,
        },
      },
    }),
    {
      talentBadge: 'Top Rated Plus',
      totalEarningsLabel: '$400K+',
      totalFeedback: 212,
      totalFixedJobs: 51,
      totalHourlyJobs: 434,
      totalJobs: 485,
      activeHourlyContracts: 20,
      committedHoursPerWeek: 258,
      availabilityLabel: 'More than 30 hrs/week',
    },
  )
})

test('missing and malformed fields stay null instead of inventing zeroes', () => {
  assert.deepEqual(profileMetricsFromPayload({ data: {} }), {
    talentBadge: null,
    totalEarningsLabel: null,
    totalFeedback: null,
    totalFixedJobs: null,
    totalHourlyJobs: null,
    totalJobs: null,
    activeHourlyContracts: null,
    committedHoursPerWeek: null,
    availabilityLabel: null,
  })
})
