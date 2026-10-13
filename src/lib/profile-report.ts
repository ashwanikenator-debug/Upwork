import { previousIstWeek, roundedHours } from './upwork/timesheets.ts'
import type { TimeReport } from './upwork/types'
import { hasWeeklyPayment, type PaymentTerms } from './weekly-report.ts'

export function contractDayHours(ids: string[], reports: TimeReport[], complete: boolean): Record<string, number> | null {
  if (!complete || reports.some((r) => !r.contractId || !Number.isFinite(r.totalHoursWorked) || r.totalHoursWorked < 0)) return null
  const totals = Object.fromEntries(ids.map((id) => [id, 0]))
  for (const report of reports) totals[report.contractId!] = (totals[report.contractId!] ?? 0) + report.totalHoursWorked
  return Object.fromEntries(Object.entries(totals).map(([id, hours]) => [id, roundedHours(hours)]))
}
export function reportWeeks(now = new Date()) {
  const last = previousIstWeek(now)
  const thisStart = new Date(Date.parse(`${last.start}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10)
  return { last, thisStart }
}
export function newContractWeek(startedAt: string | null, now = new Date()): 'this' | 'last' | null {
  if (!startedAt || !Number.isFinite(Date.parse(startedAt))) return null
  const started = Date.parse(startedAt), { last, thisStart } = reportWeeks(now)
  if (started > now.getTime()) return null
  if (started >= Date.parse(`${thisStart}T00:00:00+05:30`)) return 'this'
  if (started >= Date.parse(`${last.start}T00:00:00+05:30`)) return 'last'
  return null
}
export type HoursDay = { profile_id: string; work_date: string; week_start: string; is_complete: boolean; fetched_at: string; hours_worked: number | null; contract_hours?: Record<string, number> | null }
export function verifiedWeekHours(days: HoursDay[], profileId: string, contractId?: string, now = new Date()): number | null {
  const week = previousIstWeek(now)
  const rows = week.days.map((date) => days.find((d) => d.profile_id === profileId && d.work_date === date && d.week_start === week.start))
  if (rows.some((d) => !d?.is_complete || Date.parse(d.fetched_at) < now.getTime() - 86400000 || !Number.isFinite(Date.parse(d.fetched_at)))) return null
  const values = rows.map((d) => contractId ? d!.contract_hours?.[contractId] : d!.hours_worked)
  if (values.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0)) return null
  return roundedHours(values.reduce<number>((sum, n) => sum + n!, 0))
}
export function zeroHoursEligible(contract: PaymentTerms & { status: string | null; started_at: string | null; fetched_at: string }, hours: number | null, now = new Date()): boolean {
  // A zero/unknown hourly allowance does not require tracked time. In particular
  // Upwork can omit weekly salary from the payload; never treat that as no salary.
  if (hasWeeklyPayment(contract) || !(typeof contract.weekly_hours_limit === 'number' && Number.isFinite(contract.weekly_hours_limit) && contract.weekly_hours_limit > 0)) return false
  return contract.status?.toUpperCase() === 'ACTIVE' && !!contract.contract_type?.toUpperCase().includes('HOURLY') && hours === 0
    && !!contract.started_at && Date.parse(contract.started_at) < Date.parse(`${previousIstWeek(now).start}T00:00:00+05:30`)
    && Date.parse(contract.fetched_at) >= now.getTime() - 86400000
}
