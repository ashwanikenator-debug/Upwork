'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { fitWorkspace, readWorkspaceLayout, type WorkspaceLayout } from '@/lib/workspace-layout'

const memory = new Map<string, string>()
const CHANGE = 'portal-workspace-layout'
function useLayout(userId: string) {
  const key = `portal-workspace:${userId}`
  const subscribe = useCallback((notify: () => void) => {
    window.addEventListener('storage', notify)
    window.addEventListener(CHANGE, notify)
    return () => { window.removeEventListener('storage', notify); window.removeEventListener(CHANGE, notify) }
  }, [])
  const snapshot = useCallback(() => {
    try { return localStorage.getItem(key) ?? memory.get(key) ?? null }
    catch { return memory.get(key) ?? null }
  }, [key])
  const raw = useSyncExternalStore(subscribe, snapshot, () => null)
  function update(patch: Partial<WorkspaceLayout>) {
    const next = JSON.stringify({ ...readWorkspaceLayout(snapshot()), ...patch })
    memory.set(key, next)
    try { localStorage.setItem(key, next) } catch { /* Keep working when storage is blocked. */ }
    window.dispatchEvent(new Event(CHANGE))
  }
  return { layout: readWorkspaceLayout(raw), update }
}

export function DesktopNavigation({ userId, children }: { userId: string; children: ReactNode }) {
  const { layout, update } = useLayout(userId)
  return (
    <aside className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-surface md:flex ${layout.menuHidden ? 'w-10' : 'w-[216px]'}`}>
      <button type="button" aria-label={layout.menuHidden ? 'Show navigation menu' : 'Hide navigation menu'}
        aria-expanded={!layout.menuHidden} aria-controls="desktop-navigation-content"
        title={layout.menuHidden ? 'Show menu' : 'Hide menu — more room for messages'}
        onClick={() => update({ menuHidden: !layout.menuHidden })}
        className="flex h-9 shrink-0 items-center justify-center gap-2 border-b border-line text-xs text-soft hover:bg-sunk hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
        <span aria-hidden="true">{layout.menuHidden ? '☰' : '«'}</span>
        {!layout.menuHidden && 'Hide menu'}
      </button>
      <div id="desktop-navigation-content" hidden={layout.menuHidden} className={layout.menuHidden ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>{children}</div>
    </aside>
  )
}

export function InboxWorkspace({ userId, details = false, children }: { userId: string; details?: boolean; children: ReactNode }) {
  const { layout, update } = useLayout(userId)
  const root = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, wide: false })
  const [preview, setPreview] = useState<Partial<WorkspaceLayout> | null>(null)
  useEffect(() => {
    const element = root.current
    if (!element) return
    const measure = () => setSize({ width: element.clientWidth, wide: window.innerWidth >= 1280 })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [])
  const widths = fitWorkspace({ ...layout, ...preview }, size.width, details && size.wide)
  const style = { '--inbox-list-width': `${widths.listWidth}px`, '--inbox-details-width': `${widths.detailsWidth || layout.detailsWidth}px` } as CSSProperties
  return <div ref={root} style={style} className={`relative grid h-full min-h-0 lg:grid-cols-[var(--inbox-list-width)_minmax(0,1fr)] ${details && !layout.detailsHidden ? 'xl:grid-cols-[var(--inbox-list-width)_minmax(0,1fr)_var(--inbox-details-width)]' : ''} ${preview ? 'select-none' : ''}`}>
    {children}
    <ResizeDivider panel="list" value={widths.listWidth} min={280} max={widths.listMax} onPreview={setPreview} onCommit={update} />
    {details && !layout.detailsHidden && <ResizeDivider panel="details" value={widths.detailsWidth} min={240} max={widths.detailsMax} onPreview={setPreview} onCommit={update} />}
  </div>
}

export function ToggleConversationDetails({ userId }: { userId: string }) {
  const { layout, update } = useLayout(userId)
  return <button type="button" aria-controls="conversation-details-panel" aria-expanded={!layout.detailsHidden}
    onClick={() => update({ detailsHidden: !layout.detailsHidden })}
    className="hidden shrink-0 rounded border border-line px-2.5 py-1.5 text-xs text-soft hover:bg-sunk focus-visible:outline-2 focus-visible:outline-accent xl:block">
    {layout.detailsHidden ? 'Show details' : 'Hide details'}
  </button>
}

export function ConversationDetailsPanel({ userId, children }: { userId: string; children: ReactNode }) {
  const { layout } = useLayout(userId)
  return <aside id="conversation-details-panel" hidden={layout.detailsHidden}
    className={`hidden min-h-0 space-y-3 overflow-y-auto border-l border-line bg-surface p-3 ${layout.detailsHidden ? '' : 'xl:block'}`}>
    {children}
  </aside>
}

function ResizeDivider({ panel, value, min, max, onPreview, onCommit }: {
  panel: 'list' | 'details'; value: number; min: number; max: number
  onPreview: (patch: Partial<WorkspaceLayout> | null) => void
  onCommit: (patch: Partial<WorkspaceLayout>) => void
}) {
    const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null)
    const isList = panel === 'list'
    const field = isList ? 'listWidth' : 'detailsWidth'
    return <div role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={isList ? 'Resize conversation list' : 'Resize message and details columns'}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
      aria-valuetext={`${Math.round(value)} pixels`}
      title="Drag to resize · Arrow keys to adjust · Double-click to reset"
      className={`absolute inset-y-0 z-20 w-2 -translate-x-1/2 touch-none cursor-col-resize items-center justify-center hover:bg-accent/15 focus-visible:bg-accent/15 focus-visible:outline-2 focus-visible:outline-accent ${isList ? 'hidden lg:flex' : 'hidden xl:flex'}`}
      style={isList ? { left: value } : { right: value - 8 }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { pointerId: event.pointerId, x: event.clientX, width: value }
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (!start || start.pointerId !== event.pointerId) return
        const next = start.width + (event.clientX - start.x) * (isList ? 1 : -1)
        onPreview({ [field]: Math.max(min, Math.min(max, next)) })
      }}
      onPointerUp={(event) => {
        const start = drag.current
        if (!start || start.pointerId !== event.pointerId) return
        const next = start.width + (event.clientX - start.x) * (isList ? 1 : -1)
        onCommit({ [field]: Math.max(min, Math.min(max, next)) })
        drag.current = null
        onPreview(null)
        event.currentTarget.releasePointerCapture(event.pointerId)
      }}
      onPointerCancel={() => { drag.current = null; onPreview(null) }}
      onLostPointerCapture={() => { drag.current = null; onPreview(null) }}
      onDoubleClick={() => onCommit({ [field]: isList ? 336 : 320 })}
      onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const delta = (event.key === 'ArrowRight' ? 1 : -1) * (isList ? 1 : -1) * (event.shiftKey ? 40 : 16)
        onCommit({ [field]: event.key === 'Home' ? min : event.key === 'End' ? max : Math.max(min, Math.min(max, value + delta)) })
      }}>
      <span aria-hidden="true" className="h-10 w-1 rounded-full bg-line-strong" />
    </div>
}
