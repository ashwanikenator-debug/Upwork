'use server'

import {revalidatePath} from 'next/cache'
import {z} from 'zod'
import {requireUser,requireCapability} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'
import {biddingRecordSchema} from '@/lib/bidding-tracker'

export async function assignBiddingProfile(input:unknown) {
  await requireCapability('roles:manage')
  const parsed=z.object({profileId:z.uuid(),bidderId:z.uuid(),handlerIds:z.array(z.uuid()).max(50)}).safeParse(input)
  if(!parsed.success)return {error:'Choose a connected profile and an active primary bidder.'}
  const db=await createClient()
  const {error}=await db.rpc('assign_bidding_profile',{p_profile:parsed.data.profileId,p_bidder:parsed.data.bidderId,p_handlers:parsed.data.handlerIds})
  if(error)return {error:'Assignment could not be saved. Check that the profile and selected bidding people are active, then retry.'}
  revalidatePath('/bidding/tracker')
  revalidatePath('/bidding/reports')
  return {ok:true}
}

export async function saveBiddingRecord(input:unknown) {
  await requireUser({allowBidding:true})
  const parsed=z.object({id:z.uuid(),expectedUpdatedAt:z.iso.datetime({offset:true}).nullable(),record:biddingRecordSchema}).safeParse(input)
  if(!parsed.success)return {error:parsed.error.issues[0]?.message ?? 'Check the record details.'}
  const db=await createClient()
  const {data,error}=await db.rpc('save_bidding_record',{p_id:parsed.data.id,p_data:parsed.data.record,p_expected_updated_at:parsed.data.expectedUpdatedAt})
  if(error)return {error:error.code==='23505'
    ? 'This profile already has a record for that link. Open the existing record instead.'
    : error.message.includes('Someone updated') ? 'Someone updated this record. Close the form and reopen the latest version.'
    : 'Could not save. Check the profile assignment and handler. Refresh to check whether the record was saved before retrying.'}
  revalidatePath('/bidding/tracker')
  revalidatePath('/bidding/reports')
  return {ok:true,id:data}
}

export async function saveBiddingProfileUsername(input:unknown) {
  await requireCapability('roles:manage')
  const parsed=z.object({profileId:z.uuid(),username:z.string().trim().max(100).refine(v=>!/[\u0000-\u001f\u007f]/.test(v))}).safeParse(input)
  if(!parsed.success)return {error:'Enter a username or profile ID of up to 100 characters.'}
  const db=await createClient()
  const {error}=await db.rpc('set_bidding_profile_username',{p_profile:parsed.data.profileId,p_username:parsed.data.username})
  if(error)return {error:'Could not save the username / profile ID. Please try again.'}
  revalidatePath('/bidding/tracker')
  revalidatePath('/bidding/reports')
  return {ok:true}
}
