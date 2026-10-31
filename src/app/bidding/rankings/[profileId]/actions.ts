'use server'
import {revalidatePath} from 'next/cache'
import {z} from 'zod'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {loadProfile} from '@/lib/upwork/profiles'
import {callTool} from '@/lib/upwork/mcp-client'
import {parseProfileContent} from '@/lib/profile-content-audit'

export async function refreshProfileContent(profileId:string){
 const user=await requireUser({allowBidding:true})
 if(user.role!=='owner'||!z.uuid().safeParse(profileId).success)return{error:'Owner access and a valid profile are required.'}
 const db=await createClient(),claim=await db.rpc('claim_bidding_profile_content',{p_profile:profileId})
 if(claim.error)return{error:'Could not start this update. Confirm the profile is connected and try again.'}
 if(!claim.data)return{note:'Using saved content. Updates are limited to once per 24 hours; failed attempts can be retried after five minutes.'}
 try{
  const acting=await loadProfile(profileId,user.id)
  const payload=await callTool(acting,'get_profile','get',{}, {priority:'background',signal:AbortSignal.timeout(45_000)})
  const content=parseProfileContent(payload),admin=createAdminClient()
  const {error}=await admin.from('bidding_profile_content').update({...content,fetched_at:new Date().toISOString()}).eq('profile_id',profileId)
  if(error)return{error:'Profile content was received but could not be saved. Try again after five minutes.'}
  revalidatePath(`/bidding/rankings/${profileId}`);return{note:'Profile content saved. Portfolio is not supplied by this Upwork response.'}
 }catch{return{error:'Could not retrieve profile content. Your saved content is retained. Try again after five minutes.'}}
}
export async function savePortfolioText(profileId:string,text:string){
 const user=await requireUser({allowBidding:true})
 if(user.role!=='owner'||!z.uuid().safeParse(profileId).success||typeof text!=='string'||text.length>30000)return{error:'Owner access is required. Portfolio text must be under 30,000 characters.'}
 const db=await createClient(),options=await db.rpc('bidding_tracker_options',{})
 if(options.error||!options.data?.profiles.some(p=>p.id===profileId))return{error:'Profile could not be verified.'}
 const {error}=await createAdminClient().from('bidding_profile_content').upsert({profile_id:profileId,portfolio_text:text.trim()||null,portfolio_updated_at:new Date().toISOString()},{onConflict:'profile_id'})
 if(error)return{error:'Could not save portfolio text. Try again.'}
 revalidatePath(`/bidding/rankings/${profileId}`);return{note:'Portfolio review text saved in CRM. Your Upwork profile has not been edited.'}
}
