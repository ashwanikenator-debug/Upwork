import type { ProfileFeedbackEntry, ProfilePerformanceSnapshot } from './database.types'

export type PerformanceAlert = {
  severity: 'watch' | 'risk'
  message: string
}

const BADGE_RANK: Record<string, number> = {
  'rising talent': 1,
  'top rated': 2,
  'top rated plus': 3,
  'expert-vetted': 4,
  'expert vetted': 4,
}

/** Latest snapshot plus the newest observation at least 28 days older. */
export function comparisonSnapshots(snapshots: ProfilePerformanceSnapshot[]): {
  current: ProfilePerformanceSnapshot | null
  previous: ProfilePerformanceSnapshot | null
} {
  const ordered = [...snapshots].sort((a, b) => b.captured_on.localeCompare(a.captured_on))
  const current = ordered[0] ?? null
  if (!current) return { current: null, previous: null }

  const threshold = new Date(`${current.captured_on}T00:00:00Z`)
  threshold.setUTCDate(threshold.getUTCDate() - 28)
  const cutoff = threshold.toISOString().slice(0, 10)
  const previous = ordered.find((snapshot) => snapshot.captured_on <= cutoff) ?? null
  return { current, previous }
}

export function numberDelta(
  current: number | null | undefined,
  previous: number | null | undefined,
): number | null {
  return current == null || previous == null ? null : Number(current) - Number(previous)
}

export function latestFiveAverage(feedback: ProfileFeedbackEntry[]): number | null {
  const ratings = [...feedback]
    .sort((a, b) => (b.ended_on ?? b.created_at).localeCompare(a.ended_on ?? a.created_at))
    .slice(0, 5)
    .map((entry) => Number(entry.rating))
    .filter(Number.isFinite)
  if (ratings.length === 0) return null
  return Math.round((ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) * 100) / 100
}

export function performanceAlerts(input: {
  current: ProfilePerformanceSnapshot | null
  previous: ProfilePerformanceSnapshot | null
  feedback: ProfileFeedbackEntry[]
  breachedReplies: number
  lastWeekHours: number | null
  connectionError?: string | null
}): PerformanceAlert[] {
  const { current, previous } = input
  const alerts: PerformanceAlert[] = []

  if (input.connectionError) alerts.push({ severity: 'risk', message: 'Upwork connection needs attention' })
  if (current?.jss != null && current.jss < 90) {
    alerts.push({ severity: current.jss < 80 ? 'risk' : 'watch', message: `JSS is ${current.jss}%` })
  }
  const jssChange = numberDelta(current?.jss, previous?.jss)
  if (jssChange != null && jssChange < 0) {
    alerts.push({ severity: jssChange <= -5 ? 'risk' : 'watch', message: `JSS fell ${Math.abs(jssChange)} points` })
  }
  const ratingChange = numberDelta(current?.public_rating, previous?.public_rating)
  if (ratingChange != null && ratingChange < 0) {
    alerts.push({ severity: 'watch', message: `Rating fell ${Math.abs(ratingChange).toFixed(2)}` })
  }
  if (current?.public_rating != null && Number(current.public_rating) < 4.5) {
    alerts.push({ severity: 'risk', message: `Public rating is ${Number(current.public_rating).toFixed(2)}` })
  }
  if (current?.talent_badge && previous?.talent_badge) {
    const currentRank = BADGE_RANK[current.talent_badge.toLowerCase()] ?? 0
    const previousRank = BADGE_RANK[previous.talent_badge.toLowerCase()] ?? 0
    if (currentRank < previousRank) {
      alerts.push({ severity: 'risk', message: `Badge changed from ${previous.talent_badge} to ${current.talent_badge}` })
    }
  }
  const recentAverage = latestFiveAverage(input.feedback)
  if (recentAverage != null && recentAverage < 4.5) {
    alerts.push({ severity: recentAverage < 4 ? 'risk' : 'watch', message: `Latest-five feedback averages ${recentAverage.toFixed(2)}` })
  }
  if (input.breachedReplies > 0) {
    alerts.push({ severity: 'risk', message: `${input.breachedReplies} client repl${input.breachedReplies === 1 ? 'y is' : 'ies are'} over 24 hours` })
  }
  if (input.lastWeekHours != null && input.lastWeekHours > 120) {
    alerts.push({ severity: 'risk', message: `Last week reached ${input.lastWeekHours} hours` })
  }

  return alerts
}
