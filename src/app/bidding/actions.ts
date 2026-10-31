'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireCapability } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { randomBytes } from 'node:crypto'
import { biddingInviteSchema, biddingWelcomeLink } from '@/lib/bidding-invites'
import { sendAccountWelcome } from '@/lib/account-email-server'
import { logActivity } from '@/lib/activity'

export async function addBiddingPerson(input: {fullName:string;email:string;role:string;parentId:string|null;phone:string}) {
  const actor=await requireCapability('roles:manage')
  const parsed=biddingInviteSchema.safeParse(input)
  if(!parsed.success)return {error:parsed.error.issues[0]?.message ?? 'Check the account details.'}
  const {fullName,email,role,parentId,phone}=parsed.data
  const admin=createAdminClient(), db=await createClient()
  // Validate the hierarchy before creating a sign-in identity. RPC validates again atomically.
  if(role!=='manager'){
    const {data:parent,error}=await db.from('bidding_members').select('bidding_role').eq('user_id',parentId!).maybeSingle()
    const {data:account,error:accountError}=await admin.from('app_users').select('is_active').eq('id',parentId!).maybeSingle()
    if(error || accountError || !account?.is_active || !(parent?.bidding_role==='manager' || (role==='bidder' && parent?.bidding_role==='team_lead')))return {error:'Choose an active reporting person. Choose a manager, or a team lead when adding bidders.'}
  }
  // Exact normalized identity matching; never enumerate the SEO directory in this form.
  const {data:existing,error:lookupError}=await admin.from('app_users').select('id,is_active').eq('email',email).maybeSingle()
  if(lookupError)return {error:'Could not check this email. Try again later.'}
  if(existing && !existing.is_active)return {error:'This account is inactive. An owner must review it before adding bidding access.'}
  let userId=existing?.id
  let password:string|undefined
  if(!userId){
    password=randomBytes(18).toString('base64url')
    const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:fullName,workspace:'bidding'}})
    if(error || !data.user)return {error:'Could not create this account. It may already exist; refresh before trying again.'}
    userId=data.user.id
  }
  const {error}=await db.rpc('onboard_bidding_member',{p_user_id:userId,p_role:role,p_parent_id:parentId,p_phone:phone})
  revalidatePath('/bidding')
  if(error)return {error:'The account exists, but bidding reporting could not be saved. Check the reporting person and retry with the same email. No welcome message was sent.'}
  const emailStatus=password ? await sendAccountWelcome({fullName,email,password,workspace:'bidding'},true) : undefined
  await logActivity({actorId:actor.id,action:'bidding.account_added',targetType:'user',targetId:userId,
    payload:{welcome_email_status:emailStatus ?? 'existing_account',new_account:Boolean(password)},succeeded:true})
  const loginUrl=new URL('/login',process.env.NEXT_PUBLIC_APP_URL!).href
  return {ok:true,email,password,emailStatus,existing:!password,
    whatsappUrl:phone ? biddingWelcomeLink(phone,fullName,email,loginUrl,Boolean(password)) : undefined}
}

export async function saveBiddingMember(input: { userId: string; role: string; parentId: string | null }) {
  await requireCapability('roles:manage')
  const parsed = z.object({userId:z.uuid(),role:z.enum(['manager','team_lead','bidder']),parentId:z.uuid().nullable()}).safeParse(input)
  if (!parsed.success) return {error:'Choose an account, bidding role and reporting person.'}
  const db = await createClient()
  const {error} = await db.rpc('set_bidding_member',{p_user_id:parsed.data.userId,p_role:parsed.data.role,p_parent_id:parsed.data.parentId})
  if (error) return {error:error.message || 'Could not save bidding reporting.'}
  revalidatePath('/bidding')
  return {ok:true}
}

export async function setBiddingMemberActive(input:{userId:string;active:boolean;expectedActive:boolean}){
  await requireCapability('roles:manage')
  const parsed=z.object({userId:z.uuid(),active:z.boolean(),expectedActive:z.boolean()}).safeParse(input)
  if(!parsed.success)return {error:'Choose a bidding member and valid status.'}
  const db=await createClient()
  const {error}=await db.rpc('set_bidding_member_active',{p_user_id:parsed.data.userId,p_active:parsed.data.active,p_expected_active:parsed.data.expectedActive})
  if(error)return {error:error.message||'Could not update account status. Refresh before trying again.'}
  revalidatePath('/bidding','layout')
  revalidatePath('/team')
  return {ok:true}
}
