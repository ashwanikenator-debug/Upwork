import { billingWeek, weekDates } from '../weekly-report.ts'

export type DayAttempt = {profile_id:string; work_date:string; attempted_at:string; outcome:string}
export type CachedDay = {profile_id:string; work_date:string; fetched_at:string; is_complete:boolean}
/** One failing profile/day must never monopolize the reporting queue. */
export function nextTimesheetTarget(
  profiles: {id:string;label:string}[], requestedWeeks:string[], existing:CachedDay[], attempts:DayAttempt[], now=new Date(),
) {
  const today=now.toISOString().slice(0,10), current=billingWeek(now)
  const previous=billingWeek(new Date(now.getTime()-7*86400000))
  const dates=[...new Set([...requestedWeeks,current,previous].flatMap(weekDates))].filter(d=>d<=today)
  const candidates=dates.flatMap(workDate=>profiles.map(profile=>{
    const row=existing.find(d=>d.profile_id===profile.id && d.work_date===workDate)
    const attempt=attempts.find(d=>d.profile_id===profile.id && d.work_date===workDate)
    const age=row?now.getTime()-Date.parse(row.fetched_at):Infinity
    const refreshMs=workDate===today?60*60_000:12*60*60_000
    return {profile,workDate,row,attempt,age,refreshMs}
  })).filter(c=>!(c.attempt && now.getTime()-Date.parse(c.attempt.attempted_at)<(c.attempt.outcome==='incomplete'?6:1)*60*60_000)
    && (!c.row?.is_complete || c.age>=c.refreshMs))
  // Refresh data nearing expiry before filling more historical weeks.
  candidates.sort((a,b)=>Number(!!b.row?.is_complete && b.age>=20*60*60_000)-Number(!!a.row?.is_complete && a.age>=20*60*60_000)
    || Number(!!a.attempt)-Number(!!b.attempt)
    || (a.attempt && b.attempt? a.attempt.attempted_at.localeCompare(b.attempt.attempted_at):0))
  return candidates[0] ?? null
}
