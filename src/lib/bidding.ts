export type BiddingRole = 'manager' | 'team_lead' | 'bidder'
export type BiddingMember = { user_id: string; bidding_role: BiddingRole; parent_id: string | null; updated_by: string | null; updated_at: string }
export type BiddingPerson = BiddingMember & { name: string; active: boolean }
export const BIDDING_ROLES: Record<BiddingRole, string> = { manager: 'Manager', team_lead: 'Team lead', bidder: 'Bidder' }

export function biddingTeam(people: BiddingPerson[], managerId: string, leadId: string) {
  const managers = people.filter(p => p.bidding_role === 'manager')
  const leads = people.filter(p => p.bidding_role === 'team_lead' && (!managerId || p.parent_id === managerId))
  const validLead = leads.some(p => p.user_id === leadId) ? leadId : ''
  const leadIds = new Set(leads.filter(p => !validLead || p.user_id === validLead).map(p => p.user_id))
  const directManagers=new Set(managers.filter(p=>!managerId || p.user_id===managerId).map(p=>p.user_id))
  return { managers, leads, bidders: people.filter(p => p.bidding_role === 'bidder' && (leadIds.has(p.parent_id ?? '') || (!validLead && directManagers.has(p.parent_id ?? '')))) }
}
