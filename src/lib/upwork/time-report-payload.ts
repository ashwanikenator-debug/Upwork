import type { TimeReportPage } from './types'
export function timeReportPage(payload: unknown): TimeReportPage {
  const record = (x: unknown): Record<string,unknown> => x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string,unknown> : {}
  const root = record(payload), data = record(root.data)
  const report = record(data.contractTimeReport ?? root.contractTimeReport)
  const total = Number(report.totalCount), info = record(report.pageInfo)
  if (!Array.isArray(report.edges) || report.totalCount == null || !Number.isInteger(total) || total < 0 || (info.hasNextPage !== undefined && typeof info.hasNextPage !== 'boolean')) throw new Error('Time report is incomplete or has an unsupported response shape')
  const items = report.edges.map(raw => {
    const edge = record(raw), node = record(edge.node), contract = record(node.contract)
    const hours = typeof node.totalHoursWorked === 'number' || typeof node.totalHoursWorked === 'string' && node.totalHoursWorked.trim() !== '' ? Number(node.totalHoursWorked) : NaN
    if (!Number.isFinite(hours) || hours < 0 || typeof node.dateWorkedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(node.dateWorkedOn) || typeof contract.id !== 'string' || !contract.id || typeof edge.cursor !== 'string' || !edge.cursor) throw new Error('Time report contains an unverified date, contract, hours or row identifier')
    return {reportId:edge.cursor,contractId:contract.id,dateWorkedOn:node.dateWorkedOn.slice(0,10),totalHoursWorked:hours}
  })
  if (new Set(items.map(i => i.reportId)).size !== items.length || items.length > total) throw new Error('Time report contains duplicate or inconsistent rows')
  return {items,totalCount:total,hasNextPage:info.hasNextPage === true || items.length < total}
}
