import { z } from 'zod'
import { normalizeWhatsAppPhone, whatsAppHref } from './phone.ts'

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
