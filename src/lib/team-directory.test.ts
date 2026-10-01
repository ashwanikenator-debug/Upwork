import assert from 'node:assert/strict'
import test from 'node:test'
import { filterTeam, needsReporting, type DirectoryMember } from './team-directory.ts'
const base:DirectoryMember={id:'member',email:'member@example.com',full_name:'Test Person',role:'team_member',is_active:true,phone:'+919876543210',reportingId:'lead',assignedCount:0,profiles:[]}
const people:DirectoryMember[]=[base,{...base,id:'lead',full_name:'Team Lead',role:'team_lead',reportingId:'manager'}, {...base,id:'manager',full_name:'Manager',role:'manager',reportingId:null}, {...base,id:'inactive',is_active:false}, {...base,id:'missing',full_name:'Needs Setup',reportingId:null}]
const filters={query:'',role:'',status:'active',reporting:''}
test('directory searches names emails and formatted phone numbers',()=>{
  assert.equal(filterTeam(people,{...filters,query:'test person'}).length,1)
  assert.equal(filterTeam(people,{...filters,query:'98765 43210'}).length,4)
  assert.equal(filterTeam(people,{...filters,query:'not-here'}).length,0)
  assert.equal(filterTeam(people,{...filters,query:'MEMBER@EXAMPLE.COM',role:'manager'}).length,1)
})
test('role status and reporting filters compose without changing source data',()=>{
  assert.deepEqual(filterTeam(people,{...filters,reporting:'manager'}).map((m)=>m.id),['lead','member'])
  assert.deepEqual(filterTeam(people,{...filters,reporting:'lead'}).map((m)=>m.id),['member'])
  assert.equal(filterTeam(people,{...filters,status:'all'}).length,5)
  assert.deepEqual(filterTeam(people,{...filters,status:'inactive'}).map((m)=>m.id),['inactive'])
  assert.equal(people[0].id,'member')
})
test('missing reporting finds only active people with absent or ineligible parents',()=>{
  assert.deepEqual(filterTeam(people,{...filters,reporting:'missing'}).map((m)=>m.id),['missing'])
  assert.equal(needsReporting({...base,reportingId:'manager'},people),true)
  assert.equal(needsReporting(base,people.map((m)=>m.id==='lead'?{...m,is_active:false}:m)),true)
  assert.equal(needsReporting({...base,is_active:false,reportingId:null},people),false)
})
