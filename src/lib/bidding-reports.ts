import {z} from 'zod'

export const REPORT_GROUPS={manager:'Manager',bidder:'Primary bidder',handler:'Handled by',profile:'Profile',day:'Day'} as const
export function indiaDate(now=new Date()) {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
}
const optionalId=z.union([z.literal(''),z.uuid()]).optional().transform(v=>v||null)
export const reportFiltersSchema=z.object({
  from:z.iso.date(),to:z.iso.date(),group:z.enum(['manager','bidder','handler','profile','day']).default('manager'),
  profile:optionalId,manager:optionalId,person:optionalId,
}).refine(v=>v.from<=v.to && (Date.parse(v.to)-Date.parse(v.from))/86400000<=365,{message:'Choose a date range of up to 366 days.'})
export type ReportCounts={total:number;bids:number;invitations:number;direct_messages:number;drafts:number;replied:number;offers:number;wins:number}
export type BiddingReport={sourceOutcomes:{source:import('./bidding-tracker').BidSource;activities:number;offers:number;wins:number}[];items:(import('./bidding-tracker').BiddingRecord&{activity_date:string})[];totals:ReportCounts & {logged_date_fallback:number};rows:(ReportCounts & {key:string|null})[];truncated:boolean}
