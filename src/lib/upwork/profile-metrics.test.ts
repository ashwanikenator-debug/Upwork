import assert from 'node:assert/strict'
import { test } from 'node:test'

import { publicProfileUrlFromPayload, profileMetricsFromPayload } from './profile-metrics.ts'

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


test('public profile identity keeps the exact Upwork link without tracking or unsafe destinations',()=>{
 assert.equal(publicProfileUrlFromPayload({data:{profile_url:'https://www.upwork.com/freelancers/~123?utm_source=x'}}),'https://www.upwork.com/freelancers/~123')
 for(const value of ['https://evil.example/fl/test','javascript:alert(1)','https://www.upwork.com/login','https://user:pass@www.upwork.com/fl/test']) assert.equal(publicProfileUrlFromPayload({data:{profile_url:value}}),null)
 assert.equal(publicProfileUrlFromPayload({data:{identity:{name:'Display Name'}}}),null)
})
