'use client'

import Link from 'next/link'
import {useEffect,useRef,useState,useTransition} from 'react'
import {requestPasswordRecovery,completePasswordRecovery} from '@/app/forgot-password/actions'
import {buttonClass,inputClass} from './ui'

export function ForgotPasswordForm(){
  const [email,setEmail]=useState(''),[message,setMessage]=useState('')
  const [pending,startTransition]=useTransition()
  return <form className="mt-5 space-y-4" onSubmit={e=>{e.preventDefault();setMessage('');startTransition(async()=>{try{const result=await requestPasswordRecovery(email);setMessage(result.message)}catch{setMessage('The request could not be confirmed. Wait a moment and check your email before trying again.')}})}}>
    <label className="block text-sm">Account email<input required type="email" autoComplete="email" className={inputClass('mt-1')} value={email} onChange={e=>setEmail(e.target.value)} disabled={pending}/></label>
    <button disabled={pending} className={buttonClass('primary')}>{pending?'Requesting link…':'Send reset link'}</button>
    {message && <p role="status" className="text-sm">{message}</p>}
    <Link className="block text-sm underline" href="/login">Back to sign in</Link>
  </form>
}

export function ResetPasswordForm(){
  const [ticket,setTicket]=useState<string|null>(null)
  const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState('')
  const [error,setError]=useState(''),[done,setDone]=useState(false)
  const [pending,startTransition]=useTransition()
  const initialized=useRef(false)
  useEffect(()=>{
    if(initialized.current)return;initialized.current=true
    setTicket(new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '')
    window.history.replaceState(null,'',window.location.pathname)
  },[])
  if(done)return <div className="mt-5 space-y-4"><p role="status">Your password has been changed. Sign in with your new password.</p><Link className={buttonClass('primary')} href="/login">Sign in</Link></div>
  if(ticket===null)return <p className="mt-5 text-sm">Loading reset form…</p>
  if(!ticket)return <div className="mt-5 space-y-3"><p>This page needs the reset link from your email.</p><Link className="underline" href="/forgot-password">Request a reset link</Link></div>
  return <form className="mt-5 space-y-4" onSubmit={e=>{e.preventDefault();setError('');startTransition(async()=>{try{
    const result=await completePasswordRecovery({ticket,password,confirmation})
    if(result.ok){setPassword('');setConfirmation('');setTicket('');setDone(true)}else setError(result.error ?? 'Could not reset password.')
  }catch{setError('The reset could not be confirmed. Try signing in before requesting another link.')}})}}>
    <fieldset disabled={pending} className="space-y-4">
      <label className="block text-sm">New password<input required type="password" autoComplete="new-password" minLength={10} maxLength={128} className={inputClass('mt-1')} value={password} onChange={e=>setPassword(e.target.value)}/></label>
      <label className="block text-sm">Confirm new password<input required type="password" autoComplete="new-password" minLength={10} maxLength={128} className={inputClass('mt-1')} value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
    </fieldset>
    <button disabled={pending} className={buttonClass('primary')}>{pending?'Changing password…':'Set new password'}</button>
    {error && <p role="alert" className="text-sm text-stop">{error}</p>}
    <Link className="block text-sm underline" href="/forgot-password">Request a new link</Link>
  </form>
}
