import type { AppRole } from '@/lib/database.types'

/** A team member's explicit chat sending grant takes precedence over drafting. */
export function requiresReplyApproval(role: AppRole, hasSendingGrant = false): boolean {
  return role === 'team_member' && !hasSendingGrant
}

export function canUseRoomSendingGrant(role: AppRole, roleCanSend: boolean, hasSendingGrant: boolean): boolean {
  return hasSendingGrant && (roleCanSend || role === 'team_member')
}

/** Roles that may review a team member's reply when they can send in the chat. */
export function canApproveTeamMemberReply(role: AppRole): boolean {
  return role === 'team_lead' || role === 'manager' || role === 'owner'
}

/**
 * Owners and managers may act in every room they can see. A team lead may act
 * in a room routed to them. Other roles still need an explicit sending grant.
 */
export function canReplyWithoutProfileGrant(role: AppRole, assignedToUser: boolean): boolean {
  return role === 'owner' || role === 'manager' || (role === 'team_lead' && assignedToUser)
}
