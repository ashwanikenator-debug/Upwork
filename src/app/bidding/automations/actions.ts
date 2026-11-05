'use server'
import {revalidatePath} from 'next/cache'
import {z} from 'zod'
import {requireUser} from '@/lib/auth'
import {createClient} from '@/lib/supabase/server'

export async function saveBiddingAutomation(input:unknown){
 const user=await requireUser({allowBidding:true})
 if(user.role!=='owner')return{error:'Only a portal owner can change automatic tasks.'}
 const parsed=z.object({key:z.enum(['rankings','profile_content','first_rankings','competitor_content','report_facts']),enabled:z.boolean(),cadence:z.enum(['daily','2_days','3_days','weekly','15_days','monthly','event']),time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),revision:z.number().int().positive()}).safeParse(input)
 if(!parsed.success)return{error:'Check the frequency and India time before saving.'}
 const value=parsed.data,db=await createClient()
 const result=await db.rpc('save_bidding_automation',{p_key:value.key,p_enabled:value.enabled,p_cadence:value.cadence,p_time:value.time,p_expected_revision:value.revision})
 if(result.error)return{error:result.error.code==='40001'?'Settings changed in another window. Refresh before saving.':'Could not save this task. Refresh and try again.'}
 revalidatePath('/bidding/automations');revalidatePath('/bidding/rankings','layout')
 return{ok:true}
}
