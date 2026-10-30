'use client'

import { usePathname, useRouter } from 'next/navigation'
import { inputClass } from './ui'

export function WorkspaceSwitcher({ biddingOnly = false }: { biddingOnly?: boolean }) {
  const pathname = usePathname()
  const router = useRouter()
  if (biddingOnly) return <p className="px-3 pb-3 text-xs text-soft">Bidding workspace</p>
  return <label className="block px-3 pb-3 text-xs text-soft">Workspace
    <select aria-label="Workspace" className={inputClass('mt-1')} value={pathname.startsWith('/bidding') ? '/bidding' : '/'} onChange={e => router.push(e.target.value)}>
      <option value="/">Client Management</option><option value="/bidding">Bidding</option>
    </select>
  </label>
}
