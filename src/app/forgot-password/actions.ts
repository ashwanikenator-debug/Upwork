'use server'

import {headers} from 'next/headers'
import {z} from 'zod'
import {createClient} from '@supabase/supabase-js'
import {createAdminClient} from '@/lib/supabase/admin'
import {clientEnv,serverEnv} from '@/lib/env'
import {accountEmailConfig} from '@/lib/account-email'
import {sendPasswordRecovery} from '@/lib/account-email-server'
import {RESET_REQUEST_MESSAGE,sealRecoveryToken,openRecoveryToken,recoveryFingerprint,validNewPassword} from '@/lib/password-recovery'
import {logActivity} from '@/lib/activity'

async function reserve(subject:string,kind:'request'|'redeem') {
  // Nginx overwrites X-Real-IP with the connecting address.
  const source=(await headers()).get('x-real-ip') ?? 'unknown'
  const secret=serverEnv().TOKEN_ENCRYPTION_KEY
  const {data,error}=await createAdminClient().rpc('reserve_password_recovery',{
    p_subject:recoveryFingerprint(subject,secret),p_source:recoveryFingerprint(source,secret),p_kind:kind})
  return !error && data===true
}

export async function requestPasswordRecovery(value:string){
  const response={message:RESET_REQUEST_MESSAGE}
  const parsed=z.string().trim().toLowerCase().pipe(z.email()).safeParse(value)
  if(!parsed.success)return response
  try{
    if(!await reserve(parsed.data,'request'))return response
    const config=accountEmailConfig(process.env)
    if(!config)return response
    const admin=createAdminClient()
    const {data:account,error}=await admin.from('app_users').select('id,is_active').eq('email',parsed.data).maybeSingle()
    if(error || !account?.is_active)return response
    const {data,error:linkError}=await admin.auth.admin.generateLink({type:'recovery',email:parsed.data})
    if(linkError || !data.properties?.hashed_token)return response
    const ticket=sealRecoveryToken(data.properties.hashed_token,serverEnv().TOKEN_ENCRYPTION_KEY)
    // Fragment stays out of server/proxy access logs and referrer URLs.
    const url=new URL('/reset-password',config.loginUrl);url.hash=`token=${ticket}`
    const status=await sendPasswordRecovery(parsed.data,url.href)
    await logActivity({actorId:null,action:'account.recovery_email',targetType:'user',targetId:account.id,
      payload:{email_status:status},succeeded:status==='accepted'})
  }catch{ /* Uniform response; never log recovery tokens, auth sessions or SMTP secrets. */ }
  return response
}

export async function completePasswordRecovery(input:{ticket:string;password:string;confirmation:string}) {
  const invalid=validNewPassword(input.password,input.confirmation)
  if(invalid)return {error:invalid}
  const expired='This reset link is invalid, expired or already used. Request a new link.'
  try{
    const tokenHash=openRecoveryToken(input.ticket,serverEnv().TOKEN_ENCRYPTION_KEY)
    if(!tokenHash)return {error:expired}
    if(!await reserve(tokenHash,'redeem'))return {error:'Too many attempts. Please wait before requesting a new link.'}
    const auth=createClient(clientEnv.NEXT_PUBLIC_SUPABASE_URL,clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
    // Verification consumes the provider's one-time recovery token only on form submission.
    const {data,error}=await auth.auth.verifyOtp({token_hash:tokenHash,type:'recovery'})
    if(error || !data.user || !data.session)return {error:expired}
    const admin=createAdminClient()
    const {data:account,error:accountError}=await admin.from('app_users').select('is_active').eq('id',data.user.id).maybeSingle()
    if(accountError || !account?.is_active){await admin.auth.admin.signOut(data.session.access_token,'global');return {error:'This account is not available. Contact a portal owner.'}}
    const {error:updateError}=await auth.auth.updateUser({password:input.password})
    // Never leave a recovery session behind, including after an unsuccessful update.
    await admin.auth.admin.signOut(data.session.access_token,'global')
    if(updateError)return {error:'The password could not be changed. Request a fresh link and use a different password.'}
    await logActivity({actorId:data.user.id,action:'account.password_recovered',targetType:'user',targetId:data.user.id})
    return {ok:true}
  }catch{return {error:'The reset could not be confirmed. Try signing in with your new password before requesting another link.'}}
}
