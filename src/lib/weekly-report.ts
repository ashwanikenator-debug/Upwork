import { roundedHours } from './upwork/timesheets.ts'
import type { HoursDay } from './profile-report'

const DAY = 86400000
export function billingWeek(date = new Date()) {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  return new Date(midnight - ((date.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0,10)
}
export function validReportWeek(value: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value
    && date.getUTCDay() === 1 && value >= '2000-01-03' && value <= billingWeek(now)
}
export function weekDates(week: string) {
  return Array.from({length:7}, (_,i) => new Date(Date.parse(`${week}T00:00:00Z`) + i * DAY).toISOString().slice(0,10))
}
export type PaymentTerms = {contract_type: string | null; contract_kind?: string | null; weekly_charge_amount?: number | null; weekly_hours_limit?: number | null}
export function hasWeeklyPayment(c: PaymentTerms) {
  return (c.weekly_charge_amount ?? 0) > 0 || !!c.contract_kind?.toUpperCase().includes('WEEKLY')
}
export function paymentLabel(c: PaymentTerms) {
  if (hasWeeklyPayment(c)) return c.contract_type?.toUpperCase().includes('HOURLY') && (c.weekly_hours_limit ?? 0) > 0 ? 'Hourly + weekly payment' : 'Weekly payment'
  if (c.contract_type?.toUpperCase().includes('HOURLY')) return 'Hourly'
  if (/FIXED|MILESTONE/i.test(c.contract_type ?? '')) return 'Milestone'
  return c.contract_type || 'Type unavailable'
}
export function dailyActuals(rows: HoursDay[], profile: string | null, contract: string, week: string, now = new Date()) {
  const today = now.toISOString().slice(0,10)
  const days = weekDates(week).map(date => {
    if (date > today) return {date, hours:null, partialHours:null, future:true}
    const row = rows.find(r => r.profile_id === profile && r.work_date === date && r.week_start === week)
    const value = row?.contract_hours?.[contract]
    const fresh = !!row && Number.isFinite(Date.parse(row.fetched_at)) && Date.parse(row.fetched_at) >= now.getTime() - DAY
    const valid=fresh && typeof value==='number' && Number.isFinite(value) && value>=0
    return {date, future:false, hours: valid && row?.is_complete ? value : null, partialHours:valid && !row?.is_complete ? value : null}
  })
  const elapsed = days.filter(d => !d.future)
  return {days, verifiedDays:elapsed.filter(d=>d.hours!==null).length, elapsedDays:elapsed.length,
    total: elapsed.length && elapsed.every(d => d.hours !== null) ? roundedHours(elapsed.reduce((s,d) => s + d.hours!,0)) : null}
}
export function reportPagination(count:number,pageValue:string,sizeValue:string) {
  const size=[10,25,50].includes(Number(sizeValue))?Number(sizeValue):25
  const pages=Math.max(1,Math.ceil(count/size)), parsed=Number(pageValue)
  const page=Math.min(pages,Math.max(1,Number.isSafeInteger(parsed)?parsed:1))
  return {page,size,pages,start:(page-1)*size,end:Math.min(count,page*size)}
}
export function hoursGap(limit: number | null, actual: number | null) {
  if (limit == null || actual == null || !Number.isFinite(limit) || !Number.isFinite(actual) || limit < 0 || actual < 0) return null
  return {remaining:roundedHours(Math.max(0,limit-actual)), over:roundedHours(Math.max(0,actual-limit))}
}
export type LimitObservation = {id:number; contract_id:string; old_limit:number|null; new_limit:number|null; observed_at:string; baseline:boolean}
export function observedLimit(history: LimitObservation[], contract: string, week: string, current: number | null, now = new Date()) {
  if (week === billingWeek(now)) return current
  const end = Date.parse(`${week}T00:00:00Z`) + 7 * DAY
  const observation = history.filter(h => h.contract_id === contract && Date.parse(h.observed_at) < end)
    .sort((a,b) => b.observed_at.localeCompare(a.observed_at) || b.id-a.id)[0]
  return observation?.new_limit ?? null
}
