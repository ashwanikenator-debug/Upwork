import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sealRecoveryToken,openRecoveryToken,recoveryFingerprint,RECOVERY_TTL_MS,validNewPassword} from './password-recovery.ts'
const secret='test-only-signing-secret', hash='a'.repeat(56), now=1000000000
test('reset tickets expire after twenty minutes and reject tampering or a different key',()=>{
  const token=sealRecoveryToken(hash,secret,now)
  assert.equal(openRecoveryToken(token,secret,now+1),hash)
  assert.equal(openRecoveryToken(token,secret,now+RECOVERY_TTL_MS),null)
  assert.equal(openRecoveryToken(token,secret,now-1),null)
  assert.equal(openRecoveryToken(token,'wrong-key',now),null)
  assert.equal(openRecoveryToken(`x${token}`,secret,now),null)
  for(const invalid of ['', 'a.b.c','.'.repeat(3000),'abc.invalid'])assert.equal(openRecoveryToken(invalid,secret,now),null)
})
test('reset validation requires a matching sufficiently long password',()=>{
  assert.ok(validNewPassword('short','short'))
  assert.ok(validNewPassword('long-password','different-password'))
  assert.ok(validNewPassword('x'.repeat(129),'x'.repeat(129)))
  assert.equal(validNewPassword('new-test-password','new-test-password'),null)
})
test('reset rate fingerprints contain neither email nor address and are key scoped',()=>{
  const fingerprint=recoveryFingerprint('person@example.com',secret)
  assert.match(fingerprint,/^[a-f0-9]{64}$/)
  assert.notEqual(fingerprint,recoveryFingerprint('person@example.com','different'))
})
