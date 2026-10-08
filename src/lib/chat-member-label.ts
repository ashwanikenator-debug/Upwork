export type ChatMember = {id:string; full_name:string|null; email:string; role:string}
export type ReportingLead = {user_id:string; lead_id:string|null}

/** Display-only context: selected values stay user IDs and access rules are unchanged. */
export function chatMemberOptionLabel(member: ChatMember, members: ChatMember[], reporting: ReportingLead[] | null): string {
  const name=member.full_name || member.email
  if (member.role !== 'team_member') {
    const role=({owner:'Owner',manager:'Manager',team_lead:'Team lead',bidder:'Bidder'} as Record<string,string>)[member.role] ?? member.role
    return `${name} · ${role}`
  }
  if (reporting === null) return `${name} · TL unavailable`
  const leadId=reporting.find(r=>r.user_id===member.id)?.lead_id
  if (!leadId) return `${name} · TL not assigned`
  const lead=members.find(m=>m.id===leadId && m.role==='team_lead')
  return `${name} · ${lead ? `TL: ${lead.full_name || lead.email}` : 'TL unavailable'}`
}
