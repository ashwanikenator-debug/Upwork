import {createHmac,timingSafeEqual} from 'node:crypto'

export const RECOVERY_TTL_MS=20*60*1000
export const RESET_REQUEST_MESSAGE='If this email belongs to an active account, a reset link will be sent. Check Inbox and Spam. If it does not arrive, contact a portal owner.'
export function recoveryFingerprint(value:string,secret:string){return createHmac('sha256',secret).update(`reset-rate:${value}`).digest('hex')}
export function sealRecoveryToken(tokenHash:string,secret:string,now=Date.now()){
  const body=Buffer.from(JSON.stringify({t:tokenHash,e:now+RECOVERY_TTL_MS})).toString('base64url')
  const signature=createHmac('sha256',secret).update(`password-recovery:${body}`).digest('base64url')
  return `${body}.${signature}`
}
export function openRecoveryToken(value:string,secret:string,now=Date.now()):string|null{
  if(value.length>2048)return null
  const parts=value.split('.')
  if(parts.length!==2 || !parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p)))return null
  const expected=createHmac('sha256',secret).update(`password-recovery:${parts[0]}`).digest()
  const received=Buffer.from(parts[1],'base64url')
  if(received.length!==expected.length || !timingSafeEqual(received,expected))return null
  try{
    const payload=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'))
    if(typeof payload.t!=='string' || !/^[A-Za-z0-9_-]{20,256}$/.test(payload.t) || !Number.isSafeInteger(payload.e) || payload.e<=now || payload.e>now+RECOVERY_TTL_MS)return null
    return payload.t
  }catch{return null}
}
export function validNewPassword(password:string,confirmation:string){
  if(typeof password!=='string' || typeof confirmation!=='string')return 'Enter and confirm your new password.'
  if(password.length<10 || password.length>128)return 'Use a password with 10 to 128 characters.'
  if(password!==confirmation)return 'The passwords do not match.'
  return null
}
