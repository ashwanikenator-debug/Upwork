import {UpworkApiError,UpworkPolicyError} from './upwork/types'

export function localRankingPause(error:unknown){
 if(error instanceof UpworkPolicyError&&['daily_budget_exhausted','circuit_open','not_connected'].includes(error.reason))return error.reason
 return null
}

/** Reviewers see a bounded diagnosis, never raw upstream text or credentials. */
export function rankingFailureMessage(error:unknown){
 const reason=localRankingPause(error)
 if(reason==='daily_budget_exhausted')return 'Background request budget paused. Saved results are retained; automatic retry is queued.'
 if(reason==='circuit_open')return 'Search account is temporarily paused after errors. Saved results are retained; automatic retry is queued.'
 if(reason==='not_connected')return 'Search account connection needs attention. Saved results are retained.'
 if(error instanceof UpworkApiError&&error.status===429)return 'Upwork temporarily limited this search. Saved results are retained.'
 if(error instanceof Error&&/pagination repeated|Repeated search pagination/.test(error.message))return 'Search pages overlapped. Only verified positions are saved; remaining coverage is incomplete.'
 if(error instanceof Error&&/pagination incomplete|Incomplete pagination/.test(error.message))return 'Search pagination was incomplete. Only verified positions are saved.'
 return 'Search could not be completed or verified. Previous saved results are retained.'
}
