import assert from 'node:assert/strict'
import test from 'node:test'
import { buildWorkloadProjects, summarizeWorkload } from './workload.ts'
import type { WorkloadContract, WorkloadPlan, WorkloadSetting } from './workload.ts'

const contract = (id: string, status = 'ACTIVE'): WorkloadContract => ({ contract_id: id, status, title: id, client_name: id, contract_type: 'HOURLY', weekly_hours_limit: 20, fetched_at: '2026-10-01T00:00:00Z' })
const room = (id: string, contractId: string) => ({ room_id: id, contract_id: contractId, room_name: id, contract_status: 'ACTIVE' })
const plan = (id: string, user: string, hours: number | null): WorkloadPlan => ({ contract_id: id, user_id: user, weekly_hours: hours, due_on: null, priority: 'normal', blocker: '' })
const settings: WorkloadSetting[] = [{ user_id: 'a', lead_id: null, weekly_capacity: 40 }, { user_id: 'b', lead_id: 'a', weekly_capacity: 40 }]

test('explicit project ownership counts without chats and overrides legacy chat owners', () => {
  const { projects } = buildWorkloadProjects([contract('c'), contract('new', 'PAUSED')], [room('r', 'c')],
    [{ target_id: 'r', assigned_to: 'a' }], [{ contract_id: 'c', assigned_to: 'b' }, { contract_id: 'new', assigned_to: 'b' }])
  assert.deepEqual(projects.map((p) => p.memberIds), [['b'], ['b']])
  assert.equal(summarizeWorkload(['b'], projects, [], settings).active.length, 1)
  assert.equal(summarizeWorkload(['b'], projects, [], settings).paused.length, 1)
  assert.equal(summarizeWorkload(['a'], projects, [], settings).assigned.length, 0)
})

test('manager oversight does not double count delegated effort as personal work', () => {
  const { projects } = buildWorkloadProjects([contract('c')],[],[],[{contract_id:'c',assigned_to:'b',manager_id:'a'}])
  assert.equal(projects[0].managerId,'a')
  assert.equal(summarizeWorkload(['a'],projects,[],settings).active.length,0)
  assert.equal(summarizeWorkload(['b'],projects,[],settings).active.length,1)
})

test('shared contracts count once at team level and hours count only the individual shares', () => {
  const { projects } = buildWorkloadProjects([contract('c')], [room('r1', 'c'), room('r2', 'c'), room('r3', 'c')], [
    { target_id: 'r1', assigned_to: 'a' }, { target_id: 'r2', assigned_to: 'a' }, { target_id: 'r3', assigned_to: 'b' },
  ])
  assert.equal(projects.length, 1)
  assert.deepEqual(projects[0].memberIds, ['a', 'b'])
  const total = summarizeWorkload(['a', 'b'], projects, [plan('c', 'a', 5), plan('c', 'b', 10)], settings)
  assert.equal(total.active.length, 1)
  assert.equal(total.plannedHours, 15)
  assert.equal(total.contractLimit, 20)
  assert.equal(total.available, 65)
})

test('paused and ended contracts do not inflate active workload; fixed price work consumes planned hours', () => {
  const { projects, unmatchedRooms } = buildWorkloadProjects([contract('paused', 'PAUSED'), contract('ended', 'ENDED'), { ...contract('fixed'), contract_type: 'FIXED', weekly_hours_limit: null }], [room('r1', 'paused'), room('r2', 'ended'), room('r3', 'fixed')], [
    { target_id: 'r1', assigned_to: 'a' }, { target_id: 'r2', assigned_to: 'a' }, { target_id: 'r3', assigned_to: 'a' },
  ])
  const total = summarizeWorkload(['a'], projects, [plan('paused', 'a', 30), plan('fixed', 'a', 12)], settings)
  assert.equal(total.paused.length, 1)
  assert.equal(total.active.length, 1)
  assert.equal(total.pausedHours, 30)
  assert.equal(total.plannedHours, 12)
  assert.equal(total.available, 28)
  assert.equal(unmatchedRooms.length, 0)
})

test('missing estimates or unmatched chats never claim that a person has spare capacity', () => {
  const { projects } = buildWorkloadProjects([contract('c')], [room('r', 'c')], [{ target_id: 'r', assigned_to: 'a' }])
  const missing = summarizeWorkload(['a'], projects, [], settings)
  assert.equal(missing.state, 'Needs planning')
  assert.equal(missing.available, null)
  assert.equal(summarizeWorkload(['a'], projects, [plan('c', 'a', 0)], settings).available, 40)
  assert.equal(summarizeWorkload(['a'], projects, [plan('c', 'a', 0)], settings, ['a']).available, null)
  assert.equal(summarizeWorkload(['a'], projects, [plan('c', 'a', 10)], []).available, null)
})

test('reassignment ignores previous member hours and zero capacity signals unavailable', () => {
  const { projects } = buildWorkloadProjects([contract('c')], [room('r', 'c')], [{ target_id: 'r', assigned_to: 'b' }])
  assert.equal(summarizeWorkload(['b'], projects, [plan('c', 'a', 12)], settings).missingEstimates, 1)
  assert.equal(summarizeWorkload(['a'], projects, [], [{ user_id: 'a', lead_id: null, weekly_capacity: 0 }]).state, 'Unavailable')
  assert.equal(summarizeWorkload(['b'], projects, [plan('c', 'b', 45)], settings).state, 'Over capacity')
})
