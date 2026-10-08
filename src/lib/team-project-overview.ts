import type { ExecutionMember, ExecutionProject } from './execution'

export type OverviewRoom = {room_id:string;room_name:string|null;contract_id:string|null;contract_status:string|null}
export type OverviewAssignment = {target_id:string;assigned_to:string;lead_id:string|null}
export type TeamProjectRow = {key:string;contractId:string|null;title:string;client:string;status:string;leadIds:string[];workerIds:string[];roomIds:string[];hours:number|null;pending:boolean}

/** One row per contract, including every assigned chat worker. Unknown contract
 * links stay visibly separate and are never counted as confirmed projects. */
export function teamProjectRows(projects:ExecutionProject[], members:ExecutionMember[], rooms:OverviewRoom[], assignments:OverviewAssignment[]):TeamProjectRow[] {
  const people=new Map(members.map(m=>[m.id,m]))
  const routed=new Map(assignments.map(a=>[a.target_id,a]))
  const rows=new Map<string,TeamProjectRow>(projects.map(p=>[p.id,{
    key:p.id,contractId:p.id,title:p.title||'Project',client:p.client||'',status:p.status,
    leadIds:p.leadId?[p.leadId]:[],workerIds:[],roomIds:[],
    hours:p.confirmed&&p.syncedAt&&p.hours!=null?Number(p.hours):null,pending:!p.confirmed||!p.syncedAt,
  }]))
  const addPerson=(row:TeamProjectRow,id:string|null)=>{
    const person=id?people.get(id):null
    if(!person)return
    if(person.role==='team_member'){
      if(!row.workerIds.includes(person.id))row.workerIds.push(person.id)
      if(person.leadId&&!row.leadIds.includes(person.leadId))row.leadIds.push(person.leadId)
    }else if(person.role==='team_lead'&&!row.leadIds.includes(person.id))row.leadIds.push(person.id)
  }
  for(const p of projects)addPerson(rows.get(p.id)!,p.workerId)
  for(const room of rooms){
    const assignment=routed.get(room.room_id)
    let row=room.contract_id?rows.get(room.contract_id):undefined
    if(!row){
      if(!assignment||!['ACTIVE','PAUSED'].includes(room.contract_status||''))continue
      row={key:`chat:${room.room_id}`,contractId:null,title:'Contract link pending',client:room.room_name||'Client chat',
        status:room.contract_status!,leadIds:[],workerIds:[],roomIds:[],hours:null,pending:true}
      rows.set(row.key,row)
    }
    row.roomIds.push(room.room_id)
    if(!row.client)row.client=room.room_name||''
    if(assignment){
      addPerson(row,assignment.assigned_to)
      if(assignment.lead_id&&!row.leadIds.includes(assignment.lead_id))row.leadIds.push(assignment.lead_id)
    }
  }
  return [...rows.values()].sort((a,b)=>(a.client||a.title).localeCompare(b.client||b.title))
}

export function filterTeamProjects(rows:TeamProjectRow[], filters:{lead:string;member:string;status:string;query:string}) {
  const q=filters.query.trim().toLowerCase()
  return rows.filter(r=>(!filters.lead||r.leadIds.includes(filters.lead))&&(!filters.member||r.workerIds.includes(filters.member))
    &&(!filters.status||r.status===filters.status)&&(!q||`${r.client} ${r.title}`.toLowerCase().includes(q)))
}
