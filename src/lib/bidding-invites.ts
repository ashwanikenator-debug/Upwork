import { z } from 'zod'
import { normalizeWhatsAppPhone, whatsAppHref } from './phone.ts'
import type { AccountEmailStatus } from './account-email.ts'

export const MAX_BIDDING_INVITES = 20
export type BiddingInviteInput = {fullName:string;email:string;phone:string;role:string;parentId:string|null}
export type BiddingInviteResult = {ok?:boolean;error?:string;email?:string;password?:string;emailStatus?:AccountEmailStatus;existing?:boolean;whatsappUrl?:string}
export type BiddingInviteRow = {id:string;fullName:string;email:string;phone:string;result?:BiddingInviteResult;uncertain?:boolean}
export const pendingBiddingRows = (rows:BiddingInviteRow[]) => rows.filter(r=>!r.result?.ok && !r.uncertain)

export function validateBiddingRows(rows:BiddingInviteRow[],role:string,parentId:string|null):Record<string,string> {
  const errors:Record<string,string>={}
  if(!rows.length)return {batch:'Add at least one person.'}
  if(rows.length>MAX_BIDDING_INVITES)return {batch:`Add up to ${MAX_BIDDING_INVITES} people per batch.`}
  const seen=new Map<string,string>()
  for(const row of rows){
    const email=row.email.trim().toLowerCase()
    if(seen.has(email)){errors[row.id]='This email appears more than once.';errors[seen.get(email)!]=errors[row.id]}
    seen.set(email,row.id)
    if(row.result?.ok || row.uncertain)continue
    const parsed=biddingInviteSchema.safeParse({...row,role,parentId})
    if(!parsed.success)errors[row.id]=parsed.error.issues[0]?.message ?? 'Check this person’s details.'
  }
  return errors
}

/** Follow the Team form's per-person delivery pattern; never rerun completed rows. */
export async function runBiddingInvites(rows:BiddingInviteRow[],role:string,parentId:string|null,
  create:(input:BiddingInviteInput)=>Promise<BiddingInviteResult>,
  onResult:(id:string,result:BiddingInviteResult,uncertain?:boolean)=>void,
  onStart:(id:string)=>void) {
  if(rows.some(r=>r.uncertain) || Object.keys(validateBiddingRows(rows,role,parentId)).length)return
  for(const row of pendingBiddingRows(rows)){
    onStart(row.id)
    try {
      const result=await create({fullName:row.fullName,email:row.email,phone:row.phone,role,parentId})
      if(!result.ok && !result.error)throw new Error('Unconfirmed response')
      onResult(row.id,result)
    }catch{
      onResult(row.id,{error:'Response interrupted. This account may already exist. Check the bidding team before adding this email again. Remaining rows have not been processed.'},true)
      break
    }
  }
}

export const biddingInviteSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter a name').max(120),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email')),
  role: z.enum(['manager','team_lead','bidder']),
  parentId: z.uuid().nullable(),
  phone: z.string().max(80).transform((value,ctx)=>{
    try { return normalizeWhatsAppPhone(value) }
    catch { ctx.addIssue({code:'custom',message:'Enter a valid WhatsApp number with country code.'}); return z.NEVER }
  }),
}).refine(v=>v.role==='manager' ? v.parentId===null : Boolean(v.parentId),{message:'Choose the reporting manager or team lead.'})

/** No passwords in URLs, browser history or WhatsApp notifications. */
export function biddingWelcomeLink(phone:string,name:string,email:string,loginUrl:string,newAccount:boolean) {
  const message=`Hello ${name}, your Softtrix CRM bidding access is ready. ${newAccount ? 'Your account has been created. Please check your welcome email for login details.' : 'Use your existing login details.'} Login: ${loginUrl}\nAccount: ${email}`
  return `${whatsAppHref(phone)}?text=${encodeURIComponent(message)}`
}
