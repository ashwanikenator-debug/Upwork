import type {ImportedCounts,ImportCoverage} from './bidding-import'

/** A saved positive observation is useful even without a full history scan.
 * Zero requires complete coverage for every selected profile and this source. */
export function observedActivityCount(key:'bids'|'direct_messages'|'invitations',counts:ImportedCounts|null,coverage:(ImportCoverage|null)[]):number|null {
 const n=counts?.[key]??0
 if(n>0)return n
 if(!coverage.length)return null
 const complete=coverage.every(c=>c && (key==='direct_messages'?c.direct_complete:key==='invitations'?c.proposals_complete&&c.invitations_complete:c.proposals_complete))
 return complete?0:null
}
