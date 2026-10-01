import assert from 'node:assert/strict'
import test from 'node:test'
import { managerTeam } from './reporting.ts'
import type { WorkloadMember, WorkloadSetting } from './workload'
test('delegation lists only active leads and members under this manager', () => {
  const members: WorkloadMember[] = [
    {id:'lead',full_name:'Lead',role:'team_lead',is_active:true},
    {id:'member',full_name:'Member',role:'team_member',is_active:true},
    {id:'other',full_name:'Other',role:'team_member',is_active:true},
    {id:'inactive',full_name:'Inactive',role:'team_member',is_active:false},
  ]
  const settings: WorkloadSetting[] = [
    {user_id:'lead',manager_id:'manager',lead_id:null,weekly_capacity:null},
    {user_id:'member',lead_id:'lead',weekly_capacity:null},
    {user_id:'inactive',lead_id:'lead',weekly_capacity:null},
  ]
  assert.deepEqual(managerTeam('manager',members,settings).map((m) => m.id),['lead','member'])
  assert.deepEqual(managerTeam('other-manager',members,settings),[])
  assert.deepEqual(managerTeam('manager',members.map((m) => m.id==='lead' ? {...m,is_active:false} : m),settings),[])
})
