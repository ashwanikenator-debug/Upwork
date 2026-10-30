import test from 'node:test'
import assert from 'node:assert/strict'
import {connectionAttemptMatches} from './profile-connect-scope.ts'
test('OAuth completion must match the account and workspace that started it',()=>{
  const attempt={startedBy:'manager1',workspace:'bidding' as const}
  assert.equal(connectionAttemptMatches(attempt,'manager1','bidding'),true)
  assert.equal(connectionAttemptMatches(attempt,'manager2','bidding'),false)
  assert.equal(connectionAttemptMatches(attempt,'manager1','clients'),false)
  assert.equal(connectionAttemptMatches({startedBy:'owner'},'owner','clients'),true)
  assert.equal(connectionAttemptMatches({startedBy:'owner'},'owner','bidding'),false)
})
