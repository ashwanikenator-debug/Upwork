export type ImportedCounts={bids:number;direct_messages:number;invitations:number;invitation_responses:number;provisional:number}
export type ImportedItem={connects?:import('./bidding-proposal-connects').ProposalConnects|null;profile_id:string;entity_key:string;source:'bid'|'invitation'|'direct_enquiry';source_kind:'proposal'|'invitation'|'direct_message';source_id:string;job_id:string|null;room_id:string|null;title:string|null;reference_url:string|null;occurred_at:string|null;date_basis:'proposal_created'|'invitation_received'|'conversation_started'|'unavailable';upstream_status:string|null;source_evidence:string;source_verified:boolean;fetched_at:string}
export type ImportCoverage={profile_id:string;period_start:string;period_end:string;fetched_at:string;proposals_complete:boolean;invitations_complete:boolean;direct_complete:boolean;issues:string[]}
export type UpworkBiddingReport={statusOutcomes:{profile_id:string;source:ImportedItem['source'];offered:number;hired:number}[];totals:ImportedCounts;profiles:(ImportedCounts&{profile_id:string})[];undatedInvitations:number;coverage:ImportCoverage[];items:ImportedItem[];itemCount:number}

type Proposal={id:string;jobId:string|null;title:string|null;url:string|null;at:string|null;status:string}
type Invitation=Omit<Proposal,'status'>&{status:string}
type Stream={kind:string;status:string;complete:boolean;error?:string}
export type ProposalSnapshot={from:string;to:string;finishedAt:string;profiles:{id:string;proposals:Proposal[];invitations:Invitation[];streams:Stream[]}[]}
export type MessageSnapshot={profiles:{id:string;complete:boolean;unresolved:number;direct:{id:string;title:string;at:string;firstMessageId:string;evidence:string}[]}[]}
const sourceUrl=(value:string|null)=>{
  if(!value)return null
  try{const u=new URL(value);return u.protocol==='https:'&&['upwork.com','www.upwork.com'].includes(u.hostname)&&!u.username&&!u.password?u.href:null}catch{return null}
}
const validDate=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null
// Remove transport boundary markers for display; contents remain untrusted text.
const titleText=(value:string|null)=>value?.replace(/<\/?untrusted_participant_content>/gi,'').trim()||null
const indiaDay=(value:string)=>new Date(Date.parse(value)+330*60_000).toISOString().slice(0,10)

/** Offline normalization: no chat bodies, tokens or historical person attribution. */
export function normalizeBiddingImport(snapshot:ProposalSnapshot,messages:MessageSnapshot) {
 const rows=new Map<string,ImportedItem>(),coverage:ImportCoverage[]=[]
 const start=Date.parse(snapshot.from),end=Date.parse(snapshot.to)
 const add=(row:ImportedItem)=>{const key=`${row.profile_id}:${row.entity_key}`;const old=rows.get(key);if(!old||(!old.source_verified&&row.source_verified))rows.set(key,row)}
 for(const p of snapshot.profiles){
  const conversation=messages.profiles.find(m=>m.id===p.id)
  const base={profile_id:p.id,room_id:null,fetched_at:snapshot.finishedAt}
  const issues:string[]=[]
  for(const n of p.proposals){
   const at=validDate(n.at);if(!at||Date.parse(at)<start||Date.parse(at)>end)continue
   // Processing is not a submitted bid. Accepted means submitted, never hired.
   if(n.status==='Pending')continue
   const invited=n.status==='Activated'
   add({...base,entity_key:`proposal:${n.id}`,source:invited?'invitation':'bid',source_kind:'proposal',source_id:n.id,job_id:n.jobId,title:titleText(n.title),reference_url:sourceUrl(n.url),occurred_at:at,date_basis:'proposal_created',upstream_status:n.status,source_evidence:invited?'Upwork invitation-accepted status':'Proposal record; original source not provided',source_verified:invited})
  }
  for(const n of p.invitations){
   const at=validDate(n.at)
   // Retain undated source facts, but never assign them the fetch date.
   add({...base,entity_key:`invitation:${n.id}`,source:'invitation',source_kind:'invitation',source_id:n.id,job_id:n.jobId,title:titleText(n.title),reference_url:sourceUrl(n.url),occurred_at:at,date_basis:at?'invitation_received':'unavailable',upstream_status:n.status,source_evidence:'Upwork received invitation',source_verified:true})
  }
  for(const n of conversation?.direct??[]){const at=validDate(n.at);if(!at||Date.parse(at)<start||Date.parse(at)>end||n.evidence!=='one_on_one_client_started_full_history')continue
   add({...base,entity_key:`room:${n.id}`,source:'direct_enquiry',source_kind:'direct_message',source_id:n.id,job_id:null,room_id:n.id,title:titleText(n.title),reference_url:null,occurred_at:at,date_basis:'conversation_started',upstream_status:null,source_evidence:'Client started a one-to-one room; full history checked',source_verified:true})
  }
  const proposalStreams=p.streams.filter(s=>s.kind==='proposal')
  const proposalsComplete=proposalStreams.length===8&&proposalStreams.every(s=>s.complete)
  if(!proposalsComplete)issues.push('Some proposal pages could not be read completely.')
  if(p.proposals.some(n=>n.status!=='Activated'&&n.status!=='Pending'))issues.push('Bid includes proposal records whose original bid/invitation source is not exposed by Upwork; this split is provisional.')
  const invitationsComplete=p.invitations.every(n=>validDate(n.at))&&p.streams.filter(s=>s.kind==='invitation').length===2&&p.streams.filter(s=>s.kind==='invitation').every(s=>s.complete)
  if(!invitationsComplete)issues.push('Received invitation dates are unavailable. Historical undated invitations are excluded; dated invitation responses use the proposal date.')
  if(!conversation?.complete)issues.push('Direct-message history is incomplete; totals show verified new client-started conversations only.')
  coverage.push({profile_id:p.id,period_start:indiaDay(snapshot.from),period_end:indiaDay(snapshot.to),fetched_at:snapshot.finishedAt,proposals_complete:proposalsComplete,invitations_complete:invitationsComplete,direct_complete:conversation?.complete??false,issues})
 }
 return {items:[...rows.values()],coverage}
}
