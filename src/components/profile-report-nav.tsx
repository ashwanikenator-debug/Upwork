import Link from 'next/link'
import type { AppUser } from '@/lib/database.types'
import { canReadProfileReport } from '@/lib/profile-report-data'

export async function ProfileReportNav({user}: {user: AppUser}) {
  if (!await canReadProfileReport(user)) return null
  return <Link href="/profile-report" className="block px-3 py-2 text-sm text-soft hover:text-ink">Profile report</Link>
}
