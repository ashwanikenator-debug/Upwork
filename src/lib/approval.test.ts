import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AppRole } from './database.types.ts'
import {
  canApproveTeamMemberReply,
  canReplyWithoutProfileGrant,
  requiresReplyApproval,
} from './approval.ts'

const roles: AppRole[] = ['owner', 'manager', 'team_lead', 'team_member', 'bidder']

test('only a team member requires approval before a reply is sent', () => {
  for (const role of roles) {
    assert.equal(requiresReplyApproval(role), role === 'team_member', role)
  }
})

test('a lead, manager, or owner can approve a team member reply', () => {
  for (const role of roles) {
    assert.equal(
      canApproveTeamMemberReply(role),
      role === 'team_lead' || role === 'manager' || role === 'owner',
      role,
    )
  }
})

test('owners and managers can reply in visible rooms; leads can reply when assigned', () => {
  assert.equal(canReplyWithoutProfileGrant('owner', false), true)
  assert.equal(canReplyWithoutProfileGrant('manager', false), true)
  assert.equal(canReplyWithoutProfileGrant('team_lead', true), true)
  assert.equal(canReplyWithoutProfileGrant('team_lead', false), false)
  assert.equal(canReplyWithoutProfileGrant('team_member', true), false)
  assert.equal(canReplyWithoutProfileGrant('bidder', true), false)
})
