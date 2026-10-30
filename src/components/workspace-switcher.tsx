'use client'

import { usePathname, useRouter } from 'next/navigation'
import { inputClass } from './ui'

export function WorkspaceSwitcher() {
  const pathname = usePathname()
  const router = useRouter()
  return <label className="block px-3 pb-3 text-xs text-soft">Workspace
    <select aria-label="Workspace" className={inputClass('mt-1')} value={pathname.startsWith('/bidding') ? '/bidding' : '/'} onChange={e => router.push(e.target.value)}>
      <option value="/">Client Management</option><option value="/bidding">Bidding</option>
    </select>
  </label>
}
