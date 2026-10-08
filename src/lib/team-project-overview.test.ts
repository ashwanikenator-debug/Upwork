import test from 'node:test'
import assert from 'node:assert/strict'
import { teamProjectRows, filterTeamProjects } from './team-project-overview.ts'
import type { ExecutionMember, ExecutionProject } from './execution.ts'
const members:ExecutionMember[]=[{id:'lead',name:'Lead',role:'team_lead',leadId:null,managerId:'manager',capacity:50,unresolved:0},
  ...['a','b'].map(id=>({id,name:id,role:'team_member' as const,leadId:'lead',managerId:null,capacity:50,unresolved:0}))]
const project:ExecutionProject={id:'p',client:'Client',title:'Work',status:'ACTIVE',leadId:'lead',workerId:'a',hours:65,confirmed:true,syncedAt:'now',version:1,billingLimit:20,contractType:'HOURLY',instructions:'',confirmedAt:'now'}
test('overview groups linked chats once and lists every working member',()=>{
  const rows=teamProjectRows([project],members,['r1','r2'].map(room_id=>({room_id,room_name:'Client',contract_id:'p',contract_status:'ACTIVE'})),
    [{target_id:'r1',assigned_to:'a',lead_id:null},{target_id:'r2',assigned_to:'b',lead_id:null}])
  assert.equal(rows.length,1);assert.deepEqual(rows[0].workerIds,['a','b']);assert.equal(rows[0].hours,65)
  assert.equal(filterTeamProjects(rows,{lead:'lead',member:'b',status:'ACTIVE',query:'client'}).length,1)
  assert.equal(filterTeamProjects(rows,{lead:'other',member:'',status:'',query:''}).length,0)
})
test('unknown contract links are separate, pending, and still filter by team',()=>{
  const rows=teamProjectRows([],members,[{room_id:'r',room_name:'New chat',contract_id:null,contract_status:'ACTIVE'}],[{target_id:'r',assigned_to:'a',lead_id:'lead'}])
  assert.equal(rows[0].contractId,null);assert.equal(rows[0].hours,null)
  assert.equal(filterTeamProjects(rows,{lead:'lead',member:'a',status:'',query:''}).length,1)
})
test('unknown hours stay pending and paused status filtering does not mix active work',()=>{
  const rows=teamProjectRows([{...project,confirmed:false},{...project,id:'paused',status:'PAUSED'}],members,[],[])
  assert.equal(rows.find(r=>r.key==='p')!.hours,null)
  assert.equal(filterTeamProjects(rows,{lead:'',member:'',status:'PAUSED',query:''}).length,1)
})
