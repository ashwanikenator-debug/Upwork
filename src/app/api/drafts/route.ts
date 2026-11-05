import {getCurrentUser} from '@/lib/auth'
import {createDraft} from '@/app/inbox/draft-actions'

const MAX_REQUEST_BYTES = 50 * 1024 * 1024 // five 7 MB files, base64 and metadata
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const reply = (error:string,status:number) => Response.json({error},{status,headers:{'Cache-Control':'private, no-store'}})

/** Explicit auth and CSRF checks replace Server Actions' implicit boundary.
 * Submission still uses the same role/access/approver/byte checks and atomic
 * idempotent database operation. This route never sends a client message. */
export async function POST(request: Request) {
  try {
    const expected = new URL(process.env.NEXT_PUBLIC_APP_URL || request.url).origin
    if (!request.headers.get('origin') || new URL(request.headers.get('origin')!).origin !== expected) {
      return reply('Open the CRM and submit this draft from its reply form.',403)
    }
  } catch {return reply('Could not verify the submission origin.',403)}
  const user = await getCurrentUser()
  if (!user?.is_active) return reply('Your session could not be verified. Sign in again, then retry with the same draft. Keep your text and files.',401)
  if (user.role !== 'team_member') return reply('Approval drafts are only for team members. Use your conversation’s reply form.',403)
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reply('Submit the draft as JSON.',415)
  const length = Number(request.headers.get('content-length'))
  if (Number.isFinite(length) && length > MAX_REQUEST_BYTES) return reply('The draft request is too large. Attach up to five files of 7 MB each.',413)

  let input
  const reader = request.body?.getReader()
  if (!reader) return reply('The draft is empty.',400)
  try {
    let bytes=0,text=''
    const decoder=new TextDecoder()
    while (true) {
      const chunk=await reader.read()
      if (chunk.done) break
      bytes+=chunk.value.byteLength
      if (bytes>MAX_REQUEST_BYTES) {
        await reader.cancel()
        return reply('The draft request is too large. Attach up to five files of 7 MB each.',413)
      }
      text+=decoder.decode(chunk.value,{stream:true})
    }
    input=JSON.parse(text+decoder.decode())
  } catch {return reply('The draft could not be read. Your text and files remain in the form.',400)}
  finally {reader.releaseLock()}
  if (!input || typeof input!=='object' || Array.isArray(input) ||
      typeof input.roomId!=='string' || !input.roomId.trim() || input.roomId.length>250 ||
      typeof input.ownerId!=='string' || !uuid.test(input.ownerId) ||
      typeof input.requestId!=='string' || !uuid.test(input.requestId) ||
      typeof input.body!=='string' || (input.note!==undefined && typeof input.note!=='string') ||
      !Array.isArray(input.files)) return reply('The draft is incomplete. Refresh its form and select an approver.',400)
  try {
    const result=await createDraft(input)
    return Response.json(result,{status:result.error?400:200,headers:{'Cache-Control':'private, no-store'}})
  } catch {
    // No bodies, filenames, attachment bytes, tokens or personal data in logs.
    console.warn('draft_submission_unavailable')
    return reply('Could not confirm submission. Your text and files are retained; retry to check the same submission.',503)
  }
}
