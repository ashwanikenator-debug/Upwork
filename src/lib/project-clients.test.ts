import assert from 'node:assert/strict'
import test from 'node:test'
import { attachProjectClients, matchesProjectSearch, projectClientLabel } from './project-clients.ts'
import type { WorkloadProject, WorkloadRoom } from './workload'

const project: WorkloadProject = { contract_id: 'contract', title: 'SEO project', client_name: 'Company Ltd', status: 'ACTIVE', contract_type: 'HOURLY', weekly_hours_limit: 5, fetched_at: '', roomIds: ['room'], memberIds: ['member'] }
const room: WorkloadRoom = { room_id: 'room', room_name: 'Alex Smith, Company Ltd', contract_id: 'contract', contract_status: 'ACTIVE' }

test('project displays linked client chat name without losing company or assignment data', () => {
  const p = attachProjectClients([{ ...project, profileIds: ['profile'] }], [room])[0]
  assert.equal(projectClientLabel(p), 'Alex Smith, Company Ltd')
  assert.equal(p.client_name, 'Company Ltd')
  assert.deepEqual(p.memberIds, ['member'])
  assert.deepEqual(p.profileIds, ['profile'])
})
test('client search includes chat name, contract company, project title and ID', () => {
  const p = attachProjectClients([project], [room])[0]
  for (const query of [' alex smith ', 'Company Ltd', 'SEO', 'contract', '']) assert.equal(matchesProjectSearch(p, query), true)
  assert.equal(matchesProjectSearch(p, 'unrelated'), false)
})
test('missing or differently linked chats cannot supply another client name', () => {
  for (const rooms of [[], [{ ...room, contract_id: 'other' }], [{ ...room, room_name: '  ' }]]) {
    const p = attachProjectClients([project], rooms)[0]
    assert.equal(projectClientLabel(p), 'Company Ltd')
    assert.equal(matchesProjectSearch(p, 'Alex Smith'), false)
  }
  assert.equal(projectClientLabel(attachProjectClients([{ ...project, client_name: null }], [])[0]), 'Client name unavailable')
})
test('multiple exact linked chats retain all names and deduplicate labels', () => {
  const p = attachProjectClients([{ ...project, roomIds: ['room', 'room', 'second', 'third'] }], [room, { ...room, room_id: 'second' }, { ...room, room_id: 'third', room_name: 'Jamie Smith' }])[0]
  assert.equal(p.clientChats.length, 3)
  assert.equal(projectClientLabel(p), 'Alex Smith, Company Ltd · Jamie Smith')
  assert.equal(matchesProjectSearch(p, 'Jamie'), true)
})
