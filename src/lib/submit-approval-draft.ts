import type { PendingUpload } from './upwork/types'

export type ApprovalDraftInput = {
  roomId: string; ownerId: string; body: string; note?: string
  requestId: string; files: PendingUpload[]
}

/** Stable URL, independent of the build-specific Server Action identifier.
 * The request ID belongs to the composer and survives an uncertain response. */
export async function submitApprovalDraft(input: ApprovalDraftInput, fetcher: typeof fetch = fetch): Promise<{ok?:boolean;error?:string}> {
  try {
    const response = await fetcher('/api/drafts',{
      method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(input),
    })
    if (!response.headers.get('content-type')?.includes('application/json')) {
      return {error:'Could not confirm submission. Your text and files are retained; retry to check the same submission.'}
    }
    const result = await response.json() as {ok?:unknown;error?:unknown}
    if (response.ok && result.ok === true) return {ok:true}
    return {error:typeof result.error==='string'?result.error:'Could not save this draft. Your text and files are retained.'}
  } catch {
    return {error:'Connection interrupted. Your text and files are retained; retry to check the same submission.'}
  }
}
