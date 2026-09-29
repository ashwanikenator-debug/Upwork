export const PROFILE_WEEKLY_PLANNING_CAP_HOURS = 120

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

function isoDate(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10)
}

/** The previous completed Monday–Sunday week in the agency's IST timezone. */
export function previousIstWeek(reference = new Date()): {
  start: string
  end: string
  days: string[]
} {
  const ist = new Date(reference.getTime() + IST_OFFSET_MS)
  const daysSinceMonday = (ist.getUTCDay() + 6) % 7
  const thisMonday = Date.UTC(
    ist.getUTCFullYear(),
    ist.getUTCMonth(),
    ist.getUTCDate() - daysSinceMonday,
  )
  const previousMonday = thisMonday - 7 * DAY_MS
  const days = Array.from({ length: 7 }, (_, index) => isoDate(previousMonday + index * DAY_MS))

  return { start: days[0]!, end: days[6]!, days }
}

export function roundedHours(hours: number): number {
  return Math.round(hours * 100) / 100
}
