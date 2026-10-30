import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  ALL_ROLES,
  can,
  capabilitiesFor,
  canReceiveProfileGrant,
  inboxScope,
  ROLE_LABELS,
  type Capability,
} from './permissions.ts'
import type { AppRole } from './database.types.ts'

const as = (role: AppRole) => ({ role })

test('whole-profile access is only available to owners and managers', () => {
  for (const role of ALL_ROLES) {
    assert.equal(canReceiveProfileGrant(role), role === 'owner' || role === 'manager')
  }
  assert.equal(canReceiveProfileGrant('unknown'), false)
})

test('team lead sees ONLY conversations assigned to them', () => {
  assert.equal(inboxScope(as('team_lead')), 'assigned')
  assert.equal(can(as('team_lead'), 'inbox:read_all'), false)
  // No visibility of unclaimed conversations — this is the deliberate boundary.
  assert.equal(can(as('team_lead'), 'inbox:read_unassigned'), false)
  assert.equal(can(as('team_lead'), 'inbox:send'), true)
})

test('inbox scope differs per role', () => {
  assert.equal(inboxScope(as('owner')), 'all')
  assert.equal(inboxScope(as('manager')), 'all')
  assert.equal(inboxScope(as('bidder')), 'assigned_or_unassigned')
  assert.equal(inboxScope(as('team_lead')), 'assigned')
  assert.equal(inboxScope(as('team_member')), 'assigned')
})

test('team members are thread-only drafters and can never send directly', () => {
  assert.equal(inboxScope(as('team_member')), 'assigned')
  assert.equal(can(as('team_member'), 'inbox:draft'), true)
  assert.equal(can(as('team_member'), 'inbox:send'), false)
  assert.equal(can(as('team_member'), 'inbox:read_all'), false)
  assert.equal(can(as('team_member'), 'inbox:read_unassigned'), false)
  assert.equal(can(as('team_member'), 'inbox:assign_team'), false)
})

test('team leads can route visible threads without receiving full assignment powers', () => {
  assert.equal(can(as('team_lead'), 'inbox:assign_team'), true)
  assert.equal(can(as('team_lead'), 'inbox:assign'), false)
})

test('team lead has NO administrative or delivery access', () => {
  // The whole point of the role: inbox only.
  for (const denied of [
    'inbox:assign',
    'team:manage',
    'roles:manage',
    'ops:read',
  ] as Capability[]) {
    assert.equal(can(as('team_lead'), denied), false, `team_lead must not have ${denied}`)
  }
})

test('team lead is not simply a rung below a bidder', () => {
  // Narrower on the inbox than a bidder (no unclaimed conversations) AND denied
  // the job pipeline. Neither role contains the other, which is precisely why a
  // linear rank ladder could not express this.
  assert.equal(can(as('bidder'), 'inbox:read_unassigned'), true)
  assert.equal(can(as('team_lead'), 'inbox:read_unassigned'), false)
})

test('only the owner can change roles', () => {
  assert.equal(can(as('owner'), 'roles:manage'), true)
  for (const role of ['manager', 'team_lead', 'team_member', 'bidder'] as AppRole[]) {
    assert.equal(can(as(role), 'roles:manage'), false, `${role} must not manage roles`)
  }
})

test('a manager has everything except role management', () => {
  const ownerCaps = capabilitiesFor('owner')
  const managerCaps = capabilitiesFor('manager')

  for (const cap of ownerCaps) {
    if (cap === 'roles:manage') continue
    assert.ok(managerCaps.includes(cap), `manager should have ${cap}`)
  }
  assert.equal(managerCaps.includes('roles:manage'), false)
})

test('only owners and managers can view or edit profile performance', () => {
  for (const role of ALL_ROLES) {
    const allowed = role === 'owner' || role === 'manager'
    assert.equal(can(as(role), 'performance:read'), allowed, role)
    assert.equal(can(as(role), 'performance:edit'), allowed, role)
  }
})

test('every role is labelled and offerable', () => {
  for (const role of ALL_ROLES) {
    assert.ok(ROLE_LABELS[role], `${role} needs a label`)
  }
  assert.equal(ALL_ROLES.length, 5)
  assert.ok(ALL_ROLES.includes('team_lead'))
  assert.ok(ALL_ROLES.includes('team_member'))
})

test('an unknown role grants nothing', () => {
  // Defensive: a role added in the database but not here must fail closed.
  assert.equal(can({ role: 'ghost' as AppRole }, 'inbox:send'), false)
  assert.equal(can({ role: 'ghost' as AppRole }, 'roles:manage'), false)
})


test('bidding connection scope enables replies without global management privileges',()=>{
 const user={role:'bidding_only' as const,biddingChatAccess:true}
 assert.equal(can(user,'inbox:send'),true)
 assert.equal(can(user,'inbox:draft'),true)
 for(const cap of ['team:manage','roles:manage','inbox:read_all','inbox:read_unassigned','inbox:assign','ops:read'] as Capability[]) assert.equal(can(user,cap),false)
 assert.equal(can({role:'bidding_only'},'inbox:send'),false)
 assert.equal(inboxScope(user),'connected')
})
