export type ProfileMetrics = {
  publicProfileUrl?: string | null
  talentBadge: string | null
  totalEarningsLabel: string | null
  totalFeedback: number | null
  totalFixedJobs: number | null
  totalHourlyJobs: number | null
  totalJobs: number | null
  activeHourlyContracts: number | null
  committedHoursPerWeek: number | null
  availabilityLabel: string | null
}

type Unknown = Record<string, unknown>

const record = (value: unknown): Unknown =>
  value && typeof value === 'object' ? (value as Unknown) : {}
const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : null
const number = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value)
  }
  return null
}

/** Map only stable, aggregate fields. Never retain the raw profile response. */
export function profileMetricsFromPayload(payload: unknown): ProfileMetrics {
  const root = record(payload)
  const data = record(root.data)
  const aggregates = record(data.profileAggregates)
  const availability = record(root.availability)

  return {
    talentBadge: text(aggregates.top_rated),
    totalEarningsLabel: text(aggregates.totalEarnings),
    totalFeedback: number(aggregates.totalFeedback),
    totalFixedJobs: number(aggregates.totalFixedJobs),
    totalHourlyJobs: number(aggregates.totalHourlyJobs),
    totalJobs: number(aggregates.totalJobs),
    activeHourlyContracts: number(availability.active_hourly_contracts),
    committedHoursPerWeek: number(availability.committed_hours_per_week),
    availabilityLabel: text(availability.hours_per_week),
  }
}

/** Keep only a public Upwork profile link, without campaign or tracking parameters. */
export function publicProfileUrlFromPayload(payload:unknown):string|null {
  const raw=record(record(payload).data).profile_url
  if(typeof raw!=='string')return null
  try {
    const url=new URL(raw)
    if(url.protocol!=='https:' || !['upwork.com','www.upwork.com'].includes(url.hostname) || url.username || url.password || url.port || !/^\/(freelancers|fl)\/[A-Za-z0-9_~.-]+\/?$/.test(url.pathname))return null
    url.search='';url.hash=''
    return url.href
  }catch{return null}
}
