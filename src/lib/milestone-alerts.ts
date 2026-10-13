import type { Milestone } from './upwork/types'

export type MilestoneAlertKind = 'milestone_due' | 'milestone_overdue'
/** Submitted work is awaiting review, not evidence that somebody failed to work. */
export function milestoneAlertKind(m: Milestone, now = new Date()): MilestoneAlertKind | null {
  if (!m.milestoneId || !m.dueAt || m.submittedAt || m.submissionCount > 0 || (m.paidAmount ?? 0) > 0) return null
  const state = (m.stateLabel || m.state).trim().toUpperCase().replaceAll('_',' ')
  if (!['OPEN','ACTIVE','FUNDED','PENDING','IN PROGRESS','NOT STARTED'].includes(state)) return null
  const due = Date.parse(m.dueAt)
  if (!Number.isFinite(due)) return null
  const calendarDay = (at: number) => new Date(at + 19800000).toISOString().slice(0,10)
  const dueDay = /^\d{4}-\d{2}-\d{2}$/.test(m.dueAt) ? m.dueAt : calendarDay(due)
  const today = calendarDay(now.getTime())
  const days = (Date.parse(dueDay) - Date.parse(today)) / 86400000
  return days < 0 ? 'milestone_overdue' : days <= 2 ? 'milestone_due' : null
}
