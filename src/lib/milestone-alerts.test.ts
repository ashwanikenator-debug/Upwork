import test from 'node:test'
import assert from 'node:assert/strict'
import { milestoneAlertKind } from './milestone-alerts.ts'
import type { Milestone } from './upwork/types'
const now = new Date('2026-10-13T08:00:00Z')
const m: Milestone = {milestoneId:'m',contractId:'c',title:'Delivery',description:null,state:'FUNDED',stateLabel:null,
 depositAmount:100,fundedAmount:100,paidAmount:0,currency:'USD',submissionCount:0,dueAt:'2026-10-15',submittedAt:null,deliverables:[]}
test('milestones remind from two calendar days before due and escalate after due day',()=>{
 assert.equal(milestoneAlertKind(m,now),'milestone_due')
 assert.equal(milestoneAlertKind({...m,dueAt:'2026-10-16'},now),null)
 assert.equal(milestoneAlertKind({...m,dueAt:'2026-10-13'},now),'milestone_due')
 assert.equal(milestoneAlertKind({...m,dueAt:'2026-10-12'},now),'milestone_overdue')
})
test('submitted, paid, cancelled, unknown and missing-date work is never blamed as overdue',()=>{
 for(const patch of [{submittedAt:now.toISOString()},{submissionCount:1},{paidAmount:100},{state:'CANCELLED'},
  {state:'PAID'},{state:'UNDER_REVIEW'},{state:'Unknown'},{dueAt:null},{dueAt:'invalid'}]) {
  assert.equal(milestoneAlertKind({...m,dueAt:'2026-10-12',...patch},now),null)
 }
})
