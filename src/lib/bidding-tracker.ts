import {z} from 'zod'

export const BID_SOURCES = {bid:'Bid',invitation:'Invitation',direct_enquiry:'Direct message'} as const
export const BID_STAGES = {draft:'Draft',received:'Received',submitted:'Submitted',responded:'Client replied',offer:'Offer received',won:'Won (reported)',lost:'Not won',withdrawn:'Withdrawn'} as const
export type BidSource=keyof typeof BID_SOURCES
export type BidStage=keyof typeof BID_STAGES
export type BiddingProfileAssignment={id:string;profile_id:string;bidder_id:string;handler_ids:string[];starts_at:string;ends_at:string|null;assigned_by:string}
export type BiddingRecord={id:string;assignment_id:string;profile_id:string;primary_bidder_id:string;handler_id:string;manager_at_creation:string|null;lead_at_creation:string|null;source:BidSource;stage:BidStage;title:string;reference_url:string;client_name:string|null;notes:string|null;created_by:string;occurred_on:string|null;created_at:string;updated_at:string}
export type TrackerOptions={profiles:{id:string;label:string;connected:boolean;profileUrl?:string|null;username?:string|null;}[];people:{id:string;name:string;active:boolean;role:string;parentId:string|null}[]}

export function normaliseUpworkReference(raw:string) {
  const url=new URL(raw.trim())
  if(url.protocol!=='https:' || !['upwork.com','www.upwork.com'].includes(url.hostname) || url.username || url.password || url.port)
    throw new Error('Use an HTTPS Upwork job, proposal or conversation link.')
  if(url.pathname==='/')throw new Error('Use the specific job, proposal or conversation link.')
  url.hostname='www.upwork.com'
  url.hash=''
  url.pathname=url.pathname.replace(/\/+$/,'')
  for(const key of [...url.searchParams.keys()])if(key.startsWith('utm_'))url.searchParams.delete(key)
  url.searchParams.sort()
  return url.href
}

export const biddingRecordSchema=z.object({
  profileId:z.uuid(),handlerId:z.uuid(),occurredOn:z.iso.date().optional(),
  source:z.enum(['bid','invitation','direct_enquiry']),
  stage:z.enum(['draft','received','submitted','responded','offer','won','lost','withdrawn']),
  title:z.string().trim().min(1,'Enter a job or enquiry title.').max(240),
  referenceUrl:z.string().trim().max(1500).transform((value,ctx)=>{
    try{return normaliseUpworkReference(value)}catch{ctx.addIssue({code:'custom',message:'Use a specific HTTPS Upwork job, proposal or conversation link.'});return z.NEVER}
  }),
  clientName:z.string().trim().max(160),notes:z.string().trim().max(5000),
}).refine(v=>v.source!=='bid' || v.stage!=='received',{message:'Received applies to invitations and direct enquiries.',path:['stage']})

export function eligibleRecordHandlers(assignment:BiddingProfileAssignment|undefined,people:TrackerOptions['people'],source:BidSource) {
  if(!assignment)return []
  const ids=new Set(source==='bid'?[assignment.bidder_id]:[assignment.bidder_id,...assignment.handler_ids])
  return people.filter(p=>p.active && ids.has(p.id))
}
