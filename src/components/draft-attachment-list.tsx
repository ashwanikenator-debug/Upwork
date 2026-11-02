import type { DraftAttachment } from '@/lib/draft-attachments'

export function DraftAttachmentList({draftId,files}:{draftId:string;files:DraftAttachment[]}) {
  if (!files.length) return null
  return <div className="mt-3 rounded-lg border border-line p-3">
    <p className="text-xs font-semibold">Attachments to send with this reply ({files.length})</p>
    <ul className="mt-2 space-y-2 text-sm">{files.map(file=><li key={file.id} className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 break-words">{file.name} <span className="text-xs text-soft">({Math.max(1,Math.round(file.size/1024))} KB)</span></span>
      <a href={`/api/drafts/${draftId}/files/${file.id}`} target="_blank" rel="noreferrer" className="text-action underline">Download to review</a>
    </li>)}</ul>
    <p className="mt-2 text-xs text-soft">Review these files before approving. They reach the client only with the approved reply.</p>
  </div>
}
