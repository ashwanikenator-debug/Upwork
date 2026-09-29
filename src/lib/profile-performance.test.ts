import assert from 'node:assert/strict'
import test from 'node:test'

import type { ProfileFeedbackEntry, ProfilePerformanceSnapshot } from './database.types.ts'
import { comparisonSnapshots, latestFiveAverage, performanceAlerts } from './profile-performance.ts'

function snapshot(date: string, values: Partial<ProfilePerformanceSnapshot> = {}): ProfilePerformanceSnapshot {
  return {
    id: 1,
    profile_id: 'profile',
    captured_on: date,
    jss: null,
    public_rating: null,
    public_review_count: null,
    lifetime_hours: null,
    talent_badge: null,
    total_earnings_label: null,
    total_feedback: null,
    total_fixed_jobs: null,
    total_hourly_jobs: null,
    total_jobs: null,
    active_hourly_contracts: null,
    committed_hours_per_week: null,
    availability_label: null,
    captured_by: null,
    api_refreshed_at: null,
    manual_updated_at: null,
    created_at: `${date}T00:00:00Z`,
    updated_at: `${date}T00:00:00Z`,
    ...values,
  }
}

function feedback(id: number, rating: number): ProfileFeedbackEntry {
  return {
    id,
    profile_id: 'profile',
    client_name: null,
    contract_title: `Contract ${id}`,
    rating,
    feedback_text: null,
    ended_on: `2026-09-${String(id).padStart(2, '0')}`,
    recorded_by: null,
    created_at: '2026-09-29T00:00:00Z',
  }
}

test('compares current performance with an observation at least four weeks old', () => {
  const result = comparisonSnapshots([
    snapshot('2026-09-29'),
    snapshot('2026-09-15'),
    snapshot('2026-08-30'),
  ])
  assert.equal(result.current?.captured_on, '2026-09-29')
  assert.equal(result.previous?.captured_on, '2026-08-30')
})

test('latest five feedback excludes older ratings', () => {
  assert.equal(latestFiveAverage([1, 2, 3, 4, 5, 6].map((n) => feedback(n, n === 1 ? 1 : 5))), 5)
})

test('detects JSS and badge deterioration', () => {
  const alerts = performanceAlerts({
    current: snapshot('2026-09-29', { jss: 84, talent_badge: 'Rising Talent' }),
    previous: snapshot('2026-08-29', { jss: 92, talent_badge: 'Top Rated' }),
    feedback: [],
    breachedReplies: 0,
    lastWeekHours: 40,
  })
  assert.ok(alerts.some((alert) => alert.message === 'JSS fell 8 points'))
  assert.ok(alerts.some((alert) => alert.message.includes('Badge changed')))
})
