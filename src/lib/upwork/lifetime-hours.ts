import type { TimeReportPage } from './types'
import { roundedHours } from './timesheets.ts'
export type HoursRange={from:string;to:string}
export function advanceLifetime(pending:HoursRange[],total:number,page:TimeReportPage) {
  const range=pending[0]
  if (!range) throw new Error('No pending date range')
  if (page.hasNextPage || page.items.length!==page.totalCount) {
    if (range.from===range.to) throw new Error('Upwork cannot return all rows for a single contract day')
    const start=Date.parse(`${range.from}T00:00:00Z`), end=Date.parse(`${range.to}T00:00:00Z`)
    const mid=start+Math.floor((end-start)/86400000/2)*86400000
    return {total,pending:[{from:range.from,to:new Date(mid).toISOString().slice(0,10)},{from:new Date(mid+86400000).toISOString().slice(0,10),to:range.to},...pending.slice(1)]}
  }
  if (page.items.some(i=>i.dateWorkedOn<range.from || i.dateWorkedOn>range.to || !Number.isFinite(i.totalHoursWorked) || i.totalHoursWorked<0)) throw new Error('Time-report filter or hours could not be verified')
  return {total:roundedHours(total+page.items.reduce((s,i)=>s+i.totalHoursWorked,0)),pending:pending.slice(1)}
}
