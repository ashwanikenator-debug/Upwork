import assert from 'node:assert/strict'
import test from 'node:test'
import { attachProjectProfiles } from './project-profiles.ts'
import type { WorkloadProject } from './workload'
const project: WorkloadProject = { contract_id:'c',title:'Test',client_name:'Client',status:'ACTIVE',contract_type:'HOURLY',weekly_hours_limit:5,fetched_at:'2026-10-01',roomIds:[],memberIds:[] }
test('unique account matches contracts before chat sync; shared account is not guessed', () => {
  const profiles=[{ id:'a', label:'A', org_uid:'org' }]
  assert.deepEqual(attachProjectProfiles([project],[{ contract_id:'c',org_uid:'org' }],[],profiles)[0].profileIds,['a'])
  assert.deepEqual(attachProjectProfiles([project],[{ contract_id:'c',org_uid:'org' }],[],[...profiles,{ id:'b',label:'B',org_uid:'org' }])[0].profileIds,[])
})
test('exact chat links take precedence and deduplicate multiple rooms', () => {
  const profiles=[{ id:'a', label:'A', org_uid:'org' },{ id:'b', label:'B', org_uid:'org' }]
  assert.deepEqual(attachProjectProfiles([{...project,roomIds:['r1','r2']}],[{contract_id:'c',org_uid:'org'}],
    [{room_id:'r1',profile_id:'b'},{room_id:'r2',profile_id:'b'},{room_id:'r1',profile_id:'disconnected'}],profiles)[0].profileIds,['b'])
})
