import type { AppRole, AppUser } from '@/lib/database.types'

/**
 * Capability-based permissions.
 *
 * This replaced a linear rank ladder (bidder < manager < owner) because the
 * team_lead role does not fit one. A team lead sees a NARROWER slice of the
 * inbox than a bidder (strictly what is assigned to them, with no visibility of
 * unclaimed conversations) while also being denied jobs, milestones, the roster
 * and ops. It is not "one rung down" from anything — it is a different shape.
 * A single ordering cannot express that, and forcing it into one produces
 * exactly the kind of accidental privilege that is hard to notice.
 *
 * The database enforces the same split independently — see inbox_scope() and
 * can_use_delivery_data() in migrations 0007 and 0008. Hiding a nav link is
 * presentation, not access control.
 */

export type Capability =
  | 'execution:read'
  /** See every conversation in the agency. */
  | 'inbox:read_all'
  /** See conversations nobody has claimed yet, as well as your own. */
  | 'inbox:read_unassigned'
  /** Reply to clients from the portal. */
  | 'inbox:send'
  /** Prepare a reply that must be approved before it is sent. */
  | 'inbox:draft'
  /** Route a conversation to a teammate. */
  | 'inbox:assign'
  /** Route visible conversations to team members, without broader board access. */
  | 'inbox:assign_team'
  /** Roster: add members, deactivate them. */
  | 'team:manage'
  /** Change someone's role. Owner only. */
  | 'roles:manage'
  /** Limits, spend, safety posture, audit trail. */
  | 'ops:read'
  /** Profile reputation, feedback, workload and historical comparisons. */
  | 'performance:read'
  /** Record reputation values the Upwork API does not expose. */
  | 'performance:edit'

const ROLE_CAPABILITIES: Record<AppRole, readonly Capability[]> = {
  bidding_only: [],
  owner: [
    'execution:read',
    'inbox:read_all',
    'inbox:read_unassigned',
    'inbox:send',
    'inbox:draft',
    'inbox:assign',
    'team:manage',
    'roles:manage',
    'ops:read',
    'performance:read',
    'performance:edit',
  ],

  // Everything an owner can do except changing roles.
  manager: [
    'execution:read',
    'inbox:read_all',
    'inbox:read_unassigned',
    'inbox:send',
    'inbox:draft',
    'inbox:assign',
    'team:manage',
    'ops:read',
    'performance:read',
    'performance:edit',
  ],

  // Scoped conversations plus their team's execution plans. Note
  // they hold NEITHER read capability: an unassigned conversation is invisible
  // to them until someone with a wider scope routes it.
  team_lead: ['inbox:send', 'inbox:draft', 'inbox:assign_team', 'execution:read'],

  // Thread-scoped by design. A team member can read only the conversations
  // routed to them. Replies require approval unless management explicitly gives
  // this member direct sending access to that individual chat.
  team_member: ['inbox:draft', 'execution:read'],

  // Their own conversations plus anything unclaimed, so nothing sits unseen.
  bidder: ['inbox:read_unassigned', 'inbox:send', 'inbox:draft'],
}

export function can(user: Pick<AppUser, 'role' | 'biddingChatAccess'>, capability: Capability): boolean {
  if(user.role==='bidding_only' && user.biddingChatAccess && (capability==='inbox:send' || capability==='inbox:draft')) return true
  return ROLE_CAPABILITIES[user.role]?.includes(capability) ?? false
}

export function capabilitiesFor(role: AppRole): readonly Capability[] {
  return ROLE_CAPABILITIES[role] ?? []
}

/** Whole-profile grants are reserved for management; everyone else is chat-scoped. */
export function canReceiveProfileGrant(role: string): boolean {
  return role === 'owner' || role === 'manager'
}

export type InboxScope = 'all' | 'assigned_or_unassigned' | 'assigned' | 'none' | 'connected'

/**
 * How much of the inbox a role may see. Mirrors public.inbox_scope() in SQL —
 * the database is the real boundary; this is for rendering honest copy.
 */
export function inboxScope(user: Pick<AppUser, 'role' | 'biddingChatAccess'>): InboxScope {
  if(user.role==='bidding_only' && user.biddingChatAccess) return 'connected'
  if (can(user, 'inbox:read_all')) return 'all'
  if (can(user, 'inbox:read_unassigned')) return 'assigned_or_unassigned'
  if (user.role !== 'bidding_only' && ROLE_CAPABILITIES[user.role]) return 'assigned'
  return 'none'
}

export const INBOX_SCOPE_COPY: Record<InboxScope, string> = {
  connected: 'You can see conversations belonging to the profiles you connected for your bidding team.',
  all: 'You can see every conversation in the agency.',
  assigned_or_unassigned:
    'You can see conversations assigned to you, plus any that nobody has claimed yet.',
  assigned:
    'You can see conversations assigned to you. New or unassigned conversations stay hidden until someone routes one to you.',
  none: 'You cannot see any conversations.',
}

export const ROLE_LABELS: Record<AppRole, string> = {
  bidding_only: 'Bidding workspace',
  owner: 'Owner',
  manager: 'Manager',
  team_lead: 'Team lead',
  team_member: 'Team member',
  bidder: 'Bidder',
}

export const ROLE_DESCRIPTIONS: Record<AppRole, string> = {
  bidding_only: 'Bidding team access only. Client-management access is not included.',
  owner: 'Full access, and the only role that can change roles.',
  manager: 'All conversations and the roster. Cannot change roles.',
  team_lead: 'Assigned conversations, replies, approvals, and execution plans for their reporting team.',
  team_member:
    'Only individually assigned client threads. Drafts require approval unless direct sending access was explicitly granted for that chat.',
  bidder: 'Their conversations plus any that nobody has claimed yet.',
}

/** Every role, in the order they should be offered in a picker. */
export const ALL_ROLES: readonly AppRole[] = [
  'owner',
  'manager',
  'team_lead',
  'team_member',
  'bidder',
]
