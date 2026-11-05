export const AUTOMATION_FREQUENCIES={daily:'Daily','2_days':'Every 2 days','3_days':'Every 3 days',weekly:'Weekly · Monday','15_days':'Every 15 days',monthly:'Monthly'} as const
export type AutomationCadence=keyof typeof AUTOMATION_FREQUENCIES|'event'
export type AutomationKey='rankings'|'profile_content'|'first_rankings'|'competitor_content'|'report_facts'
export type AutomationSchedule={key:AutomationKey;enabled:boolean;cadence:AutomationCadence;local_time:string;next_run_at:string|null}
export type BiddingAutomation=AutomationSchedule&{anchor_day:number;revision:number;updated_at:string;updated_by:string|null;last_queued_at:string|null;last_note:string|null;queued:number;running:number;partial:number;failed:number;last_started_at:string|null;last_finished_at:string|null;retry_at:string|null}
export type AutomationRun={id:string;automation_key:AutomationKey;due_at:string;queued_at:string;total:number;pending:number;complete:number;incomplete:number}
export type AutomationDashboard={tasks:BiddingAutomation[];runs:AutomationRun[]}
export const AUTOMATION_TASKS:Record<AutomationKey,{title:string;description:string;mode:'schedule'|'event'|'cache'}>={
 report_facts:{title:'Saved bidding report update',description:'Updates reports from proposal and contract observations already saved by inbox sync. Records are retained. This adds no Upwork calls and does not import missing wallet or complete historical data.',mode:'schedule'},
 rankings:{title:'Keyword ranking updates',description:'Checks the target keywords for connected profiles using each profile’s search account. Saves observed positions and dates. Request limits can delay completion.',mode:'schedule'},
 profile_content:{title:'Profile content updates',description:'Updates saved title, description, skills and available public profile sections for connected profiles. Keeps existing content if an update fails.',mode:'schedule'},
 first_rankings:{title:'First check for a new profile or keyword',description:'Requests an initial ranking when a connected profile gains its public link or a new keyword is saved. Reuses a valid seven-day observation when available.',mode:'event'},
 competitor_content:{title:'Top-five competitor content',description:'After a ranking search, saves the sampled competitor profiles for comparison. Reuses each snapshot for the selected period; this does not run independent keyword searches.',mode:'cache'},
}

/** Snapshot reuse is separate from when ranking searches are scheduled. */
export function competitorSnapshotExpiry(fetchedAt:string,cadence:AutomationCadence){
 const value=new Date(fetchedAt)
 if(!Number.isFinite(value.getTime()))return null
 if(cadence==='monthly'){
  const day=value.getUTCDate();value.setUTCDate(1);value.setUTCMonth(value.getUTCMonth()+1)
  const last=new Date(Date.UTC(value.getUTCFullYear(),value.getUTCMonth()+1,0)).getUTCDate()
  value.setUTCDate(Math.min(day,last))
 }else{
  const days={daily:1,'2_days':2,'3_days':3,weekly:7,'15_days':15,event:7}[cadence]
  value.setTime(value.getTime()+days*86400_000)
 }
 return value.toISOString()
}
