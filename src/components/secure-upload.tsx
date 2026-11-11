'use client'

import { useRef, useState } from 'react'
import { beginSecureUpload, checkSecureUpload } from '@/app/inbox/upload-actions'
import type { SecureUploadSelection } from '@/lib/attachment-limits'
import { formatSize } from './attachment-picker'

export function useSecureUpload() {
  const [selection,setSelection] = useState<SecureUploadSelection | undefined>()
  const [busy,setBusy] = useState(false)
  const [active,setActive] = useState(false)
  const [reviewed,setReviewed] = useState(false)
  const [generation,setGeneration] = useState(0)
  const ready = !active || Boolean(selection && reviewed)
  function clear() {setSelection(undefined);setActive(false);setReviewed(false);setGeneration(value=>value+1)}
  return {selection,setSelection,busy,setBusy,active,setActive,reviewed,setReviewed,ready,generation,clear}
}

export function SecureUpload({roomId,draftId,state,disabled=false}:{
  roomId:string;draftId?:string;state:ReturnType<typeof useSecureUpload>;disabled?:boolean
}) {
  const requestId = useRef<string | null>(null)
  const lock = useRef(false)
  const [session,setSession] = useState<{sessionId:string;url:string;expiresAt:string}|null>(null)
  const [files,setFiles] = useState<{name:string;size:number}[]>([])
  const [error,setError] = useState<string|null>(null)
  const {reviewed,setReviewed} = state
  const blocked = disabled || state.busy
  async function start() {
    if (blocked || lock.current) return
    lock.current=true;state.setBusy(true);state.setActive(true);state.setSelection(undefined);setError(null);setReviewed(false)
    requestId.current ??= crypto.randomUUID()
    try {
      const result = await beginSecureUpload(roomId,requestId.current,draftId)
      if ('error' in result) {setError(result.error??'Could not open an upload session.');requestId.current=null;return}
      setSession(result);setFiles([])
    } catch {setError('Could not confirm the upload session. Try opening it again; no message was sent.')}
    finally {lock.current=false;state.setBusy(false)}
  }
  async function check() {
    if (blocked || lock.current || !session) return
    lock.current=true;state.setBusy(true);state.setSelection(undefined);setReviewed(false);setFiles([]);setError(null)
    try {
      const result = await checkSecureUpload(roomId,session.sessionId,draftId)
      if ('error' in result) {setError(result.error??'Could not check uploaded files.');return}
      setFiles(result.files);state.setSelection(result.selection)
    } catch {setError('Could not check the files. Your message has not been sent.')}
    finally {lock.current=false;state.setBusy(false)}
  }
  return <details className="my-3 rounded-[--radius-sm] border border-line bg-sunk/50 p-3 text-xs">
    <summary className="cursor-pointer font-medium">Upload files larger than 7 MB</summary>
    <p className="mt-1 text-soft">Upwork’s CRM upload path allows 7 MB per file. Use its secure upload page for larger files: up to 50 MB each, five files total including any already attached here.</p>
    {!state.active ? <button type="button" disabled={blocked} onClick={start} className="mt-2 rounded border px-3 py-2 disabled:opacity-50">Prepare secure upload</button> : <>
      <p className="mt-2 text-soft">1. Open Upwork, upload the files, then return here. Uploading does not send the message.</p>
      {session && <a href={blocked?undefined:session.url} aria-disabled={blocked} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block underline" onClick={e=>{if(blocked){e.preventDefault();return}state.setSelection(undefined);setReviewed(false);setFiles([])}}>Open Upwork secure upload</a>}
      {session && <p className="mt-1 text-soft">Upload promptly; this link is short lived. If it expires, prepare another session.</p>}
      <div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={blocked||!session} onClick={check} className="rounded border px-3 py-2 disabled:opacity-50">2. Check uploaded files</button>
      <button type="button" disabled={blocked} onClick={()=>{requestId.current=null;void start()}} className="rounded border px-3 py-2 disabled:opacity-50">Prepare / reopen session</button>
      <button type="button" disabled={blocked} onClick={()=>{state.setActive(false);state.setSelection(undefined);setSession(null);setFiles([]);setReviewed(false);setError(null)}} className="rounded border px-3 py-2 disabled:opacity-50">Continue without these uploads</button></div>
      {files.length>0 && <><ul className="mt-2 space-y-1">{files.map((file,index)=><li key={index} className="break-words">{file.name} · {formatSize(file.size)}</li>)}</ul>
        <label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={reviewed} disabled={blocked} onChange={e=>setReviewed(e.target.checked)}/><span>3. I selected and reviewed these files on Upwork. Include them when I send this reply{draftId?' as the approver':''}.</span></label></>}
      {state.selection && !reviewed && <p className="mt-1 text-soft">Review the list above before sending.</p>}
    </>}
    {state.busy&&<p role="status" className="mt-2">Waiting for Upwork…</p>}
    {error&&<p role="alert" className="mt-2 text-stop">{error}</p>}
  </details>
}
