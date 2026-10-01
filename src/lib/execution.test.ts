import assert from 'node:assert/strict'
import test from 'node:test'
import { leadProjects, memberExecution, projectExecution } from './execution.ts'
import type { ExecutionMember, ExecutionProject } from './execution.ts'
const member: ExecutionMember={id:'worker',name:'Member',role:'team_member',leadId:'lead',managerId:null,capacity:50,unresolved:0}
const project: ExecutionProject={id:'p',title:'Work',client:'Client',status:'ACTIVE',billingLimit:50,contractType:'HOURLY',workerId:'worker',leadId:'lead',version:1,hours:10,instructions:'Do the work',confirmed:true,confirmedAt:'2026-10-01',syncedAt:'2026-10-01'}
test('only TL confirmed work consumes capacity, not the billing limit',()=>{
  const s=memberExecution(member,[project]); assert.equal(s.hours,10); assert.equal(s.available,40)
})
test('pending and stale projects cannot make a member appear available',()=>{
  assert.equal(memberExecution(member,[{...project,confirmed:false}]).available,null)
  assert.equal(memberExecution(member,[{...project,syncedAt:null}]).available,null)
  assert.equal(memberExecution({...member,unresolved:1},[]).available,null)
})
test('paused projects do not consume work hours or require active planning',()=>{
  const s=memberExecution(member,[{...project,status:'PAUSED',confirmed:false}]); assert.equal(s.hours,0); assert.equal(s.pending,0); assert.equal(s.available,50)
})
test('member capacity cannot exceed fifty and team lead counts all team projects once',()=>{
  assert.equal(memberExecution({...member,capacity:120},[]).capacity,50)
  assert.equal(leadProjects('lead',[member],[project]).length,1)
  assert.equal(leadProjects('other',[member],[project]).length,0)
})

test('team hours sum confirmed work once across members, not billing limits or unrelated projects',()=>{
  const second = {...member,id:'second'}
  const projects = [project,{...project,id:'p2',workerId:'second',hours:12.5},
    {...project,id:'outside',workerId:'outside',leadId:'other',hours:40},
    {...project,id:'paused',status:'PAUSED',hours:30}]
  const summary = projectExecution(leadProjects('lead',[member,second],projects))
  assert.equal(summary.hours,22.5)
  assert.equal(summary.active.length,2)
  assert.equal(summary.paused.length,1)
  assert.equal(summary.pending,0)
})

test('team summary excludes unconfirmed, stale and missing plans while reporting pending work',()=>{
  const summary = projectExecution([project,{...project,id:'pending',confirmed:false},
    {...project,id:'stale',syncedAt:null},{...project,id:'missing',hours:null},
    {...project,id:'resumed',version:2,confirmed:false}])
  assert.equal(summary.hours,10)
  assert.equal(summary.pending,4)
  assert.equal(projectExecution([{...project,confirmed:false}]).pending,1)
  assert.deepEqual(projectExecution([]),{active:[],paused:[],hours:0,pending:0})
})

test('team totals are not capped to an individual capacity and fractional hours are readable',()=>{
  assert.equal(projectExecution([project,{...project,id:'p2',hours:45}]).hours,55)
  assert.equal(projectExecution([{...project,hours:0.1},{...project,id:'p2',hours:0.2}]).hours,0.3)
})
