'use client'

import Link from 'next/link'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { newUnreadAlerts, notificationHref, notificationTitle, readWatermark, type NotificationFeed, type PortalNotification } from '@/lib/notifications'

type NotificationState = { count: number | null; actionCount: number; sound: boolean; pulse: boolean; error: string; toggleSound: () => Promise<void>; preview:()=>void }
const Context = createContext<NotificationState>({count:null,actionCount:0,sound:false,pulse:false,error:'',toggleSound:async()=>{},preview:()=>{}})
let audio: AudioContext | null=null
let soundUser: string | null=null
function chime() {
  if (!audio || audio.state!=='running') return
  const oscillator=audio.createOscillator(), gain=audio.createGain(), now=audio.currentTime
  oscillator.type='sine'; oscillator.frequency.setValueAtTime(880,now)
  oscillator.frequency.setValueAtTime(1174,now+0.12)
  gain.gain.setValueAtTime(0,now); gain.gain.linearRampToValueAtTime(0.065,now+0.015)
  gain.gain.exponentialRampToValueAtTime(0.001,now+0.35)
  oscillator.connect(gain); gain.connect(audio.destination)
  oscillator.start(now); oscillator.stop(now+0.36)
  oscillator.onended=()=>{oscillator.disconnect();gain.disconnect()}
}
export function useNotifications() { return useContext(Context) }

export function NotificationProvider({userId,children,disabled=false}:{userId:string;children:React.ReactNode;disabled?:boolean}) {
  const [count,setCount]=useState<number|null>(null)
  const [actionCount,setActionCount]=useState(0)
  const [sound,setSound]=useState(false)
  const [error,setError]=useState('')
  const [toast,setToast]=useState<{item:PortalNotification;more:boolean}|null>(null)
  const soundRef=useRef(false)
  const dismissTimer=useRef<ReturnType<typeof setTimeout>|null>(null)
  function preview() {
    setToast({more:false,item:{id:'preview',user_id:userId,contract_id:null,activation_version:null,kind:'project_review',created_at:new Date().toISOString(),read_at:null,sequence_id:0,event_key:null,actor_id:null,title:'Test notification',body:'This is a preview of your portal alert. No assignment was changed and no notification was saved.',href:'/notifications',action_required:false}})
    if(dismissTimer.current)clearTimeout(dismissTimer.current)
    dismissTimer.current=setTimeout(()=>setToast(null),9000)
    if(soundRef.current)chime()
  }
  async function toggleSound() {
    if(soundRef.current){soundRef.current=false;soundUser=null;setSound(false);return}
    try {
      audio ??= new AudioContext()
      await audio.resume()
      if(audio.state!=='running')throw new Error('Audio not available')
      soundUser=userId;soundRef.current=true;setSound(true);setError('');chime()
    } catch { setError('Sound is unavailable. Visual alerts still work. Try Enable sound again.'); }
  }
  useEffect(()=>{
    if(disabled)return
    const db=createClient(), key=`portal-alert-seen:${userId}`
    let live=true, busy=false, fallbackWatermark:number|null=null
    soundRef.current=soundUser===userId && audio?.state==='running'
    setSound(soundRef.current)
    async function processAlerts(feed:NotificationFeed) {
      if(!live || document.visibilityState==='hidden' || !document.hasFocus())return
      const run=()=>{
        if(!live || !document.hasFocus())return
        let previous=fallbackWatermark
        try {previous=readWatermark(localStorage.getItem(key))} catch { /* In-memory fallback. */ }
        const fresh=previous===null ? [] : newUnreadAlerts(feed,previous)
        const next=Math.max(previous ?? 0,feed.latestSequence)
        fallbackWatermark=next
        try {localStorage.setItem(key,String(next))} catch { /* Storage unavailable. */ }
        if(!fresh.length)return
        setToast({item:fresh[0],more:fresh.length>1})
        if(dismissTimer.current)clearTimeout(dismissTimer.current)
        dismissTimer.current=setTimeout(()=>setToast(null),9000)
        if(soundRef.current)chime()
      }
      if(navigator.locks)await navigator.locks.request(key,run)
      else run()
    }
    async function refresh() {
      if(busy || document.visibilityState==='hidden')return
      busy=true
      try {
        const {data,error}=await db.rpc('portal_notification_feed',{p_filter:'all',p_limit:5})
        if(!live)return
        if(error || !data){setError('Alerts could not refresh. Retrying automatically.');return}
        setCount(data.unreadCount);setActionCount(data.actionCount);setError('')
        await processAlerts(data)
      } catch {if(live)setError('Alerts could not refresh. Retrying automatically.')}
      finally {busy=false}
    }
    void refresh()
    const timer=setInterval(()=>void refresh(),15000)
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('portal-notifications-read',refresh)
    return ()=>{live=false;clearInterval(timer);if(dismissTimer.current)clearTimeout(dismissTimer.current);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('portal-notifications-read',refresh)}
  },[userId,disabled])
  return <Context.Provider value={{count,actionCount,sound,pulse:Boolean(toast),error,toggleSound,preview}}>
    {children}
    {toast && <aside role="status" aria-live="polite" className="fixed bottom-20 right-4 z-50 w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-accent/30 bg-surface p-4 shadow-xl md:bottom-5">
      <div className="flex items-start justify-between gap-3"><p className="font-semibold"><span aria-hidden="true" className="mr-2 inline-block size-2 rounded-full bg-accent motion-safe:animate-pulse" />{notificationTitle(toast.item)}</p><button aria-label="Dismiss notification popup" className="px-2 text-soft" onClick={()=>setToast(null)}>×</button></div>
      <p className="mt-2 line-clamp-3 text-sm text-soft">{toast.item.body || `Contract ${toast.item.contract_id}`}</p>
      <div className="mt-3 flex gap-4 text-sm"><Link href={notificationHref(toast.item)} className="font-semibold text-accent" onClick={()=>setToast(null)}>View details →</Link><Link href="/notifications" className="text-soft underline" onClick={()=>setToast(null)}>{toast.more?'More new alerts':'All notifications'}</Link></div>
    </aside>}
  </Context.Provider>
}
export function NotificationSoundControl() {
  const {sound,toggleSound,error,preview}=useNotifications()
  return <div><div className="flex gap-2"><button type="button" onClick={()=>void toggleSound()} aria-pressed={sound} className="rounded-lg border bg-surface px-3 py-2 text-sm font-medium">{sound?'Sound on · Mute':'Enable sound'}</button><button type="button" onClick={preview} className="rounded-lg border bg-surface px-3 py-2 text-sm">Preview alert</button></div><p className="mt-1 max-w-sm text-xs text-soft">Optional for this tab. Enable again after a full browser reload. Alerts remain saved when the portal is closed.</p>{error && <p role="status" className="mt-1 text-xs text-warn">{error}</p>}</div>
}
