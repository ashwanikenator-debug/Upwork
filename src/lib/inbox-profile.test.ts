import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { selectRoomProfile } from './inbox-profile.ts'

test('a shared conversation matches either linked profile, but not an unrelated profile', () => {
  const profiles = [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }]
  assert.equal(selectRoomProfile(profiles, 'one')?.label, 'One')
  assert.equal(selectRoomProfile(profiles, 'two')?.label, 'Two')
  assert.equal(selectRoomProfile(profiles, 'other'), null)
  assert.equal(selectRoomProfile(profiles, null)?.label, 'One')
  assert.equal(selectRoomProfile([], null), null)
})
